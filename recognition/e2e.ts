import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Route } from 'playwright-core';
import XLSX from 'xlsx';
import { connectBrowser, download } from '../test/browser.ts';
import { fakeChrome } from '../test/fake-chrome.ts';

// Run with the built package, its real CSP, and a synthetic raster sample.
// The extension API boundary is simulated. No original tabs or user files.
const base = 'https://capture.example';
const root = path.resolve(import.meta.dirname, '../dist/recognition');
const policy = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8')).content_security_policy.extension_pages;
const requested = new Set<string>();
const errors: string[] = [];

async function serve(route: Route) {
  const url = new URL(route.request().url());
  const file = path.resolve(root, '.' + url.pathname);
  if (url.origin !== base || !file.startsWith(root + path.sep) || !fs.existsSync(file)) {
    errors.push('Unexpected request to ' + url.origin);
    return route.abort();
  }
  requested.add(url.pathname);
  await route.fulfill({
    path: file, headers: { 'Content-Security-Policy': policy },
    ...(/\.m?js$/.test(file) ? { contentType: 'text/javascript' } : {})
  });
}

const browser = await connectBrowser();
try {
  const context = await browser.newContext({
    locale: 'zh-CN', viewport: { width: 1240, height: 786 }, serviceWorkers: 'block', reducedMotion: 'reduce', offline: true
  });
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => {
    if (msg.type() === 'error' || /Parameter not found/.test(msg.text())) errors.push(msg.text().slice(0, 200));
  });
  await context.route('**/*', serve); // Dedicated workers share the same pinned assets.
  await page.route('**/*', serve);
  await page.addInitScript(fakeChrome, { language: 'zh', initial: { language: 'zh' as const } });
  await page.addInitScript(() => { chrome.runtime.getURL = file => location.origin + '/' + file; });
  const capture = async (name: string) => {
    const dest = process.env.CAPTURE_DIR;
    if (dest) await page.screenshot({ path: path.join(dest, name + '.png') });
  };
  await page.goto(base + '/recognition/studio.html');
  assert.equal(await page.evaluate(() => navigator.onLine), false);
  await page.locator('#example').click();
  await page.locator('#stage canvas').waitFor();
  await page.locator('#run').click();
  await page.waitForFunction(() => document.querySelector('#work')?.getAttribute('aria-busy') === 'false',
    undefined, { timeout: 120000 });
  for (const asset of ['core.wasm.js', 'eng.traineddata', 'chi_sim.traineddata']) {
    assert.ok(requested.has('/recognition/ocr/' + asset), asset);
  }
  const values = () => page.locator('#grid tbody tr').evaluateAll(nodes =>
    nodes.map(tr => [...tr.querySelectorAll('input')].map(input => input.value)));
  const expected = [
    ['订单', '商品', '数量', '金额'], ['007', '红茶', '12', '1536'],
    ['008', '咖啡', '18', '2142'], ['009', '牛奶', '25', '1350']
  ];
  assert.deepEqual(await values(), expected);
  const bytes = await download(page, () => page.locator('#save').click());
  const book = XLSX.read(bytes, { type: 'buffer' });
  const sheet = book.Sheets[book.SheetNames[0]];
  assert.equal(sheet.A2.t, 's');
  assert.equal(sheet.A2.v, '007');
  assert.equal(sheet.C2.t, 'n');
  assert.deepEqual(XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: '' }), expected);
  assert.equal(await page.locator('#lines i').count(), 0);
  const cell = page.locator('tbody tr').nth(2).locator('input').nth(3);
  await cell.click();
  const box = await page.locator('#reference').boundingBox();
  const image = await page.locator('#stage canvas').boundingBox();
  assert.ok(box && image && box.x > image.x + .73 * image.width && box.y > image.y + .5 * image.height);
  await capture('offline-review');
  await cell.fill('2139');
  await cell.press('Enter');
  assert.equal((await values())[2][3], '2139');
  await page.locator('#undo').click();
  assert.deepEqual(await values(), expected);
  await page.locator('#split').click();
  assert.equal(await page.locator('#lines i').count(), 3);
  await page.locator('#area').click();
  assert.equal(await page.locator('#lines i').count(), 0);
  await page.locator('#language').selectOption('en');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForFunction(() => document.documentElement.lang === 'en');
  await page.locator('tbody tr').nth(1).locator('input').first().click();
  assert.deepEqual(await values(), expected);
  await capture('offline-review-dark');
  for (const width of [1240, 820, 390]) {
    await page.setViewportSize({ width, height: 786 });
    assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth), 'Overflow at ' + width);
  }
  assert.deepEqual(errors, []);
  console.log('Bundled Chinese / English OCR, keyboard editing, source highlights, dividers and responsive layout passed');
} finally {
  await browser.close();
}
