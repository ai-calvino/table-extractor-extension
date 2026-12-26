import { readTable, type Crop } from './inference.ts';
import type { Reading } from './structure.ts';

export type Result =
  | { progress: number }
  | { error: 'overflow' | 'engine' }
  | { reading: Reading };

const base = new URL('./', import.meta.url);
const send = (result: Result) => globalThis.postMessage(result);
async function load(name: string) {
  const response = await fetch(new URL(name, base), { credentials: 'omit', redirect: 'error' });
  if (!response.ok) throw Error('Missing packaged resource');
  return response;
}

globalThis.onmessage = async (event: MessageEvent<Crop>) => {
  try {
    const ort = await import(new URL('ort.wasm.min.mjs', base).href) as typeof import('onnxruntime-web/wasm');
    ort.env.wasm.wasmPaths = base.href;
    const reading = await readTable(ort, {
      bytes: async name => (await load(name)).arrayBuffer(),
      dictionary: async name => (await load(name)).json()
    }, event.data, progress => send({ progress }));
    send({ reading });
  } catch (error) {
    send({ error: error instanceof RangeError ? 'overflow' : 'engine' });
  }
};
