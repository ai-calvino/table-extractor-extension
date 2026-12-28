import { makeCanvas, tableAreas } from './document.ts';
import { bounds } from './grid.ts';
import { readSelection } from './paddle/client.ts';
import { reconstruct, textRegions } from './paddle/structure.ts';
import type { Rows } from '../src/model.ts';

// Serialized into the active tab's isolated world. Never fetch an image, send
// its URL to the popup, or wait for a lazy/unfinished download.
export async function pageImages() {
  const images: string[] = [];
  const seen = new Set<string>();
  let blocked = false;
  for (const img of document.images) {
    if (images.length === 3 || seen.size >= 12) break;
    if (!img.complete || img.naturalWidth < 480 || img.naturalHeight < 240 ||
        !img.currentSrc || seen.has(img.currentSrc)) continue;
    const rect = img.getBoundingClientRect();
    if (rect.width < 240 || rect.height < 120 || !img.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    seen.add(img.currentSrc);
    const canvas = document.createElement('canvas');
    try {
      const w = img.naturalWidth, h = img.naturalHeight;
      const scale = Math.min(1, 2000 / Math.max(w, h), Math.sqrt(2_000_000 / (w * h)));
      canvas.width = Math.ceil(w * scale);
      canvas.height = Math.ceil(h * scale);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      // Cross-origin canvas restrictions apply. Do not bypass them.
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', .94));
      if (!blob) throw Error();
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
      images.push(data);
    } catch {
      blocked = true;
    } finally {
      canvas.width = 0;
    }
  }
  return { images, blocked };
}

export function likelyTable(rows: Rows) {
  return rows.filter(row => row.filter(cell => cell.trim()).length >= 2).length >= 2 &&
    rows.flat().filter(cell => cell.trim()).length >= rows.length * rows[0].length * .45;
}

export async function scanImages(tabId: number, signal: AbortSignal, add: (rows: Rows) => void) {
  const [{ result }] = await chrome.scripting.executeScript({ target: { tabId }, func: pageImages });
  if (!result) throw Error();
  let skipped = result.blocked;
  for (const data of result.images) {
    signal.throwIfAborted();
    try {
      const image = new Image();
      image.src = data;
      await image.decode();
      signal.throwIfAborted();
      const { canvas, ctx } = makeCanvas(image.naturalWidth, image.naturalHeight);
      ctx.drawImage(image, 0, 0);
      const areas = tableAreas({ canvas, words: [] });
      // A borderless table needs a second source of evidence from aligned text.
      const whole = bounds(canvas.width, canvas.height);
      for (const area of areas.length ? areas.slice(0, 3) : [whole]) {
        const reading = await readSelection(canvas, area, signal, () => {}, true);
        signal.throwIfAborted();
        for (const region of areas.length ? [area] : textRegions(reading, whole)) {
          const { rows } = reconstruct(region === area ? reading : { words: reading.words }, region);
          if (likelyTable(rows)) add(rows);
        }
      }
    } catch {
      signal.throwIfAborted();
      skipped = true;
    }
  }
  return skipped;
}
