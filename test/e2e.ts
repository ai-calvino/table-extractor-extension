import assert from 'node:assert/strict';
import type { Page } from 'playwright-core';
import XLSX from 'xlsx';
import { manifest } from '../scripts/build.ts';
import { checkDropdowns, connectBrowser, origin, routeFixtures } from './browser.ts';
import { fakeChrome, type TestFrame } from './fake-chrome.ts';
import type { FormatId } from '../src/formats.ts';
import type { Language } from '../src/i18n.ts';

declare global {
  interface Window {
    testClipboard: string;
    tablesChanged: boolean;
  }
}

const expected = [
  '销售明细', '分区业绩（万元）', '员工名册', '数字摘要', '订单 A-10086', '订单明细',
  '影子库存', '归档数据', '临时报价', '异步到货', '供应商', '门店库存'
];
const layouts = ['顶部导航', '侧栏'];

async function download(page: Page, trigger: () => Promise<unknown>) {
  const [file] = await Promise.all([page.waitForEvent('download'), trigger()]);
  assert.equal(await file.failure(), null);
  const stream = await file.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk);
  await file.delete();
  return Buffer.concat(chunks);
}

async function fixturePage(browserPage: Page, frames: TestFrame[] = [], language: Language = 'zh') {
  await routeFixtures(browserPage);
  await browserPage.addInitScript(fakeChrome, { language, frames });
  // No access to the user's system clipboard.
  await browserPage.addInitScript(() => {
    window.testClipboard = '';
    Object.defineProperty(navigator, 'clipboard', {
      value: { async writeText(value: string) { window.testClipboard = value; } }
    });
  });
}

async function openMenu(page: Page, selector: string) {
  const table = page.locator(selector);
  await table.hover();
  const button = page.locator('#__tp-icon');
  await button.waitFor({ state: 'visible' });
  const target = await table.boundingBox();
  const icon = await button.boundingBox();
  assert.ok(target && icon);
  assert.ok(icon.x >= target.x && icon.x + icon.width <= target.x + target.width + 1);
  assert.ok(icon.y >= target.y - 1 && icon.y <= target.y + target.height);
  await button.click();
  await page.locator('#__tp-menu').waitFor();
}

async function copyMenu(page: Page, id: FormatId | 'quick') {
  await page.evaluate(() => { window.testClipboard = ''; });
  const selector = id === 'quick' ? '#__tp-quick' : `#__tp-menu .name[data-copy="${id}"]`;
  await page.locator(selector).click();
  await page.waitForFunction(() => window.testClipboard.length > 0);
  return page.evaluate(() => window.testClipboard);
}

async function scanFrames(page: Page): Promise<TestFrame[]> {
  const frames = page.frames();
  assert.equal(frames.length, 2);
  return Promise.all(frames.map(async (frame, frameId) => {
    const result = await frame.evaluate(() => {
      if (!globalThis.__tablePicker) throw new Error('Content script unavailable');
      return globalThis.__tablePicker.scan('zh');
    });
    return { frameId, result };
  }));
}

