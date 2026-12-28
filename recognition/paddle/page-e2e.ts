import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { connectBrowser } from '../../test/browser.ts';
import { fakeChrome } from '../../test/fake-chrome.ts';

const root = path.resolve(import.meta.dirname, '../../dist/paddle');
const origin = 'https://offline.example';
const policy = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8')).content_security_policy.extension_pages;
const browser = await connectBrowser();
try {
  const context = await browser.newContext({ offline: true, serviceWorkers: 'block' });
  const page = await context.newPage();
  const models: string[] = [];
  const errors: string[] = [];
  page.on('pageerror', err => errors.push(err.message));
  await context.route('**/*', route => {
    const url = new URL(route.request().url());
    const file = path.resolve(root, '.' + url.pathname);
    if (url.origin !== origin || !file.startsWith(root + path.sep) || !fs.existsSync(file)) {
      errors.push(url.pathname);
      return route.abort();
    }
    if (file.endsWith('.onnx')) models.push(path.basename(file));
    const contentType = /\.m?js$/.test(file) ? 'text/javascript' : file.endsWith('.wasm') ? 'application/wasm' : undefined;
    return route.fulfill({ path: file, contentType, headers: { 'Content-Security-Policy': policy } });
  });
  await page.addInitScript(fakeChrome, { language: 'en', frames: [{ frameId: 0, result: [] }] });
  await page.goto(origin + '/popup/popup.html');
  await page.locator('#image-scan').waitFor();
  assert.equal(await page.locator('#image-scan').isChecked(), false);
  assert.equal(models.length, 0);
  await page.evaluate(async () => {
    chrome.runtime.getURL = file => location.origin + '/' + file;
    // Only the isolated capture function is substituted for a tab injection.
    Object.assign(chrome.scripting, {
      executeScript: async ({ func }: { func: () => unknown }) => [{ frameId: 0, result: await func() }]
    });
    for (const size of [40, 600, 600]) {
      const img = new Image();
      img.width = size;
      img.src = '/recognition/paddle/sample.png';
      img.style.position = 'absolute';
      img.style.left = '500px';
      document.body.append(img);
      await img.decode();
    }
  });
  await page.locator('#image-scan').click();
  await page.locator('.card').waitFor({ timeout: 180000 });
  console.log('Image scan', await page.locator('#image-status').textContent(), models, errors);
  assert.deepEqual(errors, []);
  assert.equal(models.length, 3);
  assert.equal(await page.locator('.card').count(), 1);
  assert.match(await page.locator('.preview').innerText(), /Black tea/);
  assert.equal(await page.locator('.pick').isChecked(), false);
  await page.locator('#image-scan').click();
  await page.locator('.card').waitFor({ state: 'detached' });
} finally {
  await browser.close();
}
