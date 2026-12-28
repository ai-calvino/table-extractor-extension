import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import XLSX from 'xlsx';
import { find } from '../src/dom.ts';
import * as formats from '../src/formats.ts';
import { set } from '../src/i18n.ts';
import type { ScannedTable } from '../src/model.ts';
import { fakeChrome, type TestFrame, type TestInjection, type TestPreferences } from './fake-chrome.ts';

const read = (file: string) => fs.readFileSync(new URL('../dist/extension/' + file, import.meta.url), 'utf8');
const manifest = JSON.parse(read('manifest.json'));
for (const locale of ['zh_CN', 'zh_TW', 'en']) {
  const messages = JSON.parse(read('_locales/' + locale + '/messages.json'));
  for (const [, key] of JSON.stringify(manifest).matchAll(/__MSG_(\w+)__/g)) {
    assert.ok(messages[key]?.message, locale + ' ' + key);
  }
}
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
function setup(html: string, lang = 'en-US', prefs: TestPreferences = {}, frames: TestFrame[] = []) {
  const { window: w } = new JSDOM(html, { runScripts: 'outside-only', url: 'https://test.example/' + (html.includes('options.js') ? 'options/' : 'popup/') });
  w.structuredClone = structuredClone;
  const { prefs: data, api } = fakeChrome({ language: lang, initial: prefs, frames }, w);
  const $ = <T extends HTMLElement = HTMLElement>(selector: string) => find<T>(w.document, selector);
  const all = <T extends HTMLElement = HTMLElement>(selector: string) => Array.from(w.document.querySelectorAll<T>(selector));
  function change(selector: string, value: string, event = 'change') {
    $<HTMLInputElement | HTMLSelectElement>(selector).value = value;
    $(selector).dispatchEvent(new w.Event(event, { bubbles: true }));
  }
  const load = (file: string) => w.eval(read(file));
  w.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  w.HTMLDialogElement.prototype.close = function () { this.open = false; };
  function start() {
    for (const node of all<HTMLScriptElement>('script[src]')) load(new URL(node.src).pathname.slice(1));
  }
  return { w, api, $, all, data, change, load, start };
}

const rows = [['Code', 'City', 'Sales'], ['007', '成都', '123'], ...Array.from({ length: 30 }, (_, i) => ['A' + i, 'Test', String(i)])];
const table: ScannedTable = { hidden: false, truncated: false, inFrame: false, caption: 'Quarter <b>1</b>', rows, rowCount: rows.length, colCount: 3, headerRowCount: 1, localId: 0, kind: 'html', layout: false };
const frames: TestFrame[] = [
  { frameId: 0, result: [table, { ...table, localId: 1, caption: 'Nav', layout: true, rows: [['A', 'B', 'C']], rowCount: 1 }] },
  { frameId: 8, result: [{ ...table, caption: '', kind: 'aria', inFrame: true, rows: [['ID', 'Dept', ''], ['012', 'Design', 'A']], rowCount: 2 }] }
];

