import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { PNG } from 'pngjs';
import XLSX from 'xlsx';
import { toWorkbookArray } from '../../src/formats.ts';
import { bounds, joinPages, type GridData } from '../grid.ts';
import { readTable, type Assets } from './inference.ts';
import { reconstruct, textRegions } from './structure.ts';
import { visualTables } from '../regions.ts';
import { sample } from './expected.ts';
import { downloadArtifact } from './models.ts';

{
  const file = { name: 'fixture', url: 'https://example.invalid/test', hash: '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824' };
  const delays: number[] = [];
  const wait = async (ms: number) => { delays.push(ms); };
  const reads = [new Response(null, { status: 503, headers: { 'retry-after': '3' } }), new Response('hello')];
  const bytes = await downloadArtifact(file, async () => reads.shift()!, wait);
  assert.equal(Buffer.from(bytes).toString(), 'hello');
  assert.deepEqual(delays, [3000]);
  await assert.rejects(downloadArtifact(file, async () => new Response('bad'), wait), /Checksum mismatch/);
  await assert.rejects(downloadArtifact(file, async () => new Response(null, { status: 404 }), wait), /404/);
  assert.deepEqual(delays, [3000]);
  await assert.rejects(downloadArtifact(file, async () => new Response(null, { status: 502 }), wait), /502/);
  assert.deepEqual(delays, [3000, 2000, 4000]);
}

