import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { JSDOM } from 'jsdom';
import XLSX from 'xlsx';
import * as detection from '../src/extract.ts';
import * as formats from '../src/formats.ts';
import { set } from '../src/i18n.ts';
import type { TableModel } from '../src/model.ts';

set('zh');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(root, 'dist/test/index.html'), 'utf8');
const iframeHtml = fs.readFileSync(path.join(root, 'dist/test/iframe.html'), 'utf8');

function load(source: string, url?: string) {
  const dom = new JSDOM(source, {
    url: url || 'http://127.0.0.1:8765/index.html',
    runScripts: 'outside-only'
  });
  if (source === html) dom.window.eval(fs.readFileSync(path.join(root, 'dist/test/fixture.js'), 'utf8'));
  return dom;
}

function byCaption(tables: TableModel[], caption: string) {
  const found = tables.find((table) => table.caption === caption);
  assert.ok(found, '缺少表格：' + caption + '；实际有 ' + tables.map((table) => table.caption).join('、'));
  return found;
}

const dom = load(html);
const collected = detection.collect(dom.window.document);
const ordered = detection.orderTables(collected.map((table, index) => ({ ...table, order: index })));
const captions = ordered.map((table) => table.caption);

assert.deepEqual(captions, [
  '销售明细',
  '分区业绩（万元）',
  '员工名册',
  '数字摘要',
  '订单 A-10086',
  '订单明细',
  '影子库存',
  '归档数据',
  '门店库存',
  '顶部导航',
  '侧栏'
]);
assert.ok(!captions.includes('装饰表格'));

const sales = byCaption(ordered, '销售明细');
assert.equal(sales.kind, 'html');
assert.equal(sales.layout, false);
assert.equal(sales.hidden, false);
assert.deepEqual(sales.rows, [
  ['日期', '品名', '数量', '单价', '金额'],
  ['2024-03-01', '龙井茶叶', '12', '88', '1056'],
  ['2024-03-02', '普洱茶饼', '3', '268', '804'],
  ['2024-03-05', '白瓷茶杯', '20', '36.5', '730'],
  ['合计', '', '35', '', '2590']
]);

const merged = byCaption(ordered, '分区业绩（万元）');
assert.equal(merged.rowCount, 5);
assert.equal(merged.colCount, 3);
assert.equal(merged.headerRowCount, 2);
assert.deepEqual(merged.rows, [
  ['大区', '2024', ''],
  ['', '上半年', '下半年'],
  ['华东', '1280', '1560'],
  ['华南', '980', '1100'],
  ['华北', '860', '905']
]);

const people = byCaption(ordered, '员工名册');
assert.equal(people.kind, 'aria');
assert.deepEqual(people.rows, [
  ['工号', '姓名', '城市', '部门'],
  ['007', '王芳', '成都', '设计'],
  ['018', '李明', '杭州', '销售']
]);

const figures = byCaption(ordered, '数字摘要');
assert.equal(figures.rows[4][1], '007');
assert.equal(figures.rows[5][1], '请于周五前发货\n联系人：周倩');

const order = byCaption(ordered, '订单 A-10086');
assert.deepEqual(order.rows, [
  ['订单号', '明细'],
  ['A-10086', '（嵌套表格）']
]);
assert.ok(!order.rows.flat().includes('茶叶'));
const lines = byCaption(ordered, '订单明细');
assert.deepEqual(lines.rows, [
  ['品名', '数量'],
  ['茶叶', '2'],
  ['茶杯', '4']
]);

const shadow = byCaption(ordered, '影子库存');
assert.equal(shadow.rows[1][0], '成都仓');
assert.equal(shadow.inFrame, false);

const archive = byCaption(ordered, '归档数据');
assert.equal(archive.hidden, true);
assert.equal(archive.layout, false);
assert.equal(archive.rows[1][1], '已封存');

assert.equal(byCaption(ordered, '顶部导航').layout, true);
assert.equal(byCaption(ordered, '侧栏').layout, true);
const stores = byCaption(ordered, '门店库存');
assert.equal(stores.kind, 'div');
assert.equal(stores.layout, false);
assert.deepEqual(stores.rows, [
  ['门店', '城市', '库存'],
  ['春熙店', '成都', '16'],
  ['湖滨店', '杭州', '9'],
  ['宽窄店', '成都', '11']
]);
assert.ok(captions.indexOf('门店库存') > captions.indexOf('归档数据'));
assert.ok(captions.indexOf('门店库存') < captions.indexOf('顶部导航'));
assert.ok(ordered.slice(0, 8).every((table) => !table.layout && table.kind !== 'div'));
assert.ok(ordered.slice(9).every((table) => table.layout));

