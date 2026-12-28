import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { manifest, root } from '../scripts/build.ts';

const dist = path.join(root, 'dist');
const chrome = fs.readFileSync(path.join(dist, 'table-extractor.zip'));
assert.ok(chrome.equals(fs.readFileSync(path.join(dist, 'table-extractor-' + manifest.version + '.zip'))));
const files = [
  'studio.html', 'studio.js', 'launch.js', 'page-entry.js', 'pdf/pdf.min.mjs', 'pdf/pdf.worker.min.mjs',
  'ocr/core.wasm.js', 'ocr/eng.traineddata', 'ocr/chi_sim.traineddata',
  'paddle/PP-OCRv6_small_det.onnx', 'paddle/PP-OCRv6_small_rec.onnx', 'paddle/SLANet_plus.onnx',
  'paddle/worker.js', 'paddle/ort-wasm-simd-threaded.wasm', 'NOTICE.txt'
];

// The inference test exercises dist/paddle. Both store ZIPs must ship exactly
// those resources, even when Edge has a different toolbar or base manifest.
for (const edge of [false, true]) {
  const zip = edge ? fs.readFileSync(path.join(dist, 'table-extractor-edge-' + manifest.version + '.zip')) : chrome;
  const entries = unzipSync(zip);
  const text = (file: string) => Buffer.from(entries[file]).toString('utf8');
  const actual = JSON.parse(text('manifest.json'));
  assert.equal(actual.version, manifest.version);
  assert.equal(actual.manifest_version, 3);
  if (edge) {
    assert.ok(!actual.key && !actual.update_url && !actual.browser_specific_settings?.safari);
    assert.ok(entries['_locales/' + actual.default_locale + '/messages.json']);
    const name = /^__MSG_(\w+)__$/.exec(actual.short_name)?.[1];
    for (const file of Object.keys(entries).filter(file => /^_locales\/[^/]+\/messages\.json$/.test(file))) {
      const label = name ? JSON.parse(text(file))[name]?.message : actual.short_name;
      assert.ok(label && label.length <= 12, file);
    }
  }
  assert.equal(text('LICENSE'), fs.readFileSync(path.join(root, 'LICENSE'), 'utf8'));
  assert.match(text('NOTICE'), /SPDX-License-Identifier: GPL-3.0-only/);
  assert.ok(entries['lib/xlsx.LICENSE'] && entries['fonts/OFL-noto-sans-sc.txt']);
  assert.ok(entries['recognition/paddle/ORT.txt'] && entries['recognition/paddle/ORT-THIRD-PARTY.txt']);
  assert.equal(actual.minimum_chrome_version, '128');
  assert.deepEqual(actual.permissions, ['storage', 'activeTab', 'scripting', 'contextMenus']);
  assert.deepEqual(actual.host_permissions, manifest.host_permissions);
  const csp = actual.content_security_policy.extension_pages;
  assert.match(csp, /connect-src 'self' blob: data:;/);
  assert.doesNotMatch(csp, /https?:|\*|'unsafe-eval'/);
  assert.match(text('popup/popup.html'), /src="\.\.\/recognition\/page-entry\.js"[\s\S]+src="popup\.js"/);
  assert.match(text('popup/popup.html'), /src="\.\.\/recognition\/launch\.js"/);
  assert.doesNotMatch(text('recognition/studio.js'), /launchWebAuthFlow|\/v1\/ocr|cloud-dialog|https?:\/\//);
  for (const file of files) assert.ok(entries['recognition/' + file]?.length, file);
  for (const [name, contents] of Object.entries(entries)) {
    const signature = Buffer.from(contents.subarray(0, 4)).toString('hex');
    assert.ok(!signature.startsWith('1f8b') && signature !== '504b0304', 'Nested archive: ' + name);
    assert.doesNotMatch(name, /(^|\/)\.|\.(ts|map|key|pem)$|gateway\/|node_modules|^cloud\//);
    if (name.startsWith('recognition/')) {
      assert.ok(fs.readFileSync(path.join(dist, 'paddle', name)).equals(contents), name);
    }
  }
  for (const lang of ['zh_CN', 'en']) {
    const file = '_locales/' + lang + '/messages.json';
    const local = JSON.parse(text(file));
    assert.equal(local.extensionName.message, JSON.parse(fs.readFileSync(path.join(root, file), 'utf8')).extensionName.message);
    assert.ok(local.description.message.length <= 132);
  }
  console.log(edge ? 'Edge' : 'Chrome', actual.version, zip.length, 'bytes. Verified packaged models and offline access.');
}
