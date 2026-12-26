import { PaddleOcrService, TableStructureRecognitionService, getTableStructureRecognitionPresetOptions,
  type OrtInferenceSession, type OrtModule } from 'paddleocr';
import type { Box, Word } from '../grid.ts';
import type { Reading } from './structure.ts';

export interface Assets {
  bytes(name: string): Promise<ArrayBuffer>;
  dictionary(name: string): Promise<string[]>;
}
export interface Crop {
  area: Box;
  width: number;
  height: number;
  data: Uint8Array;
  layout?: boolean;
  // Used only when enabling structure on the exact same, already read crop.
  words?: Word[];
}
type Runtime = typeof import('onnxruntime-web/wasm');

export function normalizeBackground(data: Uint8Array) {
  let total = 0;
  for (let p = 0; p < data.length; p += 4) {
    total += data[p] + 2 * data[p + 1] + data[p + 2];
  }
  if (total >= data.length * 113) return;
  for (let p = 0; p < data.length; p += 4) {
    data[p] = 255 - data[p];
    data[p + 1] = 255 - data[p + 1];
    data[p + 2] = 255 - data[p + 2];
  }
}

// Keep grid lines for SLANet. Tesseract's preprocessor removes them.
export async function readTable(ort: Runtime, assets: Assets, input: Crop, progress: (value: number) => void): Promise<Reading> {
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  ort.env.logLevel = 'error';
  const load = (buffer: ArrayBuffer) => ort.InferenceSession.create(buffer, {
    executionProviders: ['wasm'], graphOptimizationLevel: 'basic', enableCpuMemArena: false, logSeverityLevel: 3
  });
  // The adapter handles only float inputs from PaddleOCR. ORT's overloaded
  // signatures also cover device tensors and model URLs, which we don't use.
  const api = { Tensor: ort.Tensor, InferenceSession: { create: load } } as unknown as OrtModule;
  const { area, width, height, data } = input;
  const x = (v: number) => area.left + v / width * (area.right - area.left);
  const y = (v: number) => area.top + v / height * (area.bottom - area.top);
  normalizeBackground(data);
  const words: Word[] = input.words ?? [];
  if (!input.words) {
    progress(4);
    const service = await PaddleOcrService.createInstance({
      ort: api, modelPreset: 'PP-OCRv6_small',
      detection: {
        modelBuffer: await assets.bytes('PP-OCRv6_small_det.onnx'), unclipRatio: 1.18,
        limitType: 'max', maxSideLength: Math.max(width, height) > 1300 ? 1280 : 960
      },
      recognition: {
        modelBuffer: await assets.bytes('PP-OCRv6_small_rec.onnx'),
        charactersDictionary: await assets.dictionary('PP-OCRv6_small_rec.json')
      }
    });
    try {
      progress(14);
      const result = await service.recognize(input, { onProgress(event) {
        if (event.type === 'det' && event.stage === 'postprocess') {
          if ((event.detectedCount ?? 0) > 450) throw RangeError('Too many text regions');
          progress(27);
        } else if (event.type === 'rec' && event.progress.total) {
          progress(27 + Math.floor(53 * event.progress.current / event.progress.total));
        }
      } });
      for (const { text, box, confidence } of result) {
        if (text.trim()) words.push({
          text, left: x(box.x), top: y(box.y), right: x(box.x + box.width), bottom: y(box.y + box.height),
          confidence: Number.isFinite(confidence) ? 100 * confidence : 0
        });
      }
    } finally {
      await service.destroy();
    }
  }
  if (!words.length || input.layout === false) {
    progress(99);
    return { words };
  }
  progress(82);
  // A numerical or model failure at this stage must not discard valid words.
  try {
    const session = await load(await assets.bytes('SLANet_plus.onnx'));
    try {
      const structure = new TableStructureRecognitionService(api, session as unknown as OrtInferenceSession, {
        ...getTableStructureRecognitionPresetOptions('SLANet'),
        structureDictionary: await assets.dictionary('SLANet_plus.json')
      });
      progress(89);
      const result = await structure.run(input);
      const boxes = result.bbox.map(coords => {
        const xs = coords.filter((_, i) => i % 2 === 0), ys = coords.filter((_, i) => i % 2 === 1);
        return {
          left: x(Math.min(...xs)), top: y(Math.min(...ys)),
          right: x(Math.max(...xs)), bottom: y(Math.max(...ys))
        };
      });
      progress(99);
      return { words, structure: { tokens: result.structure, boxes, score: result.structureScore } };
    } finally {
      await session.release();
    }
  } catch {
    return { words };
  }
}
