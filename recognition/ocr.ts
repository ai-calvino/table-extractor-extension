import Tesseract from 'tesseract.js';
import { asset, makeCanvas } from './document.ts';
import type { Box, Word } from './grid.ts';

// Erase long, thin table rules from a working copy, never from the preview.
// Count both axes before erasing so intersections don't leave dashed borders.
export function cleanRules(data: Uint8ClampedArray, width: number, height: number) {
  const across = new Uint32Array(height), down = new Uint32Array(width);
  let mean = 0;
  for (let p = 0; p < data.length; p += 4) {
    data[p] = (data[p] * 3 + data[p + 1] * 6 + data[p + 2]) / 10;
    mean += data[p];
  }
  const dark = mean < 128 * width * height;
  for (let y = 0, p = 0; y < height; y++) {
    for (let x = 0; x < width; x++, p += 4) {
      if (dark) data[p] = 255 - data[p];
      if (data[p] < 165) { across[y]++; down[x]++; }
    }
  }
  function strokes(counts: Uint32Array, length: number) {
    const lines = new Uint8Array(counts.length);
    for (let i = 0; i < counts.length; i++) {
      if (counts[i] < length * .69) continue;
      const start = i;
      while (counts[i + 1] >= length * .69) i++;
      if (i - start < 10) lines.fill(1, Math.max(0, start - 1), i + 2);
    }
    return lines;
  }
  const rows = strokes(across, width), cols = strokes(down, height);
  for (let y = 0, p = 0; y < height; y++) {
    for (let x = 0; x < width; x++, p += 4) {
      const value = rows[y] || cols[x] ? 255 : (data[p] - 150) * 1.38 + 150;
      data[p] = data[p + 1] = data[p + 2] = value;
    }
  }
}

// Estimate the median glyph height from horizontal ink bands. Enlarging a
// high-DPI screenshot again can turn similar CJK characters into false matches.
export function glyphScale(data: Uint8ClampedArray, width: number, height: number) {
  const bands: number[] = [];
  let start = -1, last = -1;
  for (let y = 0, p = 0; y <= height + 1; y++) {
    let ink = 0;
    for (let x = 0; x < width && y < height; x++, p += 4) if (data[p] < 145) ink++;
    if (ink >= Math.max(2, width * .0025) && ink < width * .7) {
      if (start < 0) start = y;
      last = y;
    } else if (start >= 0 && y - last > 1) {
      const h = last - start + 1;
      if (h >= 5 && h < 150) bands.push(h);
      start = -1;
    }
  }
  if (!bands.length) return 1;
  const typical = bands.sort((a, b) => a - b)[Math.floor(bands.length / 2)];
  if (typical >= 21 && typical <= 36) return 1;
  return Math.max(.6, Math.min(2.5, 26 / typical));
}

function prepare(source: HTMLCanvasElement, area: Box) {
  const w = area.right - area.left, h = area.bottom - area.top;
  const sampleWidth = Math.min(1600, w), sampleHeight = Math.min(1200, h);
  const probe = source.getContext('2d')!.getImageData(area.left + (w - sampleWidth) / 2,
    area.top + (h - sampleHeight) / 2, sampleWidth, sampleHeight);
  cleanRules(probe.data, probe.width, probe.height);
  const scale = Math.min(glyphScale(probe.data, probe.width, probe.height),
    3800 / Math.max(w, h), Math.sqrt(6_000_000 / (w * h)));
  const pad = 12;
  const { canvas, ctx } = makeCanvas(w * scale + pad * 2, h * scale + pad * 2);
  const width = canvas.width - pad * 2, height = canvas.height - pad * 2;
  ctx.drawImage(source, area.left, area.top, w, h, pad, pad, width, height);
  const image = ctx.getImageData(pad, pad, width, height);
  cleanRules(image.data, width, height);
  ctx.putImageData(image, pad, pad);
  return { canvas, scale, pad };
}

export async function recognize(source: HTMLCanvasElement, area: Box, bilingual: boolean,
  signal: AbortSignal, progress: (percent: number) => void): Promise<Word[]> {
  let worker: Tesseract.Worker | undefined;
  let fail: (e: unknown) => void;
  const failure = new Promise<never>((_, reject) => { fail = reject; });
  const abort = () => fail(new DOMException('Cancelled', 'AbortError'));
  const timeout = window.setTimeout(() => fail(Error('OCR timeout')), 120_000);
  signal.addEventListener('abort', abort, { once: true });
  let done = false;
  try {
    signal.throwIfAborted();
    const { canvas, scale, pad } = prepare(source, area);
    const starting = Tesseract.createWorker(bilingual ? ['chi_sim', 'eng'] : 'eng', Tesseract.OEM.LSTM_ONLY, {
      workerPath: asset('ocr/worker.min.js'), corePath: asset('ocr/core.wasm.js'), langPath: asset('ocr'),
      workerBlobURL: false, gzip: false, cacheMethod: 'none',
      errorHandler: error => fail(error),
      logger: event => {
        if (!done && event.status === 'recognizing text') progress(Math.round(event.progress * 90) + 10);
      }
    });
    void starting.then(w => { if (done) void w.terminate(); }, () => {});
    worker = await Promise.race([starting, failure]);
    await Promise.race([worker.setParameters({
      tessedit_pageseg_mode: Tesseract.PSM.SPARSE_TEXT, user_defined_dpi: '300'
    }), failure]);
    const { data } = await Promise.race([worker.recognize(canvas, {}, { blocks: true, text: true }), failure]);
    const words: Word[] = [];
    for (const block of data.blocks ?? []) {
      for (const paragraph of block.paragraphs) {
        for (const line of paragraph.lines) {
          for (const { bbox, text, confidence } of line.words) {
            if (!text.trim()) continue;
            words.push({
              text, confidence,
              left: (bbox.x0 - pad) / scale + area.left, right: (bbox.x1 - pad) / scale + area.left,
              top: (bbox.y0 - pad) / scale + area.top, bottom: (bbox.y1 - pad) / scale + area.top
            });
          }
        }
      }
    }
    return words;
  } finally {
    done = true;
    clearTimeout(timeout);
    signal.removeEventListener('abort', abort);
    await worker?.terminate();
  }
}
