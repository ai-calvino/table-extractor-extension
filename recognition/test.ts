import assert from 'node:assert/strict';
import fs from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { JSDOM } from 'jsdom';
import { unzipSync } from 'fflate';
import { checkPalette } from '../test/palette.ts';
import { bounds, columnName, combine, layout, maxCells, maxWords, type Word } from './grid.ts';
import { cleanRules, glyphScale } from './ocr.ts';
import { alignedTables, visualTables } from './regions.ts';
import { textRegions } from './paddle/structure.ts';

const load = (file: string) => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
checkPalette(load('studio.css'), 'studio.css');
checkPalette(load('studio.ts'), 'studio.ts');
const area = bounds(380, 200);
function word(text: string, left: number, top: number, width = text.length * 8, confidence = 95): Word {
  return { text, left, top, right: left + width, bottom: top + 16, confidence };
}
const sample = [
  word('Order', 15, 4), word('Total', 290, 4), word('Item', 105, 4),
  word('007', 15, 39), word('Iced', 105, 38), word('tea', 143, 39, 23, 54), word('480', 290, 39),
  word('008', 15, 74), word('365', 290, 76),
  word('009', 15, 109), word('牛', 105, 109, 16, 61), word('奶', 125, 108, 16, 32), word('930', 290, 110)
];
const result = layout(sample, area);
assert.deepEqual(result.rows, [
  ['Order', 'Item', 'Total'], ['007', 'Iced tea', '480'], ['008', '', '365'], ['009', '牛奶', '930']
]);
assert.deepEqual(result.warnings, [[1, 1], [3, 1]]);
assert.deepEqual(result.locations[1][1], { left: 105, right: 166, top: 38, bottom: 55 });
assert.equal(result.locations[2][1], undefined);
assert.equal(result.cuts.length, 2);
{
  const page = bounds(460, 640);
  const report = [word('Report', 10, 4), word('Prepared for delivery', 10, 32),
    ...sample.map(w => ({ ...w, top:w.top+65, bottom:w.bottom+65 })),
    word('Note: check totals', 10, 201), word('Prepared by', 10, 250),
    ...sample.map(w => ({ ...w, top:w.top+280, bottom:w.bottom+280 })),
    word('Page 1', 225, 580)];
  const boxes = alignedTables(report, page);
  assert.equal(boxes.length, 2);
  for (const box of boxes) assert.deepEqual(layout(report,box).rows,result.rows);
  const prose = [12,35,58,85].flatMap(y => [word('No',10,y),word('data',31,y),word('here',68,y)]);
  assert.deepEqual(alignedTables(prose,page), []);
  const menu = [12,48,84,120,156,192].map(y => word('Menu',5,y,34));
  const withSidebar = menu.concat([48,84,120].flatMap((y,i) => [word('A'+i,142,y),word('99',255,y)]));
  const [data] = alignedTables(withSidebar,page);
  assert.deepEqual(layout(withSidebar,data).rows,[['A0','99'],['A1','99'],['A2','99']]);
  assert.deepEqual(textRegions({words:sample},area),[area]);
  assert.deepEqual(textRegions({words:[]},area),[]);
  assert.throws(()=>alignedTables(Array(maxWords+1).fill(sample[0]),page),RangeError);
}
{
  const w=560, h=430, pixels=new Uint8Array(w*h*4).fill(255);
  const line = (x:number,y:number,dx:number,dy:number,count:number) => {
    for (let i=0; i<count; i++) {
      const index=((y+i*dy)*w+x+i*dx)*4;
      pixels.fill(75,index,index+3);
    }
  };
  line(8,15,1,0,540);
  const grid = (x:number,y:number,start:number,end:number) => {
    for (let i=start; i<=end; i++) {
      line(x,y+30*i,1,0,201);
      line(x+50*i,y,0,1,121);
    }
  };
  grid(30,45,0,0);
  grid(30,45,4,4);
  assert.deepEqual(visualTables(pixels,w,h),[],'A picture frame and a page divider are not a table');
  grid(30,45,1,3);
  grid(305,45,0,4);
  grid(30,230,1,3);
  const boxes=visualTables(pixels,w,h);
  assert.equal(boxes.length,3);
  assert.ok(boxes[0].top>15 && boxes[0].left<30 && boxes[0].right<305);
  assert.ok(boxes[1].left>230 && boxes[1].right>505);
  assert.ok(boxes[2].left<30 && boxes[2].right>230 && boxes[2].top<230 && boxes[2].bottom>350,
    'Open outer edges retain the first and last cells');
  const inverted = pixels.map((v,i) => i%4===3 ? v : 255-v);
  assert.deepEqual(visualTables(inverted,w,h),boxes);
  assert.deepEqual(visualTables(new Uint8Array(0),w,h),[]);
}
assert.deepEqual(layout(sample, { ...area, right: 260, bottom: 67 }, [70, 140]).rows,
  [['Order', 'Item', ''], ['007', 'Iced', 'tea']]);
assert.deepEqual(layout([], area).rows, []);
assert.deepEqual(layout([word('Only', 20, 25)], area).rows, [['Only']]);
assert.throws(() => layout(Array(maxWords + 1).fill(sample[0]), area), RangeError);
assert.throws(() => layout(sample, area, Array.from({ length: 62 }, (_, n) => n)), RangeError);
assert.equal(columnName(0), 'A');
assert.equal(columnName(26), 'AA');
assert.equal(columnName(59), 'BH');
const before = [['ID'], ['007']];
assert.deepEqual(combine(before, [[' ID '], ['008']], true), [['ID'], ['007'], ['008']]);
assert.deepEqual(combine(before, [[' ID '], ['008']], false), [['ID'], ['007'], [' ID '], ['008']]);
assert.equal(combine(before, [['Order', 'Product']], true), null);
assert.throws(() => combine(before, Array(maxCells).fill(['009']), true), RangeError);
assert.deepEqual(before, [['ID'], ['007']]);

