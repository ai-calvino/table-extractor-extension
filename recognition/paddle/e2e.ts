import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Route } from 'playwright-core';
import XLSX from 'xlsx';
import { connectBrowser, download } from '../../test/browser.ts';
import { fakeChrome } from '../../test/fake-chrome.ts';
import { sample } from './expected.ts';

const origin = 'https://paddle.example';
const root = path.resolve(import.meta.dirname, '../../dist/paddle');
const policy = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8')).content_security_policy.extension_pages;
const errors: string[] = [], requests: string[] = [];
async function serve(route: Route) {
  const url = new URL(route.request().url());
  const file = path.resolve(root, '.' + url.pathname);
  if (url.origin !== origin || !file.startsWith(root + path.sep) || !fs.existsSync(file)) {
    errors.push('Unexpected request to ' + url.origin);
    return route.abort();
  }
  requests.push(url.pathname);
  const contentType = /\.m?js$/.test(file) ? 'text/javascript' : file.endsWith('.wasm') ? 'application/wasm' : undefined;
  await route.fulfill({ path: file, contentType, headers: { 'Content-Security-Policy': policy } });
}

const browser = await connectBrowser();
try {
  const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 1280, height: 800 },
    serviceWorkers: 'block', reducedMotion: 'reduce', offline: true });
  const page = await context.newPage();
  await context.route('**/*', serve);
  await page.route('**/*', serve);
  page.on('pageerror', err => errors.push(err.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text().slice(0, 300)); });
  await page.addInitScript(fakeChrome, { language: 'zh', initial: { language: 'zh' as const } });
  await page.addInitScript(() => { chrome.runtime.getURL = file => location.origin + '/' + file; });
  const capture = async (name: string) => {
    const dest = process.env.CAPTURE_DIR;
    if (dest) await page.screenshot({ path: path.join(dest, name + '.png') });
  };
  const matrix = () => page.locator('#grid tbody tr').evaluateAll(rows => rows.map(tr =>
    [...tr.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input,textarea')].map(el => el.value)));
  const run = async () => {
    await page.locator('#run').click();
    await page.waitForFunction(() => document.querySelector('#work')?.getAttribute('aria-busy') === 'false',
      undefined, { timeout: 188000 });
  };
  await page.goto(origin + '/recognition/studio.html');
  assert.equal(await page.evaluate(() => navigator.onLine), false);
  await page.locator('#sample-spans').waitFor();
  await page.evaluate(() => document.fonts.ready);
  await capture('paddle-home');
  await page.locator('#sample-spans').click();
  await page.locator('#stage canvas').waitFor();
  assert.equal(await page.locator('#method').inputValue(), 'paddle');
  assert.equal(requests.filter(s => s.endsWith('.onnx')).length, 0);
  const start = Date.now();
  await run();
  const getStatus = () => page.locator('#status').innerText();
  console.log('First pass', Date.now() - start, 'ms', await getStatus(), requests.map(s => path.basename(s)), errors);
  assert.deepEqual(await matrix(), sample.rows);
  assert.equal(await page.locator('td[rowspan="2"]').count(), 2);
  assert.equal(await page.locator('td[colspan="2"]').count(), 1);
  assert.equal(await page.locator('#grid td[hidden]').count(), 3);
  assert.equal(requests.filter(s => s.endsWith('.onnx')).length, 3);
  assert.equal(await page.locator('#grid .uncertain').count(), 0);
  const note = page.locator('#grid textarea');
  await note.click();
  assert.ok(await page.locator('#reference').isVisible());
  await capture('paddle-review');
  const bytes = await download(page, () => page.locator('#save').click());
  const book = XLSX.read(bytes, { type: 'buffer' });
  const sheet = book.Sheets[book.SheetNames[0]];
  assert.equal(sheet.A3.v, '001');
  assert.equal(sheet.C3.v, 40);
  assert.deepEqual(sheet['!merges']?.map(x => XLSX.utils.encode_range(x)), ['A1:A2', 'B1:B2', 'C1:D1']);
  assert.deepEqual(XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: '' }), sample.rows);
  await note.fill('Tea\nBox');
  await note.press('Enter');
  assert.equal((await matrix())[2][1], 'Tea\nBox');
  await page.locator('#unmerge').click();
  assert.equal(await page.locator('#grid td[hidden]').count(), 0);
  await page.locator('#undo').click();
  assert.equal(await page.locator('#grid td[hidden]').count(), 3);
  await page.locator('#undo').click();
  assert.deepEqual(await matrix(), sample.rows);
  await page.locator('#language').selectOption('en');
  await page.waitForFunction(() => document.documentElement.lang === 'en');
  await page.emulateMedia({ colorScheme: 'dark' });
  await note.click();
  await capture('paddle-dark');
  for (const width of [1280, 930, 820, 390]) {
    await page.setViewportSize({ width, height: 800 });
    assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth), 'Overflow at ' + width);
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.locator('#append').check();
  await run();
  assert.equal((await matrix()).length, 8);
  await page.locator('#append').uncheck();
  await page.locator('#structure').uncheck();
  await run();
  assert.equal(await page.locator('#unmerge').isVisible(), false);
  assert.equal(requests.filter(s => s.endsWith('.onnx')).length, 3, 'Reused local OCR');
  // The small v6 model now reads the complete English sample confidently.
  // Exercise real low-confidence review on the Chinese mixed-page fixture.
  const report = fs.readFileSync(path.join(import.meta.dirname,'fixtures/report.png'));
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#file').setInputFiles({name:'report.png',mimeType:'image/png',buffer:report});
  await page.waitForFunction(() => document.querySelector<HTMLCanvasElement>('#stage canvas')?.width === 1200);
  assert.equal(await page.locator('#region').inputValue(),'0');
  assert.ok(await page.locator('#box').isVisible());
  await page.locator('#reset').click();
  assert.ok(await page.locator('#box').isHidden());
  assert.equal(await page.locator('#region').inputValue(),'full');
  await page.locator('#region').selectOption('0');
  await page.locator('#structure').check();
  await run();
  const reportRows = [['商品','数量','单价','金额'],['红茶','12','30','360'],
    ['咖啡','16','20','320'],['牛奶','25','10','250']];
  assert.deepEqual(await matrix(), reportRows);
  assert.equal(await page.locator('#grid .uncertain').count(), 1);
  await page.locator('#check-next').click();
  assert.ok(await page.locator('#grid .uncertain:focus').isVisible());
  assert.ok(await page.locator('#reference').isVisible());
  await capture('paddle-check');
  await page.locator('#check-correct').click();
  assert.equal(await page.locator('#grid .uncertain').count(), 0);
  assert.ok(await page.locator('#check-next').isHidden());
  assert.deepEqual(await matrix(), reportRows);
  await page.locator('#undo').click();
  assert.equal(await page.locator('#grid .uncertain').count(), 1);
  await page.locator('#redo').click();
  assert.equal(await page.locator('#grid .uncertain').count(), 0);
  assert.deepEqual(errors, []);
  console.log('PaddleOCR worker, merges, multiline edits, export, undo, responsive UI and cached recognition passed');
} finally {
  await browser.close();
}
