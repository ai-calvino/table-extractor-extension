import type { WorkSheet } from 'xlsx';
import { t } from './i18n.ts';
import type { Rows, ExportTable } from './model.ts';

function csvField(value: string) {
  const text = value == null ? '' : String(value);
  if (/[",\r\n]/.test(text)) return '"' + text.replace(/"/g, '""') + '"';
  return text;
}

function tsvField(value: string) {
  const text = value == null ? '' : String(value);
  if (/["\t\r\n]/.test(text)) return '"' + text.replace(/"/g, '""') + '"';
  return text;
}

export function toCSV(rows: Rows) {
  const body = (rows || []).map(function (row) {
    return row.map(csvField).join(',');
  }).join('\r\n');
  return '\uFEFF' + body;
}

export function toTSV(rows: Rows) {
  return (rows || []).map(function (row) {
    return row.map(tsvField).join('\t');
  }).join('\r\n');
}

function mdField(value: string) {
  return String(value == null ? '' : value).replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
}

export function toMarkdown(rows: Rows) {
  if (!rows || !rows.length) return '';
  let width = 0;
  rows.forEach(function (row) { width = Math.max(width, row.length); });
  const norm = rows.map(function (row) {
    const copy = row.map(mdField);
    while (copy.length < width) copy.push('');
    return copy;
  });
  const lines = [norm[0], norm[0].map(function () { return '---'; })].concat(norm.slice(1));
  return lines.map(function (row) { return '| ' + row.join(' | ') + ' |'; }).join('\n');
}

export function inferCell(value: string): { t: 'n'; v: number } | { t: 's'; v: string } {
  const text = value == null ? '' : String(value);
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(text)) {
    const digits = text.replace('-', '').replace('.', '');
    if (digits.length <= 15) return { t: 'n', v: Number(text) };
  }
  return { t: 's', v: text };
}

function displayWidth(value: string) {
  let width = 0;
  const text = String(value == null ? '' : value);
  for (let i = 0; i < text.length; i++) width += text.charCodeAt(i) > 255 ? 2 : 1;
  return Math.min(40, Math.max(8, width + 2));
}

function uniqueSheetName(caption: string | undefined, index: number, used: Set<string>) {
  const fallback = t('tableBase', index + 1);
  let base = String(caption || fallback).replace(/[\\/*?:\[\]]/g, ' ').replace(/\s+/g, ' ').trim() || fallback;
  const chars = Array.from(base).slice(0, 31);
  base = chars.join('');
  let name = base;
  let n = 2;
  while (used.has(name.toLowerCase())) {
    const suffix = ' ' + n++;
    name = Array.from(base).slice(0, 31 - Array.from(suffix).length).join('') + suffix;
  }
  used.add(name.toLowerCase());
  return name;
}

export function toWorkbookArray(tables: ExportTable[], XLSX?: typeof import('xlsx')): ArrayBuffer {
  const lib = XLSX ?? globalThis.XLSX;
  if (!lib || !lib.utils) throw new Error(t('missingExcel'));
  const wb = lib.utils.book_new();
  const used = new Set<string>();
  (tables || []).forEach(function (table, index) {
    const rows = table.rows && table.rows.length ? table.rows : [['']];
    const sheet: WorkSheet = {};
    let maxC = 0;
    const widths: number[] = [];
    rows.forEach(function (row, r) {
      maxC = Math.max(maxC, row.length);
      row.forEach(function (value, c) {
        sheet[lib.utils.encode_cell({ r: r, c: c })] = inferCell(value);
        widths[c] = Math.max(widths[c] || 8, displayWidth(value));
      });
    });
    sheet['!ref'] = lib.utils.encode_range({
      s: { r: 0, c: 0 },
      e: { r: Math.max(0, rows.length - 1), c: Math.max(0, maxC - 1) }
    });
    sheet['!cols'] = widths.map(function (wch) { return { wch: wch }; });
    if (table.merges?.length) {
      sheet['!merges'] = table.merges.map(([r, c, height, width]) => ({
        s: { r, c }, e: { r: r + height - 1, c: c + width - 1 }
      }));
    }
    lib.utils.book_append_sheet(wb, sheet, uniqueSheetName(table.caption, index, used));
  });
  return lib.write(wb, { bookType: 'xlsx', type: 'array' });
}

export function fileBase(table: Pick<ExportTable, 'caption'>, index: number) {
  const fallback = t('tableBase', index + 1);
  const raw = (table && table.caption) || fallback;
  const clean = String(raw).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(clean || fallback).slice(0, 40).join('');
}

function uniqueHeaders(rows: Rows) {
  const header = (rows && rows[0]) || [];
  const seen = new Set<string>();
  return header.map(function (value, index) {
    let name = String(value == null ? '' : value).trim() || (t('column', index + 1));
    let base = name;
    let n = 2;
    while (seen.has(name)) name = base + '_' + (n++);
    seen.add(name);
    return name;
  });
}

function bodyRows(rows: Rows) {
  return (rows || []).slice(1);
}

function jsonText(value: string) {
  return JSON.stringify(value == null ? '' : String(value));
}

export function toJSON(rows: Rows) {
  const headers = uniqueHeaders(rows);
  const objects = bodyRows(rows).map(function (row) {
    const obj: Record<string, string> = Object.create(null);
    headers.forEach(function (key, index) {
      obj[key] = row[index] == null ? '' : String(row[index]);
    });
    return obj;
  });
  return JSON.stringify(objects, null, 2);
}

function htmlEscape(value: string) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function toHTML(rows: Rows, hasHeader = true) {
  const data = rows || [];
  function renderRow(row: string[], tag: 'td' | 'th') {
    return '<tr>' + row.map(function (value) {
      return '<' + tag + '>' + htmlEscape(value).replace(/\n/g, '<br>') + '</' + tag + '>';
    }).join('') + '</tr>';
  }
  const head = hasHeader === false ? '' : '<thead>\n' + renderRow(data[0] || [], 'th') + '\n</thead>\n';
  const body = (hasHeader === false ? data : bodyRows(data)).map(function (row) {
    return renderRow(row, 'td');
  }).join('\n');
  return '<table>\n' + head + '<tbody>\n' + body + '\n</tbody>\n</table>';
}

function sqlName(caption?: string) {
  let name = String(caption || 'sheet').trim() || 'sheet';
  return '"' + name.replace(/"/g, '""') + '"';
}

function sqlLiteral(value: string) {
  if (value == null || String(value) === '') return 'NULL';
  const text = String(value);
  if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(text)) return text;
  return "'" + text.replace(/'/g, "''") + "'";
}

export function toSQL(rows: Rows, caption?: string) {
  const headers = uniqueHeaders(rows);
  const table = sqlName(caption);
  const cols = headers.map(sqlName).join(', ');
  return bodyRows(rows).map(function (row) {
    const values = headers.map(function (_, index) { return sqlLiteral(row[index]); });
    return 'INSERT INTO ' + table + ' (' + cols + ') VALUES (' + values.join(', ') + ');';
  }).join('\n');
}

function latexEscape(value: string) {
  return String(value == null ? '' : value)
    .replace(/\\/g, '\\textbackslash{}')
    .replace(/([&%$#_{}])/g, '\\$1')
    .replace(/~/g, '\\textasciitilde{}')
    .replace(/\^/g, '\\textasciicircum{}')
    .replace(/\n/g, ' ');
}

export function toLatex(rows: Rows) {
  let width = 0;
  (rows || []).forEach(function (row) { width = Math.max(width, row.length); });
  const spec = new Array(width).fill('l').join(' ');
  const body = (rows || []).map(function (row) {
    const cells: string[] = [];
    for (let i = 0; i < width; i++) cells.push(latexEscape(row[i]));
    return cells.join(' & ') + ' \\\\';
  }).join('\n');
  return '\\begin{tabular}{' + spec + '}\n\\hline\n' + body + '\n\\hline\n\\end{tabular}';
}

export function toPython(rows: Rows) {
  const lines = (rows || []).map(function (row) {
    return '    [' + row.map(function (value) { return jsonText(value); }).join(', ') + ']';
  });
  return 'rows = [\n' + lines.join(',\n') + '\n]';
}

export function toPandas(rows: Rows) {
  const headers = uniqueHeaders(rows);
  const lines = bodyRows(rows).map(function (row) {
    const fields = headers.map(function (key, index) {
      return jsonText(key) + ': ' + jsonText(row[index]);
    });
    return '    {' + fields.join(', ') + '}';
  });
  return 'import pandas as pd\n\ndf = pd.DataFrame([\n' + lines.join(',\n') + '\n])';
}

function yamlScalar(value: string) {
  const text = value == null ? '' : String(value);
  if (text === '' || /[:#\n\r&*!|>'"%@`[\],{}]|^\s|\s$/.test(text) || /^(true|false|null|yes|no|~)$/i.test(text) || /^-?\d/.test(text)) {
    return jsonText(text);
  }
  return text;
}

export function toYAML(rows: Rows) {
  const headers = uniqueHeaders(rows);
  return bodyRows(rows).map(function (row) {
    const lines = ['-'];
    headers.forEach(function (key, index) {
      lines.push('  ' + yamlScalar(key) + ': ' + yamlScalar(row[index]));
    });
    return lines.join('\n');
  }).join('\n');
}

function displayUnits(value: string) {
  const text = String(value == null ? '' : value).replace(/\n/g, ' ');
  let width = 0;
  for (let i = 0; i < text.length; i++) width += text.charCodeAt(i) > 255 ? 2 : 1;
  return { text: text, width: width };
}

function padDisplay(value: string, width: number) {
  const shown = displayUnits(value);
  const gap = Math.max(0, width - shown.width);
  return shown.text + new Array(gap + 1).join(' ');
}

export function toASCII(rows: Rows) {
  let width = 0;
  (rows || []).forEach(function (row) { width = Math.max(width, row.length); });
  const cols = new Array<number>(width).fill(3);
  (rows || []).forEach(function (row) {
    for (let c = 0; c < width; c++) cols[c] = Math.max(cols[c], displayUnits(row[c]).width);
  });
  const rule = '+' + cols.map(function (size) { return new Array(size + 3).join('-'); }).join('+') + '+';
  const render = function (row: string[]) {
    const cells: string[] = [];
    for (let c = 0; c < width; c++) cells.push(padDisplay(row[c], cols[c]));
    return '| ' + cells.join(' | ') + ' |';
  };
  const lines = [rule];
  (rows || []).forEach(function (row, index) {
    lines.push(render(row));
    if (index === 0) lines.push(rule);
  });
  lines.push(rule);
  return lines.join('\n');
}

function rName(name: string) {
  const text = String(name || 'col');
  if (/^[A-Za-z.][A-Za-z0-9._]*$/.test(text)) return text;
  return '`' + text.replace(/`/g, '') + '`';
}

function rString(value: string) {
  return '"' + String(value == null ? '' : value).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n') + '"';
}

export function toR(rows: Rows) {
  const headers = uniqueHeaders(rows);
  const cols = headers.map(function (header, index) {
    const values = bodyRows(rows).map(function (row) { return rString(row[index]); });
    return '  ' + rName(header) + ' = c(' + values.join(', ') + ')';
  });
  return 'df <- data.frame(\n' + cols.join(',\n') + ',\n  stringsAsFactors = FALSE\n)';
}

export const ICONS = {
  copy: '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="5.2" y="1.8" width="8.2" height="10.6" rx="1.3" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M3.6 4.6H3.1A1.3 1.3 0 0 0 1.8 5.9v7A1.3 1.3 0 0 0 3.1 14.2H10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>',
  download: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2v7.2M5 7.1 8 10.2l3-3.1M2.8 13.5h10.4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'
};

export const FORMATS = [
  { id: 'xlsx', label: 'Excel', ext: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  { id: 'md', label: 'Markdown', ext: 'md', mime: 'text/markdown;charset=utf-8' },
  { id: 'tsv', get label() { return t('tsv'); }, ext: 'tsv', mime: 'text/tab-separated-values;charset=utf-8' },
  { id: 'csv', label: 'CSV', ext: 'csv', mime: 'text/csv;charset=utf-8' },
  { id: 'json', label: 'JSON', ext: 'json', mime: 'application/json;charset=utf-8' },
  { id: 'html', label: 'HTML', ext: 'html', mime: 'text/html;charset=utf-8' },
  { id: 'sql', label: 'SQL INSERT', ext: 'sql', mime: 'text/plain;charset=utf-8' },
  { id: 'latex', label: 'LaTeX', ext: 'tex', mime: 'text/plain;charset=utf-8' },
  { id: 'python', get label() { return t('python'); }, ext: 'py', mime: 'text/plain;charset=utf-8' },
  { id: 'pandas', label: 'pandas', ext: 'py', mime: 'text/plain;charset=utf-8' },
  { id: 'yaml', label: 'YAML', ext: 'yaml', mime: 'text/yaml;charset=utf-8' },
  { id: 'ascii', get label() { return t('ascii'); }, ext: 'txt', mime: 'text/plain;charset=utf-8' },
  { id: 'r', label: 'R data.frame', ext: 'R', mime: 'text/plain;charset=utf-8' }
] as const;

export type Format = (typeof FORMATS)[number];
export type FormatId = Format['id'];
export interface FormatPreference { id: FormatId; enabled: boolean }

// Object formats need field names even when the first row consists of data.
export function renderTable(id: FormatId, table: ExportTable, index: number) {
  let rows = table.rows;
  const hasHeader = table.headerRowCount !== 0;
  if (id === 'html') return toHTML(rows, hasHeader);
  if (!hasHeader && ['json', 'sql', 'pandas', 'yaml', 'r'].includes(id)) {
    const names = rows[0].map(function (_, i) {
      let n = (table.columns ? table.columns[i] : i) + 1;
      return t('column', n);
    });
    rows = [names].concat(rows);
  }
  return renderFormat(id, rows, { caption: table.caption || fileBase(table, index) });
}

export function renderFormat(id: FormatId, rows: Rows, meta?: Pick<ExportTable, 'caption'>) {
  const caption = meta && meta.caption;
  if (id === 'tsv') return toTSV(rows);
  if (id === 'csv') return toCSV(rows);
  if (id === 'md') return toMarkdown(rows);
  if (id === 'json') return toJSON(rows);
  if (id === 'html') return toHTML(rows);
  if (id === 'sql') return toSQL(rows, caption);
  if (id === 'latex') return toLatex(rows);
  if (id === 'python') return toPython(rows);
  if (id === 'pandas') return toPandas(rows);
  if (id === 'yaml') return toYAML(rows);
  if (id === 'ascii') return toASCII(rows);
  if (id === 'r') return toR(rows);
  return '';
}


export function isFormatId(id: unknown): id is FormatId {
  return FORMATS.some(format => format.id === id);
}

export function formatById(id: string): Format {
  return FORMATS.find(format => format.id === id) ?? FORMATS[0];
}

export function defaultFormatPrefs(): FormatPreference[] {
  return FORMATS.map(({ id }) => ({ id, enabled: true }));
}

export function normalizeFormatPrefs(raw: unknown): FormatPreference[] {
  const seen = new Set<FormatId>();
  const list: FormatPreference[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw as unknown[]) {
      if (!item || typeof item !== 'object' || !('id' in item) || !isFormatId(item.id) || seen.has(item.id)) continue;
      seen.add(item.id);
      const enabled = !('enabled' in item) || (item.enabled !== false && item.enabled !== 'false');
      list.push({ id: item.id, enabled });
    }
  }
  for (const { id } of FORMATS) {
    if (!seen.has(id)) list.push({ id, enabled: true });
  }
  if (!list.some(item => item.enabled)) list[0].enabled = true;
  return list;
}

export function visibleFormats(raw: unknown): Format[] {
  return normalizeFormatPrefs(raw).filter(item => item.enabled).map(item => formatById(item.id));
}

export function resolveQuickFormat(lastId: string, raw: unknown): Format {
  const visible = visibleFormats(raw);
  return visible.find(format => format.id === lastId) ?? visible[0];
}

export function previewLine(rows: Rows) {
  const row = rows.find(line => line.some(value => value.trim()));
  return row?.map(value => value.trim()).filter(Boolean).join(' · ') ?? '';
}