{
  const { w, api, $, all, data, change, start } = setup(read('popup/popup.html'), 'fr', {}, frames);
  let copied = '';
  let download: Blob | undefined;
  let filename = '';
  w.Blob = Blob;
  w.URL.createObjectURL = blob => { assert.ok(blob instanceof Blob); download = blob; return 'blob:test'; };
  w.HTMLAnchorElement.prototype.click = function () { filename = this.download; };
  Object.defineProperty(w.navigator, 'clipboard', { value: { async writeText(text: string) { copied = text; } } });
  let badge = '';
  api.action.setBadgeText = async details => { badge = details.text; };
  start();
  await wait(0);
  assert.equal(badge, '2');
  assert.equal(w.document.documentElement.lang, 'en');
  assert.equal($('h1').textContent, 'Table Extractor');
  assert.equal($<HTMLSelectElement>('#filter').value, 'data');
  assert.equal(all('.card').length, 2);
  assert.equal(all('.pick:checked').length, 2);
  assert.equal($('#page-meta').textContent, 'reports.example.com · 2 tables');
  $('#download-all').click();
  assert.ok(download);
  const initial = XLSX.read(Buffer.from(await download.arrayBuffer()));
  assert.deepEqual(initial.SheetNames, [table.caption.replace('/', ' '), 'Table 2']);
  change('#filter', 'all');
  assert.equal(all('.card').length, 3);
  assert.equal(all('.pick:checked').length, 2, 'Layout tables start unchecked');
  assert.equal(w.document.querySelector('.card h2 b'), null);
  assert.deepEqual(all('.card h2').map(el => el.textContent), [table.caption, 'Table 2', 'Nav']);
  assert.ok($('.card:last-child .meta').textContent.includes('1 row × 3 columns'));
  assert.equal($<HTMLSelectElement>('.format').value, 'tsv');
  $('.pick').click();
  assert.ok($<HTMLInputElement>('#select-all').indeterminate);
  change('#search', 'DESIGN', 'input');
  assert.ok($<HTMLButtonElement>('#download-all').disabled);
  await wait(125);
  assert.equal(all('.card').length, 1);
  assert.ok($<HTMLInputElement>('#select-all').checked);
  $('#download-all').click();
  assert.equal(filename, 'reports.example.com-tables.xlsx');
  assert.ok(download);
  const book = XLSX.read(Buffer.from(await download.arrayBuffer()));
  assert.deepEqual(book.SheetNames, ['Table 2']);
  assert.equal(book.Sheets['Table 2'].A2.v, '012');
  change('#filter', 'layout');
  assert.equal(all('.card').length, 0);
  assert.ok($<HTMLButtonElement>('#download-all').disabled);
  $('.empty button').click();
  assert.equal(all('.card').length, 3);
  assert.ok(!$<HTMLInputElement>('.pick').checked);
  $('#select-all').click();
  assert.equal(all('.pick:checked').length, 3);
  $('#select-all').click();
  assert.ok($<HTMLButtonElement>('#download-all').disabled);
  $('.pick').click();
  $('.expand').click();
  assert.equal(all('#full tbody tr').length, 25);
  $('#all-columns').click();
  assert.ok($<HTMLButtonElement>('#apply').disabled);
  all('#full input')[2].click();
  all('#full input')[0].click();
  $('#next').click();
  assert.equal(all('#full tbody tr').length, 6);
  assert.equal(all('#full input:checked').length, 2);
  $('#apply').click();
  $('.expand').click();
  $('#all-columns').click();
  $('#cancel').click();
  assert.equal(all('.card:first-child .preview th').length, 2);
  change('.format', 'json');
  $('.copy').click();
  await wait(0);
  assert.deepEqual(JSON.parse(copied)[0], { Code: '007', Sales: '123' });
  assert.equal(data.lastFormat, 'json');
  $('.expand').click();
  $('#first-header').click();
  assert.equal($('#full tbody td').textContent, 'Code');
  $('#apply').click();
  $('.copy').click();
  await wait(0);
  assert.deepEqual(JSON.parse(copied)[0], { 'Column 1': 'Code', 'Column 3': 'Sales' });
  assert.equal(JSON.parse(copied).length, rows.length);
  change('#language', 'zh');
  assert.equal($('h1').textContent, '表格助手');
  assert.equal(w.document.documentElement.lang, 'zh-CN');
  assert.equal(data.language, 'zh');
  assert.equal($<HTMLSelectElement>('.format').value, 'json');
  assert.equal(all('.pick:checked').length, 1);
  assert.equal(all('.card:first-child .preview tr:first-child td').length, 2);
  change('.format', 'csv');
  $('.save').click();
  const csv = Buffer.from(await download.arrayBuffer());
  assert.equal(csv.toString('utf8').split('\r\n')[1], '007,123');
  assert.equal(csv.toString('utf8').charCodeAt(0), 0xfeff);
  $('#download-all').click();
  const selected = XLSX.read(Buffer.from(await download.arrayBuffer()));
  const sheetName = table.caption.replace("/", " ");
  assert.deepEqual(selected.SheetNames, [sheetName]);
  assert.equal(selected.Sheets[sheetName].B2.v, 123);
  assert.equal(selected.Sheets[sheetName].C2, undefined);
  $('#hover-site').click();
  await wait(0);
  assert.ok(data.hoverDisabledHosts?.['reports.example.com']);
  $('#hover-global').click();
  await wait(0);
  assert.equal(data.hoverEnabled, false);
  assert.ok($<HTMLInputElement>('#hover-site').disabled);
  await w.chrome.runtime.sendMessage({ type: 'tp-dirty' });
  assert.equal($('#dirty').hidden, false);
  api.tabs.query = async () => [{ id: 1, url: 'chrome://extensions' }];
  $('#dirty').click();
  await wait(0);
  assert.ok($('.empty').textContent.includes('浏览器'));
  assert.ok($<HTMLButtonElement>('#download-all').disabled);
  change('#language', 'auto');
  assert.ok($('.empty').textContent.includes('Browser pages'));
  w.close();
}