const peopleJson = JSON.parse(formats.toJSON(people.rows));
assert.equal(peopleJson[0].姓名, '王芳');
assert.equal(peopleJson[0].工号, '007');
assert.equal(peopleJson[1].城市, '杭州');
const sql = formats.toSQL(people.rows, '员工名册');
assert.ok(sql.includes('INSERT INTO "员工名册"'));
assert.ok(sql.includes("'王芳'"));
assert.ok(sql.includes("'007'"));
assert.ok(formats.toPython(people.rows).includes('"王芳"'));
assert.ok(formats.toPandas(people.rows).includes('import pandas as pd'));
assert.ok(formats.toPandas(people.rows).includes('"成都"'));
assert.ok(formats.toYAML(people.rows).includes('姓名: 王芳'));
assert.ok(formats.toLatex(people.rows).includes('\\begin{tabular}'));
assert.ok(formats.toLatex(people.rows).includes('王芳'));
assert.ok(formats.toASCII(people.rows).includes('王芳'));
assert.ok(formats.toASCII(people.rows).includes('|'));
assert.ok(formats.toR(people.rows).includes('data.frame'));
assert.ok(formats.toR(people.rows).includes('王芳'));
assert.ok(formats.toHTML(people.rows).includes('<th>姓名</th>'));
const linkFarm = load('<div><div><a>首页</a></div><div><a>档案</a></div><div><a>联系</a></div></div>');
assert.equal(detection.collect(linkFarm.window.document).length, 0);

// Forum replies often use one HTML table per message, with an avatar, a
// spacer and a full post in the last cell. The alt text is not a data column.
const replies = Array.from({ length: 22 }, (_, index) => `
  <div class="reply">
    <table><tr>
      <td width="48"><a href="/member/${index}"><img class="avatar" alt="User ${index}"></a></td>
      <td width="10">&nbsp;</td>
      <td><strong><a href="/member/${index}">User ${index}</a></strong>
        <time>12:10</time><div>Example comment ${index}</div></td>
    </tr></table>
    <div class="separator"></div>
  </div>`).join('');
const thread = load(`<main>${replies}</main>`);
assert.equal(detection.collect(thread.window.document).length, 0, 'Replies are not data grid rows');
const form = load(`<div>
  <label><input type="checkbox"><span>Daily</span></label>
  <label><input type="checkbox"><span>Weekly</span></label>
  <label><input type="checkbox"><span>Monthly</span></label>
</div><table><tr><td><label for="q">Search</label></td><td><input id="q" value="ABC"></td></tr></table>`);
assert.equal(detection.collect(form.window.document).length, 0);
const mixed = load(`<div>${replies}</div>
  <table><tr><th scope="row">Stock</th><td>007</td></tr></table>
  <table><caption>Sales</caption><tr><td>East</td><td>45</td></tr></table>
  <table><tr><td>Region</td><td>North</td></tr></table>
  <table><tr><th>Avatar</th><th>Score</th></tr><tr><td><img alt="A"></td><td>20</td></tr></table>
  <div role="grid"><div role="row"><div role="gridcell">Office</div><div role="gridcell">East</div></div></div>`);
assert.deepEqual(detection.collect(mixed.window.document).map(item => [item.rows[0][0], item.layout]), [
  ['Stock', false], ['East', false], ['Region', true], ['Avatar', false], ['Office', false]
]);

const iframeDom = load(iframeHtml, 'http://127.0.0.1:8765/iframe.html');
const suppliers = detection.collect(iframeDom.window.document);
assert.equal(suppliers.length, 1);
assert.equal(suppliers[0].caption, '供应商');
assert.equal(suppliers[0].inFrame, false);
assert.equal(suppliers[0].rows[1][0], '青城茶业');
assert.equal(suppliers[0].rows[1][2], '028-8600111');

const quoteDom = load(`<!DOCTYPE html><table><tr><td>他说"好"\t茶</td><td>第二行
还在</td></tr><tr><td>乙</td><td>2</td></tr></table>`);
const quoted = detection.collect(quoteDom.window.document)[0];
const csv = formats.toCSV(quoted.rows);
assert.equal(csv.charCodeAt(0), 0xFEFF);
assert.ok(csv.includes('"他说""好""\t茶"'));
assert.ok(csv.includes('"第二行\n还在"'));
assert.ok(csv.includes('\r\n'));
const csvBytes = Buffer.from(csv, 'utf8');
assert.deepEqual([...csvBytes.subarray(0, 3)], [0xEF, 0xBB, 0xBF]);

const tsv = formats.toTSV(sales.rows);
assert.ok(tsv.startsWith('日期\t品名\t数量\t单价\t金额\r\n'));
assert.ok(tsv.includes('龙井茶叶'));
assert.ok(!tsv.startsWith('\uFEFF'));

