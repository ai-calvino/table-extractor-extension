import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse } from 'yaml';

const directory = path.resolve(import.meta.dirname, '../.models');
const models = {
  PP_OCRv6_det: {
    repo: 'PP-OCRv6_small_det', revision: '28fe5895c24fd108c19eb3e8479f4ab385fbfc62',
    onnx: 'd73e0058b7a8086bbd57f3d10b8bcd4ff95363f67e06e2762b5e814fe9c9410e'
  },
  PP_OCRv6_rec: {
    repo: 'PP-OCRv6_small_rec', revision: 'b8f84f0b80c529de40b4fbb3544b84fa7233a513',
    onnx: '5435fd747c9e0efe15a96d0b378d5bd157e9492ed8fd80edf08f30d02fa24634',
    yml: 'ab078671bb49f06228eadccd34f1bb501e157f7a047095ffb943ba81512c77d1'
  },
  SLANet_plus: {
    repo: 'SLANet_plus', revision: '7dbe640e127602bf506815e822c09758de73c482',
    onnx: '7790c0c13ce064782c9d22ebeb16b4da8216f83d3ba576da962c106ef58386da',
    yml: '8a6372d3269a6f112fe13a2da7952a84da6e112c10a3146cbb43de5bd01d19fa'
  }
};
// Vendor the exact LICENSE and ThirdPartyNotices.txt from microsoft/onnxruntime v1.31.1.
const notices = path.join(import.meta.dirname, 'licenses');
const artifacts = [
  ...Object.values(models).flatMap(info => {
    const url = `https://huggingface.co/PaddlePaddle/${info.repo}_onnx/resolve/${info.revision}/inference.`;
    return [
      { name: info.repo + '.onnx', url: url + 'onnx', hash: info.onnx },
      ...('yml' in info ? [{ name: info.repo + '.yml', url: url + 'yml', hash: info.yml }] : [])
    ];
  }),
  { name: 'ORT.txt', url: null, hash: '2f07c72751aed99790b8a4869cf2311df85a860b22ded05fa22803587a48922c' },
  { name: 'ORT-THIRD-PARTY.txt', url: null, hash: '143764b952fdb1a7c69ce653bfba74a7744d6a8a573bfb73e235fba356c83de3' }
];
const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

// A transient upstream error must not require replaying a release or a store
// submission. Retry only these build-time GETs, never an integrity failure.
export async function downloadArtifact(
  { name, url, hash }: { name: string; url: string; hash: string },
  get: typeof fetch = fetch,
  wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))
) {
  for (let attempt = 0; ; attempt++) {
    const response = await get(url, { signal: AbortSignal.timeout(120000) });
    if (response.ok) {
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (digest(bytes) !== hash) throw new Error('Checksum mismatch for ' + name);
      return bytes;
    }
    await response.body?.cancel();
    if (attempt >= 2 || ![408, 429, 500, 502, 503, 504].includes(response.status)) {
      throw new Error(name + ' HTTP ' + response.status);
    }
    const delay = Math.max(2 ** (attempt + 1), Number(response.headers.get('retry-after')) || 0);
    if (delay > 60) throw new Error(name + ' HTTP ' + response.status + ', retry later');
    console.warn(name + ' HTTP ' + response.status + ', retry in ' + delay + 's');
    await wait(delay * 1000);
  }
}

// Only this explicit developer command contacts upstream hosts. Neither the
// extension nor the build itself fetches weights, runtimes or configuration.
async function prepare() {
  fs.mkdirSync(directory, { recursive: true });
  for (const { name, url, hash } of artifacts) {
    if (url === null) {
      if (digest(fs.readFileSync(path.join(notices, name))) !== hash) throw Error('Checksum mismatch for ' + name);
      continue;
    }
    const filename = path.join(directory, name);
    if (fs.existsSync(filename) && digest(fs.readFileSync(filename)) === hash) continue;
    const bytes = await downloadArtifact({ name, url, hash });
    fs.writeFileSync(filename, bytes);
    console.log('Verified', name, bytes.length);
  }
}

export function bundleModels(dir: string) {
  fs.mkdirSync(dir, { recursive: true });
  for (const { name, hash, url } of artifacts) {
    const file = path.join(url === null ? notices : directory, name);
    if (!fs.existsSync(file) || digest(fs.readFileSync(file)) !== hash) {
      throw new Error('Missing or invalid ' + name + '. Run npm --prefix recognition run models first.');
    }
    if (name.endsWith('.yml')) {
      // Strings such as leading zeros, spaces, and punctuation are characters.
      const dict: unknown = parse(fs.readFileSync(file, 'utf8'), { schema: 'failsafe' }).PostProcess.character_dict;
      if (!Array.isArray(dict) || !dict.every(x => typeof x === 'string')) throw Error('Invalid dictionary');
      fs.writeFileSync(path.join(dir, name.replace('.yml', '.json')), JSON.stringify(dict));
    } else fs.copyFileSync(file, path.join(dir, name));
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) await prepare();