{
  const layout = { ...table, layout: true, rows: [['Home', 'Help']], rowCount: 1, colCount: 2, headerRowCount: 0 };
  const { w, api, $, all, start, change } = setup(read('popup/popup.html'), 'zh-CN', {}, [{ frameId: 0, result: [layout] }]);
  let badge = 'stale';
  api.action.setBadgeText = async details => { badge = details.text; };
  start();
  await wait(0);
  assert.equal(badge, '');
  assert.equal(all('.card').length, 0);
  assert.equal($('.empty strong').textContent, '未发现数据表');
  change('#language', 'en');
  assert.equal($('.empty button').textContent, 'Show layout tables (1)');
  $('.empty button').click();
  assert.equal(all('.card').length, 1);
  assert.equal(all('.pick:checked').length, 0);
  assert.ok($<HTMLButtonElement>('#download-all').disabled);
  $('.pick').click();
  assert.ok(!$<HTMLButtonElement>('#download-all').disabled);
  w.close();
}

{
  const { w, $, load, api } = setup(`
    <table id="comment"><tr><td><img alt="Example"></td><td></td><td><time>12:10</time>Reply</td></tr></table>
    <table id="layout"><tr><td>Home</td><td>About</td></tr></table>
    <table id="metric"><tr><th>Code</th><td>007</td></tr></table>`);
  const events: boolean[] = [];
  api.runtime.onMessage.addListener(message => {
    if (message.type === 'tp-context-target') events.push(message.inside);
  });
  for (const file of manifest.content_scripts[0].js) load(file);
  assert.ok(w.__tablePicker);
  assert.equal(w.__tablePicker.scan().length, 2);
  const root = $('#__tp-root').shadowRoot;
  assert.ok(root);
  for (const selector of ['#comment td', '#layout td']) {
    $(selector).dispatchEvent(new w.MouseEvent('mouseover', { bubbles: true, composed: true }));
    assert.equal(root.querySelector('#__tp-icon'), null);
  }
  $('#metric td').dispatchEvent(new w.MouseEvent('mouseover', { bubbles: true, composed: true }));
  assert.ok(root.querySelector('#__tp-icon'));
  assert.deepEqual(events, [false, true]);
  w.close();
}

{
  const { w, api, $, all, start } = setup(read('popup/popup.html'));
  const calls: TestInjection[] = [];
  w.chrome.runtime.getManifest = () => manifest;
  api.scripting.executeScript = async call => {
    calls.push(call);
    if (calls.length === 1) return [frames[0], { frameId: 8, result: null }];
    if (call.files) return [];
    return call.target.frameIds ? [frames[1]] : frames;
  };
  start();
  await wait(0);
  assert.deepEqual(Array.from(calls[1].target.frameIds ?? []), [8]);
  assert.deepEqual(calls[1].files, manifest.content_scripts[0].js);
  assert.equal(all('.card').length, 2);
  $('#rescan').click();
  await wait(0);
  assert.equal(calls.filter(call => call.files).length, 1);
  assert.equal(all('.card').length, 2);
  w.close();
}