const markdown = formats.toMarkdown(people.rows);
assert.ok(markdown.startsWith('| 工号 | 姓名 | 城市 | 部门 |\n| --- | --- | --- | --- |\n'));
assert.ok(markdown.includes('| 007 | 王芳 | 成都 | 设计 |'));

assert.deepEqual(formats.inferCell('007'), { t: 's', v: '007' });
assert.deepEqual(formats.inferCell('018'), { t: 's', v: '018' });
assert.deepEqual(formats.inferCell('-320'), { t: 'n', v: -320 });
assert.deepEqual(formats.inferCell('12.5%'), { t: 's', v: '12.5%' });
assert.deepEqual(formats.inferCell('1234567.89'), { t: 'n', v: 1234567.89 });
assert.deepEqual(formats.inferCell('028-8600111'), { t: 's', v: '028-8600111' });

const bytes = formats.toWorkbookArray([...ordered, ...suppliers], XLSX);
const book = XLSX.read(Buffer.from(bytes), { type: 'buffer' });
assert.ok(book.SheetNames.includes('销售明细'));
assert.ok(book.SheetNames.includes('员工名册'));
assert.ok(book.SheetNames.includes('分区业绩（万元）'));
assert.ok(book.SheetNames.includes('供应商'));

function cellByValue(sheet: XLSX.WorkSheet, value: string | number): XLSX.CellObject {
  for (const address of Object.keys(sheet)) {
    if (address.startsWith('!')) continue;
    if (sheet[address].v === value) return sheet[address];
  }
  assert.fail("Cell not found: " + value);
}

const peopleSheet = book.Sheets['员工名册'];
const idCell = cellByValue(peopleSheet, '007');
assert.ok(idCell, 'xlsx 中应保留 007');
assert.equal(idCell.t, 's');
assert.equal(cellByValue(peopleSheet, '王芳').v, '王芳');
assert.equal(cellByValue(book.Sheets['分区业绩（万元）'], 1280).t, 'n');
assert.equal(cellByValue(book.Sheets['数字摘要'], '12.5%').t, 's');
assert.equal(cellByValue(book.Sheets['数字摘要'], -320).t, 'n');
assert.ok(String(cellByValue(book.Sheets['数字摘要'], '请于周五前发货\n联系人：周倩').v).includes('周倩'));
assert.equal(cellByValue(book.Sheets['影子库存'], '成都仓').v, '成都仓');
assert.equal(cellByValue(book.Sheets['供应商'], '青城茶业').v, '青城茶业');

const bomb = load('<table><tr><th rowspan="80">大</th><th colspan="99999">宽</th></tr><tr><td>余</td><td>1</td></tr></table>');
const wide = detection.collect(bomb.window.document)[0];
assert.ok(wide.colCount <= 200);
assert.equal(wide.rowCount, 2);
assert.equal(wide.rows[0][0], '大');
assert.equal(wide.rows[0][1], '宽');
assert.equal(wide.rows[1][0], '');
assert.equal(wide.rows[1][1], '余');
assert.equal(wide.rows[1][2], '1');

const framed = detection.presentFrames([
  { frameId: 0, tables: [{ kind: 'html', headerRowCount: 0, hidden: false, truncated: false, inFrame: false, caption: '布局', rows: [['只有']], rowCount: 1, colCount: 1, layout: true, localId: 0 }] },
  { frameId: 7, tables: [{ kind: 'html', headerRowCount: 0, hidden: false, truncated: false, inFrame: true, caption: '供应商', rows: [['名称'], ['青城']], rowCount: 2, colCount: 1, layout: false, localId: 0 }] }
]);
assert.deepEqual(framed.map((table) => table.caption), ['供应商', '布局']);
assert.equal(framed[0].frameId, 7);

const xlsxPath = path.join(root, 'dist/extension/lib/xlsx.mini.min.js');
const xlsxSource = fs.readFileSync(xlsxPath, 'utf8');
const vendorDom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { runScripts: 'outside-only' });
vendorDom.window.eval(xlsxSource);
const vendor: typeof XLSX = vendorDom.window.XLSX;
assert.equal(typeof vendor.write, 'function');
vendorDom.window.eval(xlsxSource);
assert.equal(vendorDom.window.XLSX.version, '0.20.3');
const round = vendor.write(
  (() => {
    const wb = vendor.utils.book_new();
    const ws = vendor.utils.aoa_to_sheet([['城市'], ['北京']]);
    vendor.utils.book_append_sheet(wb, ws, '表');
    return wb;
  })(),
  { bookType: 'xlsx', type: 'array' }
);
const roundBook = XLSX.read(Buffer.from(round), { type: 'buffer' });
assert.deepEqual(XLSX.utils.sheet_to_json(roundBook.Sheets['表'], { header: 1 }), [['城市'], ['北京']]);

