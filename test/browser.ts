import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { extension, extensionFiles, fixtures } from '../scripts/build.ts';

const require = createRequire(import.meta.url);
export const origin = 'https://reports.example';

// Verify both the generated Blob and Chromium's download event in one click.
// A browser connected over CDP may not expose files from its remote disk.
export async function download(page: Page, trigger: () => Promise<unknown>) {
  const content = await page.evaluateHandle(() => {
    const original = URL.createObjectURL;
    const captured: { file?: Blob } = {};
    URL.createObjectURL = function (object) {
      if (object instanceof Blob) {
        captured.file = object;
        URL.createObjectURL = original;
      }
      return original.call(URL, object);
    };
    return captured;
  });
  const [file] = await Promise.all([page.waitForEvent('download'), trigger()]);
  assert.equal(await file.failure(), null);
  const actual = Buffer.from(await content.evaluate(async handle => {
    if (!handle.file) throw new Error('Missing download Blob');
    return Array.from(new Uint8Array(await handle.file.arrayBuffer()));
  }));
  await content.dispose();
  assert.ok(actual.length, 'Empty download Blob');
  const chunks: Buffer[] = [];
  for await (const chunk of await file.createReadStream()) chunks.push(chunk);
  await file.delete();
  const received = Buffer.concat(chunks);
  if (received.length) assert.deepEqual(received, actual);
  else {
    const adapter = process.env.BROWSER_RUNNER || path.join(os.homedir(), '.local/libexec/browser-run.cjs');
    if (!fs.existsSync(adapter) || require(path.resolve(adapter)).isLocal?.(page.context().browser()) !== false) {
      throw new Error('Empty Chromium download stream');
    }
    console.warn('Remote browser returned no download bytes. Verified the download event and in-page Blob.');
  }
  return actual;
}

// Use an existing Playwright browser. Tests never start or download Chromium.
export async function connectBrowser(): Promise<Browser> {
  const adapter = process.env.BROWSER_RUNNER || path.join(os.homedir(), '.local/libexec/browser-run.cjs');
  if (fs.existsSync(adapter)) return require(path.resolve(adapter)).connect(chromium);
  if (process.env.PLAYWRIGHT_WS_ENDPOINT) return chromium.connect(process.env.PLAYWRIGHT_WS_ENDPOINT);
  throw new Error('Provide BROWSER_RUNNER or PLAYWRIGHT_WS_ENDPOINT to connect a test browser.');
}

export async function routeFixtures(page: Page, sample?: string) {
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    const file = url.pathname.slice(1);
    if (url.origin !== origin) return route.abort();
    if (file === 'sample' && sample) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: sample });
    if (['index.html', 'iframe.html', 'fixture.js'].includes(file)) return route.fulfill({ path: path.join(fixtures, file) });
    if (!extensionFiles.includes(file)) return route.abort();
    return route.fulfill({ path: path.join(extension, file) });
  });
}

export async function checkDropdowns(page: Page, expected: number) {
  await page.evaluate(async () => { await document.fonts.ready; });
  const sizes = await page.locator('select:visible').evaluateAll(nodes => nodes.map(node => {
    if (!(node instanceof HTMLSelectElement)) throw new Error('Expected native select');
    const style = getComputedStyle(node);
    const canvas = document.createElement('canvas').getContext('2d');
    if (!canvas) throw new Error('Canvas unavailable');
    canvas.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
    const widest = Math.max(...Array.from(node.options, option => canvas.measureText(option.text).width));
    const available = node.clientWidth - parseFloat(style.paddingRight) - parseFloat(style.paddingLeft);
    return {
      label: node.id || node.className, widest, available,
      appearance: style.appearance, position: style.backgroundPosition, size: style.backgroundSize,
      right: parseFloat(style.paddingRight), height: node.offsetHeight
    };
  }));
  assert.equal(sizes.length, expected);
  for (const item of sizes) {
    assert.equal(item.appearance, 'none');
    assert.match(item.position, /100% - 7px\) 50%|right 7px center/);
    assert.equal(item.size, '12px 12px');
    assert.ok(item.right >= 24 && item.height <= 28, JSON.stringify(item));
    assert.ok(item.available + 1 >= item.widest, JSON.stringify(item));
  }
  const select = page.locator('select').first();
  await select.hover();
  assert.equal(await select.evaluate(el => getComputedStyle(el).backgroundImage.includes('image/svg+xml')), true);
  await page.emulateMedia({ forcedColors: 'active' });
  const highContrast = await select.evaluate(el => {
    const style = getComputedStyle(el);
    return [style.appearance, style.backgroundImage];
  });
  assert.deepEqual(highContrast, ['auto', 'none']);
  await page.emulateMedia({ forcedColors: 'none' });
}
