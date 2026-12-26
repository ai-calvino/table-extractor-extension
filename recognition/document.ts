import type { PDFDocumentProxy, PDFDocumentLoadingTask } from 'pdfjs-dist';
import { bounds, maxWords, type Box, type Word } from './grid.ts';
import { alignedTables, visualTables } from './regions.ts';

const maxPixels = 12_000_000;
const maxSide = 8192;
const maxBytes = 20 * 1024 * 1024;

export function asset(file: string) {
  return chrome.runtime.getURL('recognition/' + file);
}

export function makeCanvas(width: number, height: number) {
  if (width < 1 || height < 1 || width > maxSide || height > maxSide ||
      !Number.isFinite(width * height) || width * height > maxPixels) throw RangeError();
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width);
  canvas.height = Math.ceil(height);
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  if (!ctx) throw Error();
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  return { canvas, ctx };
}

export interface Frame { canvas: HTMLCanvasElement; words: Word[] }

// Detect before downscaling for recognition. Only the preview bitmap is
// reduced here, all selections and highlights use the original coordinates.
export function tableAreas({ canvas, words }: Frame): Box[] {
  const { width, height } = canvas;
  const scale = Math.min(1, 2200 / Math.max(width, height), Math.sqrt(2_500_000 / (width * height)));
  const preview = scale === 1 ? canvas : makeCanvas(Math.max(1, width * scale), Math.max(1, height * scale)).canvas;
  const ctx = preview.getContext('2d', { willReadFrequently: true })!;
  const w = preview.width, h = preview.height;
  if (preview !== canvas) ctx.drawImage(canvas, 0, 0, w, h);
  const areas = visualTables(ctx.getImageData(0, 0, w, h).data, w, h).map(b => ({
    left: Math.floor(b.left * width / w), right: Math.ceil(b.right * width / w),
    top: Math.floor(b.top * height / h), bottom: Math.ceil(b.bottom * height / h)
  }));
  if (!areas.length) return alignedTables(words, bounds(width, height));
  const b = areas[0];
  if (areas.length === 1 && Math.max(b.left, width - b.right, b.top, height - b.bottom) <= 24) {
    return [bounds(width, height)]; // Preserve useful padding on already cropped images.
  }
  return areas;
}

export interface DocumentSource {
  pages: number;
  pdf: boolean;
  render(index: number): Promise<Frame>;
  close(): Promise<void>;
}

async function openPdf(file: Blob): Promise<DocumentSource> {
  const pdf = await import(asset('pdf/pdf.min.mjs')) as typeof import('pdfjs-dist');
  pdf.GlobalWorkerOptions.workerSrc = asset('pdf/pdf.worker.min.mjs');
  const task: PDFDocumentLoadingTask = pdf.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapPacked: true, cMapUrl: asset('pdf/cmaps/'), standardFontDataUrl: asset('pdf/standard_fonts/'),
    wasmUrl: asset('pdf/wasm/'), useWorkerFetch: true, enableXfa: false,
    canvasMaxAreaInBytes: maxPixels * 4, maxImageSize: maxPixels * 2
  });
  let doc: PDFDocumentProxy;
  try {
    doc = await task.promise;
  } catch (error) {
    await task.destroy().catch(() => {});
    throw error;
  }
  return {
    pages: doc.numPages, pdf: true,
    async render(index) {
      const page = await doc.getPage(index);
      try {
        const size = page.getViewport({ scale: 1 });
        const scale = Math.min(2.5, (maxSide - 1) / Math.max(size.width, size.height),
          Math.sqrt((maxPixels - 20000) / (size.width * size.height)));
        const viewport = page.getViewport({ scale });
        const { canvas } = makeCanvas(viewport.width, viewport.height);
        await page.render({ canvas, viewport, background: 'white' }).promise;
        const words: Word[] = [];
        const content = await page.getTextContent();
        for (const item of content.items) {
          if (!('str' in item) || !item.str.trim()) continue;
          if (words.length >= maxWords) break;
          const [a, b, c, d, x, y] = pdf.Util.transform(viewport.transform, item.transform);
          if (Math.abs(b) > Math.abs(a)) continue; // Vertical text needs OCR.
          const height = Math.hypot(c, d);
          const width = item.width * viewport.scale;
          const ascent = content.styles[item.fontName]?.ascent ?? .8;
          const top = y - height * ascent;
          words.push({ text: item.str, left: x, right: x + width, top, bottom: top + height });
        }
        if (words.length >= maxWords) return { canvas, words: [] }; // Never export a partial text layer.
        return { canvas, words };
      } finally {
        page.cleanup();
      }
    },
    close: () => task.destroy()
  };
}

export async function openDocument(file: Blob): Promise<DocumentSource> {
  if (!file.size || file.size > maxBytes) throw RangeError();
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const signature = String.fromCharCode(...header);
  if (signature.startsWith('%PDF-')) return openPdf(file);
  if (!(signature.startsWith('\x89PNG\r\n\x1a\n') || signature.startsWith('\xff\xd8\xff') ||
      (signature.startsWith('RIFF') && signature.slice(8) === 'WEBP'))) throw Error();
  const bitmap = await createImageBitmap(file);
  try {
    const { canvas, ctx } = makeCanvas(bitmap.width, bitmap.height);
    ctx.drawImage(bitmap, 0, 0);
    return { pages: 1, pdf: false, render: async () => ({ canvas, words: [] }), close: async () => {} };
  } finally {
    bitmap.close();
  }
}