globalThis.XLSX = XLSX;
const bare = formats.toWorkbookArray([{ caption: '回归', rows: [['甲'], ['乙']] }]);
const bareBook = XLSX.read(Buffer.from(bare), { type: 'buffer' });
assert.deepEqual(XLSX.utils.sheet_to_json(bareBook.Sheets['回归'], { header: 1 }), [['甲'], ['乙']]);

assert.deepEqual(formats.FORMATS.slice(0, 4).map((format) => format.id), ['xlsx', 'md', 'tsv', 'csv']);

const custom = formats.normalizeFormatPrefs([
  { id: 'csv', enabled: true },
  { id: 'xlsx', enabled: false },
  { id: 'md', enabled: true },
  { id: 'nope', enabled: true },
  { id: 'csv', enabled: false }
]);
assert.deepEqual(custom.slice(0, 3).map((item) => item.id), ['csv', 'xlsx', 'md']);
assert.equal(custom.find((item) => item.id === 'csv')?.enabled, true);
assert.equal(custom.find((item) => item.id === 'xlsx')?.enabled, false);
assert.equal(custom.length, formats.FORMATS.length);
assert.deepEqual(formats.visibleFormats(custom).slice(0, 2).map((format) => format.id), ['csv', 'md']);
assert.equal(formats.resolveQuickFormat('md', custom).id, 'md');
const onlyCsv = formats.normalizeFormatPrefs(formats.FORMATS.map((format) => ({
  id: format.id,
  enabled: format.id === 'csv'
})));
assert.deepEqual(formats.visibleFormats(onlyCsv).map((format) => format.id), ['csv']);
assert.equal(formats.resolveQuickFormat('tsv', onlyCsv).id, 'csv');
const none = formats.normalizeFormatPrefs(formats.FORMATS.map((format) => ({ id: format.id, enabled: false })));
assert.equal(none.filter((item) => item.enabled).length, 1);
assert.equal(formats.resolveQuickFormat('missing', null).id, 'xlsx');
assert.ok(formats.ICONS.copy.includes('<svg'));
assert.ok(formats.ICONS.download.includes('<svg'));


const fields = load(`<table><tr><th>Name</th><th>Private</th></tr>
  <tr><td><input value="Name"></td><td><input type="password" value="test">
  <input type="hidden" value="omit"><input type="file"></td></tr></table>`);
assert.deepEqual(detection.collect(fields.window.document)[0].rows[1], ['Name', '']);
fields.window.document.querySelector('input')!.value = '';
assert.deepEqual(detection.collect(fields.window.document)[0].rows[1], ['', '']);
assert.equal(wide.truncated, true);
const reserved = JSON.parse(formats.toJSON([['__proto__', 'constructor', 'constructor'], ['A', 'B', 'C']]));
assert.equal(reserved[0].__proto__, 'A');
assert.equal(reserved[0].constructor, 'B');
assert.equal(reserved[0].constructor_2, 'C');

assert.deepEqual(order.nestedCells, [[1, 1]]);
const noHeader = { rows: [['007', '成都'], ['008', '杭州']], headerRowCount: 0 };
for (const id of ['json', 'sql', 'pandas', 'yaml', 'r'] as const) {
  const text = formats.renderTable(id, noHeader, 0);
  assert.ok(text.includes('列1') && text.includes('007') && text.includes('杭州'), id);
}
assert.ok(formats.renderTable('html', noHeader, 0).includes('<td>007</td>'));
assert.equal(formats.renderTable('tsv', noHeader, 0), '007\t成都\r\n008\t杭州');
console.log('unit ok', captions.length, 'tables;', book.SheetNames.length, 'sheets');

// Switch panels may be injected through a shadow host by another extension.
{
  const doc = load('<div id="panel"></div>').window.document;
  const root = doc.getElementById('panel')!.attachShadow({ mode: 'open' });
  root.innerHTML = `<div>
    <div><span>允许在此网站运行</span><input type="checkbox"></div>
    <div><span>始终翻译此站点</span><span><input type="checkbox" checked></span></div>
    <div><span>example.org</span><button>管理黑名单</button></div>
  </div>`;
  assert.equal(detection.collect(doc).length, 0);
  root.innerHTML = '<div><div><span>允许在此网站运行</span><span>on</span></div>' +
    '<div><span>始终翻译此站点</span><span>on</span></div><div><span>tabwright.dev</span><span>管理黑名单</span></div></div>';
  assert.equal(detection.collect(doc).length, 0);
  const grid = '<div><div><span>Server</span><span>Status</span></div>' +
    '<div><span>East</span><span>on</span></div><div><span>West</span><span>on</span></div></div>';
  root.innerHTML = '<section role="menu">' + grid + '</section>';
  assert.equal(detection.collect(doc).length, 0);
  root.innerHTML = grid;
  assert.equal(detection.collect(doc)[0].kind, 'div');
}
