import { asset, makeCanvas } from '../document.ts';
import type { Box, Word } from '../grid.ts';
import type { Crop } from './inference.ts';
import type { Reading } from './structure.ts';
import type { Result } from './worker.ts';

export function readSelection(image: HTMLCanvasElement, area: Box, signal: AbortSignal,
  progress: (n: number) => void, layout: boolean, words?: Word[]): Promise<Reading> {
  signal.throwIfAborted();
  const w = area.right - area.left, h = area.bottom - area.top;
  const scale = Math.min(1, 2250 / Math.max(w, h), Math.sqrt(3_000_000 / (w * h)));
  const { ctx, canvas } = makeCanvas(w * scale, h * scale);
  ctx.drawImage(image, area.left, area.top, w, h, 0, 0, canvas.width, canvas.height);
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const worker = new Worker(asset('paddle/worker.js'), { type: 'module' });
  return new Promise<Reading>((resolve, reject) => {
    const abort = () => finish(new DOMException('Cancelled', 'AbortError'));
    function finish(value: Reading | Error) {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      worker.terminate();
      if (value instanceof Error || value instanceof DOMException) reject(value);
      else resolve(value);
    }
    const timer = window.setTimeout(() => finish(Error('Recognition timed out')), 180000);
    signal.addEventListener('abort', abort, { once: true });
    worker.onmessage = ({ data }: MessageEvent<Result>) => {
      if ('error' in data) finish(data.error === 'overflow' ? new RangeError() : new Error());
      else if ('reading' in data) finish(data.reading);
      else progress(Math.min(99, data.progress));
    };
    worker.onmessageerror = worker.onerror = () => finish(Error('Worker error'));
    try {
      const input: Crop = { area, width, height, data: new Uint8Array(data.buffer), layout, words };
      worker.postMessage(input, [data.buffer]);
    } catch { finish(Error('Unable to start worker')); }
  });
}
