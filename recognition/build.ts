import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { buildExtension, root, type BrowserTarget } from '../scripts/build.ts';

const here = import.meta.dirname;
const offline = JSON.parse(fs.readFileSync(path.join(here, 'package.json'), 'utf8')) as { version: string };
const vendor = path.join(here, 'node_modules');

export async function buildRecognition(browser: BrowserTarget, paddle: boolean) {
  const folder = paddle ? (browser === 'edge' ? 'paddle-edge' : 'paddle') : 'recognition';
  const target = path.join(root, 'dist', folder);
  const studio = path.join(target, 'recognition');
  function copy(source: string, dest: string) {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(source, dest);
  }
  function asset(source: string, dest: string) {
    copy(path.join(vendor, source), path.join(studio, dest));
  }
  function edit(file: string, update: (text: string) => string) {
    const filename = path.join(target, file);
    const before = fs.readFileSync(filename, 'utf8');
    const after = update(before);
    assert.notEqual(before, after, 'Missing insertion point in ' + file);
    fs.writeFileSync(filename, after);
  }

  const { outdir: extension, files: extensionFiles } = await buildExtension(browser);
  const manifest = JSON.parse(fs.readFileSync(path.join(extension, 'manifest.json'), 'utf8')) as chrome.runtime.ManifestV3;
  fs.rmSync(target, { recursive: true, force: true });
  for (const name of extensionFiles) copy(path.join(extension, name), path.join(target, name));
  for (const name of ['studio.html', 'studio.css', 'NOTICE.txt']) copy(path.join(here, name), path.join(studio, name));
  copy(path.join(here, 'ui-zh.woff2'), path.join(target, 'fonts/ui-zh.woff2'));
  const policy = [
    "script-src 'self' 'wasm-unsafe-eval'", "object-src 'none'",
    "connect-src 'self' blob: data:",
    "worker-src 'self'", "img-src 'self' blob: data:", "font-src 'self' blob: data:",
    "frame-src 'none'", "base-uri 'none'", "form-action 'none'"
  ].join('; ') + ';';
  const next: chrome.runtime.ManifestV3 = {
    ...manifest, version: paddle ? manifest.version : offline.version,
    content_security_policy: { extension_pages: policy }
  };
  fs.writeFileSync(path.join(target, 'manifest.json'), JSON.stringify(next, null, 2) + '\n');
  edit('popup/popup.html', text => text.replace('</body>', '  <script src="../recognition/launch.js"></script>\n</body>'));
  await build({
    absWorkingDir: here, entryPoints: ['launch.ts', 'studio.ts'], outdir: studio,
    define: { __PADDLE__: String(paddle) },
    // Tesseract's browser client imports its version. Bundle only that field
    // and keep its development commands and server addresses out of the app.
    plugins: [{
      name: 'tesseract-version',
      setup(builder) {
        builder.onLoad({ filter: /[\\/]tesseract\.js[\\/]package\.json$/ }, ({ path }) => {
          const { version } = JSON.parse(fs.readFileSync(path, 'utf8'));
          return { loader: 'json', contents: JSON.stringify({ version }) };
        });
      }
    }],
    bundle: true, platform: 'browser', target: 'chrome128', format: 'esm', charset: 'utf8', legalComments: 'inline'
  });
  if (paddle) {
    edit('popup/popup.html', html => html.replace('<script src="popup.js">',
      '<script src="../recognition/page-entry.js"></script>\n  <script src="popup.js">'));
    await build({
      absWorkingDir: here, entryPoints: ['page-entry.ts'], outdir: studio,
      bundle: true, platform: 'browser', target: 'chrome128', format: 'iife'
    });
    const { bundleModels } = await import('./paddle/models.ts');
    const dir = path.join(studio, 'paddle');
    bundleModels(dir);
    copy(path.join(here, 'paddle/sample.png'), path.join(dir, 'sample.png'));
    for (const file of ['ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm']) {
      asset('onnxruntime-web/dist/' + file, 'paddle/' + file);
    }
    fs.appendFileSync(path.join(studio, 'NOTICE.txt'), '\n\n' + fs.readFileSync(path.join(here, 'paddle/NOTICE.txt'), 'utf8'));
    await build({
      absWorkingDir: here, entryPoints: ['paddle/worker.ts'], outdir: dir,
      bundle: true, platform: 'browser', target: 'chrome128', format: 'esm', charset: 'utf8', legalComments: 'inline'
    });
  }
  asset('tesseract.js/dist/worker.min.js', 'ocr/worker.min.js');
  asset('tesseract.js/dist/worker.min.js.LICENSE.txt', 'ocr/worker.min.js.LICENSE.txt');
  asset('tesseract.js/LICENSE.md', 'ocr/LICENSE.md');
  asset('tesseract.js-core/LICENSE', 'ocr/core.LICENSE');
  asset('tesseract.js-core/tesseract-core-simd-lstm.wasm.js', 'ocr/core.wasm.js');
  // Also make the library's unused CDN defaults local. The OCR call passes
  // explicit URLs and the manifest denies network traffic outside the package.
  edit('recognition/studio.js', text => text.replace(
    /`https:\/\/cdn\.jsdelivr\.net\/npm\/tesseract\.js@v[^`]+`/,
    'chrome.runtime.getURL("recognition/ocr/worker.min.js")'
  ));
  edit('recognition/ocr/worker.min.js', text => text
    .replace(/"https:\/\/cdn\.jsdelivr\.net\/npm\/@tesseract\.js-data\/"\.concat\([^)]+\)/,
      'new URL(".", self.location.href).href')
    .replace(/"https:\/\/cdn\.jsdelivr\.net\/npm\/tesseract\.js-core@v"\.concat\([^)]+\)\)/,
      'new URL("./core.wasm.js", self.location.href).href')
  );
  for (const file of ['studio.js', 'ocr/worker.min.js']) {
    assert.doesNotMatch(fs.readFileSync(path.join(studio, file), 'utf8'), /cdn\.jsdelivr\.net/);
  }

  // The extension ZIP handles compression. Both stores receive plain
  // traineddata files so there are no embedded gzip archives to validate.
  const english = fs.readFileSync(path.join(vendor, '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'));
  fs.writeFileSync(path.join(studio, 'ocr/eng.traineddata'), gunzipSync(english));
  // The pinned Chinese package also contains settings for Tesseract's legacy
  // classifier. Only blank those lines in component 0 (config) of the packaged
  // copy. Keep every component offset and every byte of the LSTM data intact.
  const chinese = gunzipSync(fs.readFileSync(path.join(vendor, '@tesseract.js-data/chi_sim/4.0.0_best_int/chi_sim.traineddata.gz')));
  const legacy = new Set([
    'language_model_ngram_on', 'segsearch_max_char_wh_ratio', 'language_model_ngram_space_delimited_language',
    'language_model_use_sigmoidal_certainty', 'language_model_ngram_nonmatch_score', 'classify_integer_matcher_multiplier',
    'assume_fixed_pitch_char_segment', 'allow_blob_division'
  ]);
  const parts = chinese.readUInt32LE(0);
  assert.equal(parts, 24, 'Review chi_sim traineddata format before upgrading');
  const offsets = Array.from({ length: parts }, (_, i) => Number(chinese.readBigInt64LE(4 + i * 8)));
  const start = offsets[0], end = offsets.find(n => n > start);
  assert(start === 4 + 8 * parts && end && end < chinese.length, 'Invalid chi_sim config bounds');
  const config = chinese.toString('utf8', start, end).replace(/^([a-z_]+)[ \t]+.*$/gm, (line, key) =>
    legacy.delete(key) ? '#'.padEnd(line.length) : line);
  assert.equal(legacy.size, 0, 'Review chi_sim legacy options before upgrading');
  assert.equal(Buffer.byteLength(config), end - start);
  chinese.write(config, start, end - start, 'utf8');
  fs.writeFileSync(path.join(studio, 'ocr/chi_sim.traineddata'), chinese);
  asset('pdfjs-dist/LICENSE', 'pdf/LICENSE');
  for (const name of ['pdf.min.mjs', 'pdf.worker.min.mjs']) asset('pdfjs-dist/legacy/build/' + name, 'pdf/' + name);
  for (const directory of ['cmaps', 'standard_fonts', 'wasm']) {
    for (const name of fs.readdirSync(path.join(vendor, 'pdfjs-dist', directory))) {
      if (name.startsWith('quickjs-')) continue; // No PDF scripting or sandbox.
      asset(`pdfjs-dist/${directory}/${name}`, `pdf/${directory}/${name}`);
    }
  }
  const names = fs.readdirSync(target, { recursive: true, encoding: 'utf8' })
    .filter(name => fs.statSync(path.join(target, name)).isFile()).map(name => name.split(path.sep).join('/')).sort();
  for (const file of names) assert(!/\.(?:ts|map)$|node_modules|^\.|(^|\/)test\//.test(file), file);
  return { outdir: target, files: names, version: next.version };
}