{
  const { w, $, all, data, start, change } = setup(read('options/options.html'), 'zh-HK');
  start();
  await wait(0);
  assert.equal(w.document.documentElement.lang, 'zh-CN');
  assert.equal(all('#list li').length, 13);
  $('#common').click();
  assert.equal(all('li input:checked').length, 5);
  assert.equal(all('#preview .flex').length, 6);
  $('.down').click();
  assert.equal(data.formatPrefs?.[0].id, 'md');
  for (const box of all('#list input:checked')) box.click();
  assert.equal(all('#list input:checked').length, 1);
  assert.equal($('#status').textContent, '至少保留一种格式。');
  change('#language', 'en');
  assert.equal($('h1').textContent, 'Formats & order');
  assert.equal($('#preview .quick').textContent, 'Quick copy · JSON');
  $('#reset').click();
  assert.equal(all('li input:checked').length, 13);
  assert.equal(data.formatPrefs?.[0].id, 'xlsx');
  await wait(0);
  w.close();
}

{
  const { w, $, load, data } = setup('<table style="outline: 1px solid red; box-shadow: 0 1px 4px black !important"><tr><th>Code</th><th>City</th></tr><tr><td>007</td><td>成都</td></tr></table>', 'en');
  const originalShadow = $('table').style.boxShadow;
  w.document.elementFromPoint = () => $('td');
  w.HTMLElement.prototype.getBoundingClientRect = () => new w.DOMRect(10, 20, 290, 80);
  let copied = '';
  Object.defineProperty(w.navigator, 'clipboard', { value: { async writeText(text: string) { copied = text; } } });
  for (const file of manifest.content_scripts[0].js) load(file);
  $('td').dispatchEvent(new w.MouseEvent('mouseover', { bubbles: true, composed: true }));
  const ui = $('#__tp-root').shadowRoot;
  assert.ok(ui);
  assert.match($('table').style.boxShadow, /\b(?:0(?:px)? ){3}2px\b/);
  assert.match($('table').style.boxShadow, /\b0(?:px)? 1px 4px\b/);
  find(ui, '#__tp-icon').click();
  assert.equal(find(ui, '.summary').textContent, '2 rows × 2 columns');
  assert.equal(ui.querySelectorAll('.row').length, 13);
  // Narrow frame: keep the resized menu in view and above a low trigger.
  Object.assign(w, { innerWidth: 220, innerHeight: 230 });
  $('table').getBoundingClientRect = () => new w.DOMRect(0, 160, 218, 55);
  find(ui, '#__tp-icon').getBoundingClientRect = () => new w.DOMRect(0, 0, 24, 24);
  const menu = find(ui, '#__tp-menu');
  menu.getBoundingClientRect = () => new w.DOMRect(0, 0, 204, 144);
  w.dispatchEvent(new w.Event('resize'));
  assert.equal(menu.style.left, '8px');
  assert.equal(menu.style.top, '20px');
  assert.equal(menu.style.getPropertyValue('--menu-space'), '156px');
  await w.chrome.storage.local.set({ language: 'zh' });
  assert.equal(find(ui, '#__tp-quick').textContent, '一键复制 TSV（Excel）');
  assert.equal(find(ui, '#__tp-icon').getAttribute('aria-label'), '提取这个表格');
  const cell = $('td').firstChild;
  assert.ok(cell instanceof w.Text);
  cell.data = '008';
  await wait(470);
  find(ui, '[data-copy=json]').click();
  await wait(0);
  assert.equal(data.lastFormat, 'json');
  assert.equal(JSON.parse(copied)[0].Code, '008');
  assert.equal(find(ui, '#__tp-toast').textContent, '已复制');
  w.__tablePicker.clearHighlight();
  assert.equal($('table').style.outline, '1px solid red');
  assert.equal($('table').style.boxShadow, originalShadow);
  assert.equal($('table').style.getPropertyPriority('box-shadow'), 'important');
  await w.chrome.storage.local.set({ hoverEnabled: false });
  assert.ok(find(ui, '#__tp-icon').hidden);
  w.close();
}