const base = path.resolve(import.meta.dirname, '../../dist/paddle');
const dir = path.join(base, 'recognition/paddle');
const read = (name: string) => fs.readFileSync(path.join(dir, name));
const manifest = JSON.parse(fs.readFileSync(path.join(base, 'manifest.json'), 'utf8'));
const main = JSON.parse(fs.readFileSync(path.resolve(base, '../../manifest.json'), 'utf8'));
for (const key of ['permissions', 'host_permissions', 'content_scripts', 'background']) assert.deepEqual(manifest[key], main[key]);
assert.match(manifest.content_security_policy.extension_pages, /connect-src 'self' blob: data:;/);
assert.doesNotMatch(manifest.content_security_policy.extension_pages, /'unsafe-eval'|https?:/);
assert.doesNotMatch(read('worker.js').toString(), /https?:\/\/|eval\(|new Function\(/);
assert.doesNotMatch(read('../studio.js').toString(), /127\.0\.0\.1|\/v1\/table|Bearer |AI_GATEWAY/);
assert.equal(fs.existsSync(path.join(base, 'recognition/gateway')), false);
for (const name of ['ORT.txt', 'ORT-THIRD-PARTY.txt']) assert.ok(read(name).length > 500);
for (const name of ['extension', 'recognition']) {
  assert.equal(fs.existsSync(path.join(base, '..', name, 'recognition/paddle')), false);
}

// Run exactly the WebAssembly bundle from the extension, on pixels rather than OCR fixtures.
const ort = await import(pathToFileURL(path.join(dir, 'ort.wasm.min.mjs')).href) as typeof import('onnxruntime-web/wasm');
const image = PNG.sync.read(read('sample.png'));
const { width, height } = image;
const area = { left: 11, top: 25, right: width * 2 + 11, bottom: height * 2 + 25 };
const steps: number[] = [];
const loads: string[] = [];
const assets: Assets = {
  async bytes(file) { loads.push(file); return new Uint8Array(read(file)).buffer; },
  async dictionary(file) { return JSON.parse(read(file).toString()); }
};
const source = await readTable(ort, assets, { area, width, height, data: new Uint8Array(image.data) }, n => steps.push(n));
assert.equal(steps.at(-1), 99);
assert.ok(steps.every((x, i) => !i || x >= steps[i - 1]));
const sheet = reconstruct(source, area);
assert.equal(sheet.route, 'table');
assert.deepEqual(sheet.rows, sample.rows);
assert.deepEqual(sheet.merges, sample.merges);
assert.equal(sheet.cuts.length, 3);
assert.ok(sheet.locations[2][1]!.bottom - sheet.locations[2][1]!.top > 75, 'Both lines have a common highlight');
assert.ok(sheet.locations[4][3]!.left > width * 1.5, 'Source coordinates include the crop and zoom');
assert.equal(sheet.locations[3][2], undefined);
assert.equal(reconstruct(source, area, [620]).route, 'manual');
// Exercise a dark screenshot and re-enable layout on its cached readings.
// Each worker receives a fresh copy of the original pixels.
const dark = () => Uint8Array.from(image.data, (byte, i) => i % 4 === 3 ? byte : 255 - byte);
loads.length = 0;
const textOnly = await readTable(ort, assets, { area, width, height, data: dark(), layout: false }, () => {});
assert.deepEqual(loads, ['PP-OCRv6_small_det.onnx', 'PP-OCRv6_small_rec.onnx']);
assert.equal(textOnly.structure, undefined);
assert.deepEqual(textOnly.words.map(w => w.text), source.words.map(w => w.text));
const restored = await readTable(ort, assets, {
  area, width, height, data: dark(), layout: true, words: textOnly.words
}, () => {});
assert.deepEqual(loads, ['PP-OCRv6_small_det.onnx', 'PP-OCRv6_small_rec.onnx', 'SLANet_plus.onnx']);
assert.deepEqual(reconstruct(restored, area).rows, sample.rows);
assert.deepEqual(reconstruct(restored, area).merges, sample.merges);
const missingLayout = await readTable(ort, {
  ...assets, async bytes() { throw Error('No layout model'); }
}, { area, width, height, data: dark(), words: textOnly.words }, () => {});
assert.deepEqual(missingLayout, textOnly);
const model = source.structure!;
for (const bad of [
  { ...model, score: .5 }, { ...model, tokens: ['<script>'] }, { ...model, tokens: [...model.tokens, '<tr>'] },
  { ...model, boxes: model.boxes.slice(1) }, { ...model, boxes: [bounds(0, 0), ...model.boxes.slice(1)] },
  { ...model, tokens: [model.tokens.join('').replace('rowspan="2"', 'rowspan="0"')] },
  { ...model, tokens: [model.tokens.join('').replace('rowspan="2"', 'rowspan="99"')] }
]) {
  const fallback = reconstruct({ ...source, structure: bad }, area);
  assert.equal(fallback.route, 'positions');
  assert.ok(fallback.rows.flat().some(text => text.includes('Coffee')));
}
const extras = [...source.words, { text: 'unassigned', left: 12, right: 20, top: 26, bottom: 34 }];
const orphan = reconstruct({ ...source, words: extras }, area);
assert.equal(orphan.route, 'positions');
assert.ok(orphan.rows.flat().some(value => value.includes('unassigned')));

const next: GridData = { rows: sample.rows.slice(0, 2).concat([['004', 'Water', '12', ''], ['005', 'Tea', '30', '20']]),
  merges: [...sample.merges, [2, 2, 1, 2]] };
const joined = joinPages(sheet, next, true)!;
assert.equal(joined.rows.length, 7);
assert.deepEqual(joined.merges.at(-1), [5, 2, 1, 2]);
assert.equal(joinPages(sheet, next, false)?.rows.length, 9);
assert.equal(joinPages(sheet, { ...next, merges: [] }, true)?.rows.length, 9);
assert.equal(joinPages(sheet, { rows: [['x']], merges: [] }, true), null);
assert.equal(joinPages(sheet, { ...next, rows: [next.rows[0], ['', '', 'Retail', 'Price']] }, true)?.rows.length, 7);

const workbook = XLSX.read(toWorkbookArray([{ ...sheet, caption: 'Merged' }], XLSX), { type: 'array' });
const cells = workbook.Sheets.Merged;
assert.deepEqual(XLSX.utils.sheet_to_json(cells, { header: 1, raw: false, defval: '' }), sample.rows);
assert.equal(cells.A3.t, 's');
assert.equal(cells.D3.t, 'n');
assert.deepEqual(cells['!merges']?.map(x => XLSX.utils.encode_range(x)), ['A1:A2', 'B1:B2', 'C1:D1']);
// Two synthetic screenshots of the same Chinese report. Neither is a
// manually cropped table. The paragraph, title and footer must stay out.
const expected = [
  ['商品', '数量', '单价', '金额'], ['红茶', '12', '30', '360'],
  ['咖啡', '16', '20', '320'], ['牛奶', '25', '10', '250']
];
for (const filename of ['report', 'borderless']) {
  const bitmap = PNG.sync.read(fs.readFileSync(path.join(import.meta.dirname, 'fixtures', filename+'.png')));
  const regions = visualTables(bitmap.data, bitmap.width, bitmap.height);
  assert.equal(regions.length, 1);
  const area = regions[0];
  const width = area.right - area.left, height = area.bottom - area.top;
  const crop = new PNG({ width, height });
  PNG.bitblt(bitmap, crop, area.left, area.top, width, height, 0, 0);
  const reading = await readTable(ort, assets, { area, width, height, data: new Uint8Array(crop.data) }, () => {});
  assert.ok(area.top > 140 && area.bottom < 570);
  const table = reconstruct(reading, area);
  assert.deepEqual(table.rows,expected);
  assert.ok(table.locations[0][0]!.top > 230);
  // Simulate a missed grid using real OCR boxes plus a title and footer.
  const words = [...reading.words, { text:'Report', left:75, right:630, top:22, bottom:55 },
    { text:'Note', left:80, right:290, top:570, bottom:600 }];
  const boxes = textRegions({words},bounds(bitmap.width,bitmap.height));
  assert.equal(boxes.length,1);
  assert.deepEqual(reconstruct({words},boxes[0]).rows,expected);
  console.log(filename, 'extracted 4 × 4 without page text');
}
const mixed = PNG.sync.read(fs.readFileSync(path.join(import.meta.dirname,'fixtures/mixed.png')));
const pair = visualTables(mixed.data,mixed.width,mixed.height);
assert.equal(pair.length,2,'Ruled and borderless tables on the same page');
assert.ok(pair[0].bottom < 450 && pair[1].top > 470,'Exclude the label between tables');
console.log('Packaged WASM, dark mode, deferred layout, crop coordinates, structure fallback, page joins and Excel passed');