for (const dark of [true, false]) {
  for (const size of [12, 28, 52]) {
    const w = 480, h = 250;
    const data = new Uint8ClampedArray(w * h * 4).fill(dark ? 0 : 255);
    function ink(x: number, y: number, length: number) {
      const start = (y * w + x) * 4;
      data.fill(dark ? 255 : 0, start, start + length * 4);
    }
    for (const y of [20, 105, 180]) {
      ink(0, y - 8, w);
      for (let k = 0; k < size; k++) ink(45, y + k, 16);
    }
    for (let y = 0; y < h; y++) ink(250, y, 1);
    cleanRules(data, w, h);
    assert.equal(data[(12 * w + 18) * 4], 255);
    assert.equal(data[(23 * w + 250) * 4], 255);
    assert.equal(data[(23 * w + 49) * 4], 0);
    const scale = glyphScale(data, w, h);
    assert.ok(size === 12 ? scale > 1.8 : size === 28 ? scale === 1 : scale < 1);
  }
}

const { version } = JSON.parse(load('package.json'));
const offline = unzipSync(fs.readFileSync(new URL(`../dist/table-extractor-offline-${version}.zip`, import.meta.url)));
const read = (path: string) => Buffer.from(offline[path]).toString('utf8');
const manifest = JSON.parse(read('manifest.json')), original = JSON.parse(load('../manifest.json'));
for (const key of ['permissions', 'host_permissions', 'background', 'content_scripts']) assert.deepEqual(manifest[key], original[key]);
assert.equal(manifest.version, version);
assert.match(manifest.content_security_policy.extension_pages, /connect-src 'self' blob: data:;/);
assert.doesNotMatch(manifest.content_security_policy.extension_pages, /'unsafe-eval'|https:/);
assert.doesNotMatch(read('recognition/studio.js') + read('recognition/ocr/worker.min.js'), /cdn\.jsdelivr\.net/);
for (const lang of ['eng', 'chi_sim']) assert(offline[`recognition/ocr/${lang}.traineddata`].length > 1_000_000);
const originalChinese = gunzipSync(fs.readFileSync(new URL(
  'node_modules/@tesseract.js-data/chi_sim/4.0.0_best_int/chi_sim.traineddata.gz', import.meta.url)));
const packagedChinese = Buffer.from(offline['recognition/ocr/chi_sim.traineddata']);
const english = gunzipSync(fs.readFileSync(new URL(
  'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', import.meta.url)));
assert.ok(english.equals(offline['recognition/ocr/eng.traineddata']));
// Component 17 starts the LSTM section. All changed bytes must be confined to
// the eight legacy config lines, including when a data package is upgraded.
const begin = Number(originalChinese.readBigInt64LE(4)), finish = Number(originalChinese.readBigInt64LE(4 + 8 * 17));
assert.ok(originalChinese.subarray(0, begin).equals(packagedChinese.subarray(0, begin)));
assert.ok(originalChinese.subarray(finish).equals(packagedChinese.subarray(finish)));
const initialConfig = originalChinese.toString('utf8', begin, finish).split('\n');
const config = packagedChinese.toString('utf8', begin, finish).split('\n');
assert.equal(config.length, initialConfig.length);
const removed = config.filter((line, i) => initialConfig[i] !== line);
assert.equal(removed.length, 8);
assert.ok(removed.every(line => line.trim() === '#'));
assert.ok(config.some(line => line.startsWith('tessedit_char_blacklist')));
assert(!fs.existsSync(new URL('../dist/extension/recognition', import.meta.url)));
assert(!load('../popup/popup.html').includes('launch.js'));

const studio = new JSDOM(read('recognition/studio.html'));
const ids = [...studio.window.document.querySelectorAll('[id]')].map(el => el.id);
assert.equal(new Set(ids).size, ids.length);
for (const el of studio.window.document.querySelectorAll('[data-r], [data-tip]')) {
  const key = el.getAttribute('data-r') || el.getAttribute('data-tip');
  assert.ok(key && load('labels.ts').includes('  ' + key + ': ['), key ?? el.tagName);
}
studio.window.close();

for (const group of [false, true]) {
  const dom = new JSDOM(read('popup/popup.html'), {
    url: 'https://extension.example/popup/popup.html' + (group ? '#collect-test' : ''), runScripts: 'outside-only'
  });
  const w = dom.window;
  const opened: { url: string; active: boolean }[] = [];
  Object.assign(w, { close() {}, chrome: {
    runtime: { getURL: (s: string) => 'https://extension.example/' + s },
    tabs: {
      query: async () => [{ id: 42, windowId: 3, url: 'https://source.example/private' }],
      create: async (target: { url: string; active: boolean }) => opened.push({ ...target })
    }
  } });
  w.eval(read('recognition/launch.js'));
  const launch = w.document.querySelector<HTMLButtonElement>('#open-screen');
  if (group) assert.equal(launch, null);
  else {
    assert.equal(launch!.textContent, 'Select area');
    w.document.documentElement.lang = 'zh-CN';
    await Promise.resolve();
    assert.equal(launch!.textContent, '框选网页');
    launch!.click();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(opened, [{ url: 'https://extension.example/recognition/studio.html#capture/3/42', active: false }]);
  }
  dom.window.close();
}
console.log('Offline package, layout, localization, grayscale, OCR preprocessing and launch checks passed');