{
  const { w, load } = setup('', 'en-US', { language: 'zh' });
  const menu = { id: '', title: '', visible: false };
  let title = '';
  const listener = { addListener() {} };
  Object.assign(w.chrome.runtime, { onInstalled: listener, onStartup: listener });
  Object.assign(w.chrome.action, { setTitle(options: { title: string }) { title = options.title; } });
  Object.assign(w.chrome, { contextMenus: {
    removeAll(done: () => void) { done(); },
    create(options: typeof menu) { Object.assign(menu, options); },
    update(id: string, options: Partial<typeof menu>, done?: () => void) {
      assert.equal(id, menu.id);
      Object.assign(menu, options);
      done?.();
    },
    onClicked: listener
  } });
  load('src/background.js');
  assert.equal(menu.title, '下载表格为 Excel');
  assert.equal(title, '表格助手：提取页面表格');
  await w.chrome.storage.local.set({ language: 'en' });
  assert.equal(menu.title, 'Download table as Excel');
  assert.equal(title, 'Extract tables from this page');
  await w.chrome.runtime.sendMessage({ type: 'tp-context-target', inside: true });
  assert.equal(menu.visible, true);
  await w.chrome.runtime.sendMessage({ type: 'tp-context-target', inside: false });
  assert.equal(menu.visible, false);
  set('en');
  assert.equal(formats.fileBase({}, 4), 'Table 5');
  assert.equal(formats.formatById('python').label, 'Python list');
  assert.equal(formats.formatById('ascii').label, 'ASCII table');
  assert.ok(formats.toJSON([[''], ['A']]).includes('"Column 1"'));
  w.close();
}

console.log('Bilingual popup, workbook, options and content tests passed');

{
  const { w, $, all, start, data } = setup(read('popup/popup.html'), 'en', {}, frames);
  const jobs: { signal: AbortSignal; add: (rows: string[][]) => void }[] = [];
  w.__scanPageImages = async (_id: number, signal: AbortSignal, add: (rows: string[][]) => void) => {
    jobs.push({ signal, add });
    await new Promise(resolve => signal.addEventListener('abort', resolve));
    return false;
  };
  start();
  await wait(0);
  assert.equal($<HTMLAnchorElement>('#feedback').href, 'https://github.com/zcpua/table-extractor-extension/issues/new');
  assert.equal(jobs.length, 0);
  assert.equal($<HTMLInputElement>('#image-scan').checked, false);
  $('#image-scan').click();
  await wait(0);
  assert.equal(data.scanPageImages, true);
  assert.equal(jobs.length, 1);
  assert.equal(all('.card').length, 2);
  const first = $('.pick');
  first.click();
  const imageRows = [['Code', 'Cost'], ['001', '2']];
  jobs[0].add(imageRows);
  assert.equal(all('.card').length, 3);
  assert.equal($('.pick'), first);
  assert.equal($<HTMLInputElement>('.pick').checked, false);
  assert.equal($('.card:last-child .kind').textContent, 'OCR');
  assert.equal($<HTMLInputElement>('.card:last-child .pick').checked, false);
  $('#rescan').click();
  await wait(0);
  assert.ok(jobs[0].signal.aborted);
  jobs[0].add(imageRows);
  assert.equal(all('.card').length, 2);
  jobs[1].add(imageRows);
  $('#image-scan').click();
  await wait(0);
  assert.ok(jobs[1].signal.aborted);
  assert.equal(all('.card').length, 2);
  assert.equal(data.scanPageImages, false);
  w.close();
}

{
  const { w, $, start } = setup(read('popup/popup.html'), 'en', { scanPageImages: true }, []);
  w.__scanPageImages = async () => true;
  start();
  await wait(0);
  assert.equal($<HTMLInputElement>('#image-scan').checked, true);
  assert.match($('#image-status').textContent || '', /Select area/);
  assert.match($('#list').textContent || '', /No tables found/);
  w.close();
}