async function checkContent(page: Page) {
  await fixturePage(page);
  await page.goto(origin + '/index.html');
  for (const frame of page.frames()) {
    for (const file of manifest.content_scripts?.[0].js ?? []) {
      await frame.addScriptTag({ url: origin + '/' + file });
    }
  }
  await page.evaluate(() => {
    window.tablesChanged = false;
    chrome.runtime.onMessage.addListener(message => {
      if (message.type === 'tp-dirty' && document.querySelector('#ajax-slot table')) window.tablesChanged = true;
    });
  });
  await page.locator('#layout-side').hover();
  await page.locator('#__tp-icon').waitFor({ state: 'hidden' });
  await openMenu(page, '#sales');
  const names = await page.locator('#__tp-menu .name').allTextContents();
  assert.equal(names.length, 13);
  assert.deepEqual(names.slice(0, 3), ['Excel', 'Markdown', 'TSV（Excel）']);
  assert.match(await copyMenu(page, 'tsv'), /^日期\t品名[\s\S]*龙井茶叶/);
  const md = await download(page, () => page.locator('[data-save="md"]').click());
  assert.match(md.toString(), /\| 龙井茶叶 \|/);
  assert.equal(JSON.parse(await copyMenu(page, 'json'))[0].品名, '龙井茶叶');
  assert.match(await copyMenu(page, 'sql'), /INSERT INTO[\s\S]*龙井茶叶/);
  const python = await copyMenu(page, 'python');
  assert.match(python, /rows = \[[\s\S]*龙井茶叶/);
  assert.equal(await copyMenu(page, 'quick'), python);
  await page.keyboard.press('Escape');
  await page.locator('#sales td').first().dispatchEvent('contextmenu');
  const contextFile = await download(page, () => page.evaluate(() =>
    chrome.runtime.sendMessage({ type: 'tp-context-action', action: 'tp-xlsx' })));
  const contextBook = XLSX.read(contextFile, { type: 'buffer' });
  assert.equal(contextBook.Sheets['销售明细'].B2.v, '龙井茶叶');

  await openMenu(page, '#div-grid');
  assert.match(await copyMenu(page, 'yaml'), /门店[\s\S]*春熙店/);
  await page.keyboard.press('Escape');
  await page.locator('#add-table').click();
  await page.locator('#load-ajax').click();
  await page.locator('#ajax-slot table').waitFor();
  // Wait until the mutation observer has indexed the newly arrived rows.
  await page.waitForFunction(() => window.tablesChanged);
  await openMenu(page, '#ajax-slot table');
  assert.equal(JSON.parse(await copyMenu(page, 'json'))[0].批次, 'B-19');
  await page.keyboard.press('Escape');
  const frames = await scanFrames(page);
  assert.equal(frames[1].result?.[0].inFrame, true);
  return frames;
}

async function checkPopup(page: Page, frames: TestFrame[]) {
  await fixturePage(page, frames);
  await page.setViewportSize({ width: 392, height: 504 });
  await page.goto(origin + '/popup/popup.html');
  await page.locator('.card').first().waitFor();
  assert.equal(await page.locator('#filter').inputValue(), 'data');
  const titles = await page.locator('.card h2').allTextContents();
  assert.deepEqual(titles.toSorted(), expected.toSorted());
  assert.equal(await page.locator('.pick:checked').count(), expected.length);
  await checkDropdowns(page, expected.length + 2);

  const filter = page.locator('#filter');
  await filter.focus();
  await filter.press('Home');
  assert.equal(await filter.inputValue(), 'all');
  assert.deepEqual((await page.locator('.card h2').allTextContents()).slice(-2), layouts);
  assert.equal(await page.locator('.pick:checked').count(), expected.length);
  const card = (caption: string) => page.locator('.card').filter({ has: page.getByRole('heading', { name: caption, exact: true }) });
  assert.match(await card('归档数据').innerText(), /隐藏/);
  assert.match(await card('员工名册').innerText(), /3 行 × 4 列/);
  const sales = card('销售明细');
  await sales.locator('.format').selectOption('md');
  await sales.locator('.copy').click();
  assert.match(await page.evaluate(() => window.testClipboard), /\| 龙井茶叶 \|/);
  await sales.locator('.format').selectOption('csv');
  const csv = await download(page, () => sales.locator('.save').click());
  assert.equal(csv.subarray(0, 3).toString('hex'), 'efbbbf');
  assert.match(csv.toString(), /龙井茶叶,12,88,1056/);
  const regions = card('分区业绩（万元）');
  await regions.locator('.format').selectOption('csv');
  const region = await download(page, () => regions.locator('.save').click());
  assert.match(region.toString(), /上半年[\s\S]*华东/);
  assert.equal(region.toString().split('\r\n')[0].split(',').length, 3);
  const workbook = await download(page, () => page.locator('#download-all').click());
  const book = XLSX.read(workbook, { type: 'buffer' });
  assert.deepEqual(book.SheetNames.toSorted(), expected.toSorted());
  assert.equal(book.Sheets['员工名册'].A2.v, '007');
  assert.equal(book.Sheets['分区业绩（万元）'].B3.v, 1280);
  assert.equal(book.Sheets['供应商'].A2.v, '青城茶业');
  assert.equal(book.Sheets['影子库存'].A2.v, '成都仓');
  assert.equal(book.Sheets['数字摘要'].B6.v, '请于周五前发货\n联系人：周倩');

  await page.locator('#language').selectOption('en');
  await page.emulateMedia({ colorScheme: 'dark' });
  await checkDropdowns(page, expected.length + layouts.length + 2);
  assert.equal(await page.locator('h1').textContent(), 'Table Extractor');
  assert.equal(await sales.locator('.format').inputValue(), 'csv');
  await page.evaluate(() => chrome.runtime.sendMessage({ type: 'tp-dirty' }));
  await page.locator('#dirty').click();
  await page.locator('.card').first().waitFor();
  assert.equal(await page.locator('#hover-global').isChecked(), true);
  assert.equal(await page.evaluate(() => document.body.scrollWidth), 392);
}

async function checkSettings(page: Page) {
  await fixturePage(page, [], 'en');
  await page.setViewportSize({ width: 320, height: 650 });
  await page.goto(origin + '/options/options.html');
  await page.locator('#list li').first().waitFor();
  await checkDropdowns(page, 1);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  await page.locator('#language').selectOption('zh');
  await page.emulateMedia({ colorScheme: 'dark' });
  await checkDropdowns(page, 1);
  assert.equal(await page.locator('#list li').count(), 13);
}

const browser = await connectBrowser();
try {
  const context = await browser.newContext({ locale: 'zh-CN', reducedMotion: 'reduce', acceptDownloads: true });
  const errors: string[] = [];
  context.on('page', page => {
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(error.message));
  });
  try {
    const data = await checkContent(await context.newPage());
    await checkPopup(await context.newPage(), data);
    await checkSettings(await context.newPage());
    assert.deepEqual(errors, []);
    console.log('Chromium fixture checks passed: hover, frames, downloads, data filter, keyboard, languages and high contrast.');
  } finally {
    await context.close();
  }
} finally {
  await browser.close();
}
