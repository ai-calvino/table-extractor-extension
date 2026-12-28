import { t } from './i18n.ts';
import type { Coordinate, DetectedTable, FramedTable, Rows, ScannedTable, TableModel } from './model.ts';

interface Cell {
  text: string;
  nested?: boolean;
  rowSpan: number;
  colSpan: number;
  colIndex?: number;
  header: boolean;
}

function isTable(element: Element): element is HTMLTableElement {
  return element.tagName === 'TABLE';
}

function isElement(node: Node): node is Element {
  return node.nodeType === 1;
}

const MAX_ROWS = 5000;
const MAX_COLS = 200;
const MAX_CELL = 20000;
const MAX_COLSPAN = 100;

function parentEl(node: Element) {
  if (!node) return null;
  if (node.parentElement) return node.parentElement;
  const parent = node.parentNode;
  if (parent && 'host' in parent) return (parent as ShadowRoot).host;
  return null;
}

function isHidden(el: Element) {
  let node: Element | null = el;
  while (node && node.nodeType === 1) {
    if (node.hasAttribute('hidden')) return true;
    if ((node.getAttribute('aria-hidden') || '') === 'true') return true;
    const view = node.ownerDocument && node.ownerDocument.defaultView;
    if (view && view.getComputedStyle) {
      const style = view.getComputedStyle(node);
      if (style && (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse')) {
        return true;
      }
    }
    node = parentEl(node);
  }
  return false;
}

function inFrame(doc: Document) {
  try {
    return !!(doc.defaultView && doc.defaultView.top !== doc.defaultView);
  } catch (err) {
    return true;
  }
}

function cleanText(value: string | null) {
  let text = String(value || '').replace(/\u00a0/g, ' ');
  text = text.replace(/[ \t]+\n/g, '\n').replace(/\n[ \t]+/g, '\n');
  text = text.replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (text.length > MAX_CELL) text = text.slice(0, MAX_CELL);
  return text;
}

function hasNestedTable(node: Element) {
  return !!(node.querySelector && node.querySelector('table, [role="table"], [role="grid"]'));
}

function cellText(cell: Element, meta?: { nested?: boolean }) {
  const parts: string[] = [];
  function walk(node: Node) {
    if (!node) return;
    if (node.nodeType === 3) {
      parts.push(node.nodeValue || '');
      return;
    }
    if (!isElement(node)) return;
    const tag = node.tagName;
    if (tag === 'TABLE') return;
    const role = (node.getAttribute('role') || '').toLowerCase();
    if (role === 'table' || role === 'grid') return;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT') return;
    if (tag === 'BR') {
      parts.push('\n');
      return;
    }
    if (tag === 'IMG' || tag === 'svg') {
      parts.push(node.getAttribute('alt') || node.getAttribute('aria-label') || '');
      return;
    }
    if (tag === 'INPUT' || tag === 'TEXTAREA') {
      const field = node as HTMLInputElement | HTMLTextAreaElement;
      if (['password', 'hidden', 'file'].includes(field.type)) return;
      parts.push(field.value);
      return;
    }
    if (tag === 'SELECT') {
      const select = node as HTMLSelectElement;
      const opt = select.options[select.selectedIndex];
      parts.push(opt ? opt.text || '' : '');
      return;
    }
    const children = node.childNodes;
    for (let i = 0; i < children.length; i++) walk(children[i]);
    if (tag === 'P' || tag === 'DIV' || tag === 'LI' || tag === 'H1' || tag === 'H2' || tag === 'H3' || tag === 'TR') {
      parts.push('\n');
    }
  }
  walk(cell);
  let text = cleanText(parts.join(''));
  if (!text && hasNestedTable(cell)) {
    if (meta) meta.nested = true;
    return t('nested');
  }
  return text;
}

function textOf(node: Node | null) {
  if (!node) return '';
  return cleanText(node.textContent || '');
}

function captionOf(el: Element) {
  if (isTable(el) && el.caption) {
    const cap = textOf(el.caption);
    if (cap) return cap;
  }
  const label = el.getAttribute('aria-label');
  if (label && label.trim()) return label.trim();
  const labelledby = el.getAttribute('aria-labelledby');
  if (labelledby && el.ownerDocument) {
    const parts: string[] = [];
    labelledby.split(/\s+/).forEach(function (id) {
      const node = el.ownerDocument.getElementById(id);
      if (node) parts.push(textOf(node));
    });
    const joined = parts.join(' ').trim();
    if (joined) return joined;
  }
  const summary = el.getAttribute('summary');
  if (summary && summary.trim()) return summary.trim();
  return '';
}

function spanCount(value: string | number | null) {
  const n = Number(value);
  if (!isFinite(n) || n < 1) return 1;
  return Math.floor(n);
}

// Visit open shadow trees, never the extension's own overlay. Numeric node
// checks also work in iframes whose elements have different constructors.
function visit(root: ParentNode, callback: (el: HTMLElement) => void, budget = Infinity) {
  let count = 0;
  function walk(parent: ParentNode) {
    for (const node of parent.children) {
      if (++count > budget) return;
      if (node.id === '__tp-root') continue;
      if (node.namespaceURI === 'http://www.w3.org/1999/xhtml') callback(node as HTMLElement);
      if (node.shadowRoot) walk(node.shadowRoot);
      walk(node);
    }
  }
  walk(root);
}

function findElements(doc: Document) {
  const found: HTMLElement[] = [];
  visit(doc, node => {
    const roles = (node.getAttribute('role') || '').toLowerCase().split(/\s+/);
    if (roles.includes('presentation') || roles.includes('none')) return;
    if (isTable(node) || roles.includes('table') || roles.includes('grid')) found.push(node);
  });
  return found;
}

function nativeRows(table: HTMLTableElement): Cell[][] {
  return Array.from(table.rows).filter(tr => tr.closest('table') === table).map(tr => {
    const inHead = !!tr.closest('thead');
    return Array.from(tr.cells, cell => {
      const meta: { nested?: boolean } = {};
      return {
        text: cellText(cell, meta),
        nested: meta.nested,
        rowSpan: cell.rowSpan || 1,
        colSpan: cell.colSpan || 1,
        header: inHead || cell.tagName === 'TH'
      };
    });
  });
}

function ariaRows(table: Element): Cell[][] {
  const rows = Array.from(table.querySelectorAll('[role="row"]'))
    .filter(row => row.closest('[role="table"], [role="grid"]') === table);
  return rows.map(row => {
    const cells = row.querySelectorAll('[role="cell"], [role="gridcell"], [role="columnheader"], [role="rowheader"]');
    return Array.from(cells).filter(cell => cell.closest('[role="row"]') === row).map(cell => {
      const role = cell.getAttribute('role');
      const meta: { nested?: boolean } = {};
      return {
        text: cellText(cell, meta),
        nested: meta.nested,
        rowSpan: spanCount(cell.getAttribute('aria-rowspan')),
        colSpan: spanCount(cell.getAttribute('aria-colspan')),
        colIndex: cell.hasAttribute('aria-colindex') ? spanCount(cell.getAttribute('aria-colindex')) : 0,
        header: role === 'columnheader' || role === 'rowheader'
      };
    });
  });
}

function matrixFromRows(rowModels: Cell[][]) {
  let total = rowModels.length;
  const grid: Rows = [];
  const occupied: boolean[][] = [];
  const nestedCells: Coordinate[] = [];
  let truncated = false;
  rowModels.forEach(function (cells, r) {
    if (r >= MAX_ROWS) {
      truncated = true;
      return;
    }
    grid[r] = grid[r] || [];
    let c = 0;
    cells.forEach(function (cell) {
      if (c >= MAX_COLS) {
        truncated = true;
        return;
      }
      while (occupied[r] && occupied[r][c]) c += 1;
      if (cell.colIndex && cell.colIndex > 0) {
        c = Math.max(c, cell.colIndex - 1);
        while (occupied[r] && occupied[r][c]) c += 1;
      }
      const rs = Math.min(spanCount(cell.rowSpan), Math.max(1, total - r), MAX_ROWS - r);
      const cs = Math.min(spanCount(cell.colSpan), MAX_COLSPAN, MAX_COLS - c);
      if (cs < spanCount(cell.colSpan)) truncated = true;
      if (cs < 1) return;
      if (cell.nested) nestedCells.push([r, c]);
      for (let dr = 0; dr < rs; dr++) {
        for (let dc = 0; dc < cs; dc++) {
          const rr = r + dr;
          const cc = c + dc;
          if (rr >= MAX_ROWS || cc >= MAX_COLS) {
            truncated = true;
            continue;
          }
          if (!grid[rr]) grid[rr] = [];
          if (!occupied[rr]) occupied[rr] = [];
          occupied[rr][cc] = true;
          if (grid[rr][cc] == null) grid[rr][cc] = '';
          if (dr === 0 && dc === 0) grid[rr][cc] = cell.text;
        }
      }
      c += cs;
    });
  });
  if (grid.length > MAX_ROWS) {
    grid.length = MAX_ROWS;
    truncated = true;
  }
  let width = 0;
  grid.forEach(function (row) {
    width = Math.max(width, row.length);
  });
  if (width > MAX_COLS) {
    width = MAX_COLS;
    truncated = true;
  }
  for (let r = 0; r < grid.length; r++) {
    if (!grid[r]) grid[r] = [];
    for (let col = 0; col < width; col++) {
      if (grid[r][col] == null) grid[r][col] = '';
    }
    if (grid[r].length > width) grid[r].length = width;
  }
  return { rows: grid, truncated: truncated, nestedCells: nestedCells };
}

function countHeaderRows(rowModels: Cell[][]) {
  let count = 0;
  for (let i = 0; i < rowModels.length; i++) {
    const cells = rowModels[i];
    if (!cells.length || !cells.every(function (cell) { return cell.header; })) break;
    count += 1;
  }
  return count;
}

// A one-row HTML table can be a record, a page layout or a whole forum
// reply. Keep explicit data semantics. Only discard clear UI structures.
function classifyTable(el: HTMLElement, cells: Cell[][], width: number): 'data' | 'layout' | 'skip' {
  const role = el.getAttribute('role')?.toLowerCase();
  if (!isTable(el) || role === 'grid' || role === 'table') return 'data';
  if (cells[0].some(cell => cell.header)) return 'data';
  if (cells.length > 1) return width > 1 ? 'data' : 'layout';
  if (textOf(el.caption)) return 'data';

  const row = el.rows[0];
  const columns = Array.from(row.cells);
  if (isLabelRow(row)) return 'skip';
  // An avatar can have nonempty alt text, even when it is the only thing
  // in its cell. Ignore spacer cells without losing real image data tables.
  const avatar = columns.some(cell =>
    !textOf(cell) && cell.querySelector('img, svg, picture') && !hasNestedTable(cell)
  );
  if (avatar) {
    const textCells = columns.filter(cell => textOf(cell) || hasNestedTable(cell));
    if (textCells.length <= 1 && (columns.length > 2 || row.querySelector('a, time, article, .avatar'))) {
      return 'skip';
    }
  }
  return 'layout';
}

function isLabelRow(row: Element) {
  return row.tagName === 'LABEL' || !!row.querySelector('label') &&
    !!row.querySelector('input, select, textarea, button');
}

function buildModel(el: HTMLElement): TableModel | null {
  const rowModels = isTable(el) ? nativeRows(el) : ariaRows(el);
  if (!rowModels.length) return null;
  const matrix = matrixFromRows(rowModels);
  const rows = matrix.rows;
  if (!rows.length || !rows[0] || !rows[0].length) return null;
  const blank = rows.every(function (row) {
    return row.every(function (value) { return !String(value).trim(); });
  });
  if (blank) return null;
  const classification = classifyTable(el, rowModels, rows[0].length);
  if (classification === 'skip') return null;
  const headerRowCount = countHeaderRows(rowModels);
  return {
    kind: el.tagName === 'TABLE' ? 'html' : 'aria',
    caption: captionOf(el),
    rows: rows,
    rowCount: rows.length,
    colCount: rows[0].length,
    headerRowCount: headerRowCount,
    layout: classification === 'layout',
    hidden: isHidden(el),
    inFrame: inFrame(el.ownerDocument),
    nestedCells: matrix.nestedCells,
    truncated: matrix.truncated
  };
}

function elementChildren(el: Element) {
  if (!el || !el.children) return [];
  return Array.from(el.children).filter(function (child) {
    return child.nodeType === 1 && !(child.id && String(child.id).indexOf('__tp') === 0);
  });
}

function insideRealTable(el: Element) {
  let node: Element | null = el;
  while (node && node.nodeType === 1) {
    if (node.tagName === 'TABLE') return true;
    const role = (node.getAttribute('role') || '').toLowerCase();
    if (role === 'table' || role === 'grid') return true;
    node = parentEl(node);
  }
  return false;
}

function mostCommonCount(nums: number[]) {
  const counts: Record<number, number> = {};
  let best = 0;
  let bestN = 0;
  nums.forEach(function (n) {
    counts[n] = (counts[n] || 0) + 1;
    if (counts[n] > bestN) {
      bestN = counts[n];
      best = n;
    }
  });
  return { value: Number(best), count: bestN };
}

function isLinkFarm(rows: Element[], width: number) {
  let linkish = 0;
  let total = 0;
  rows.forEach(function (row) {
    elementChildren(row).slice(0, width).forEach(function (cell) {
      total += 1;
      const kids = elementChildren(cell);
      const link = cell.tagName === 'A' ? cell : (kids.length === 1 && kids[0].tagName === 'A' ? kids[0] : null);
      if (link && cleanText(cell.textContent) === cleanText(link.textContent)) linkish += 1;
    });
  });
  return total > 0 && linkish / total >= 0.75;
}

function gridFromContainer(el: HTMLElement): DetectedTable | null {
  if (!el || el.nodeType !== 1 || insideRealTable(el)) return null;
  const role = (el.getAttribute('role') || '').toLowerCase();
  if (role === 'menu' || role === 'menubar' || role === 'tablist' || role === 'navigation' || role === 'toolbar' || role === 'presentation' || role === 'none') return null;
  const tagName = el.tagName;
  if (tagName === 'NAV' || tagName === 'TABLE' || tagName === 'SCRIPT' || tagName === 'STYLE' || tagName === 'SVG' || tagName === 'SELECT' || tagName === 'FORM') return null;
  const rows = elementChildren(el);
  if (rows.length < 3 || rows.length > 40) return null;
  const rowTag = rows[0].tagName;
  if (rowTag === 'TABLE' || rowTag === 'SCRIPT' || rowTag === 'STYLE' || rowTag === 'BR' || rowTag === 'OPTION' || rowTag === 'INPUT') return null;
  if (!rows.every(function (row) { return row.tagName === rowTag; })) return null;
  const counts = rows.map(function (row) { return elementChildren(row).length; });
  const mode = mostCommonCount(counts);
  if (mode.value < 2 || mode.value > 16) return null;
  if (mode.count < Math.ceil(rows.length * 0.75)) return null;
  // A list of labels, or a feed of layout tables, is not another grid.
  // Extension settings panels often contain two label/switch pairs and
  // a final action. Checkbox.value defaults to "on" even when unchecked.
  if (mode.value === 2) {
    const toggles = rows.filter(row => row.querySelector('input[type="checkbox"], input[type="radio"], [role="switch"], [role="checkbox"], [role="menuitemcheckbox"]'));
    if (toggles.length > rows.length / 2) return null;
  }
  for (let node: Element | null = el; node; node = parentEl(node)) {
    if (node.matches('nav, [role="menu"], [role="menubar"], [role="toolbar"], [role="navigation"], [role="tablist"]')) return null;
  }
  if (isLinkFarm(rows, mode.value) || rows.every(isLabelRow) || rows.every(hasNestedTable)) return null;
  const matrix: Rows = [];
  let longCells = 0;
  let nonempty = 0;
  rows.forEach(function (row, index) {
    if (Math.abs(counts[index] - mode.value) > 1) return;
    const cells = elementChildren(row).slice(0, mode.value);
    const line: string[] = [];
    for (let c = 0; c < mode.value; c++) {
      let text = cells[c] ? cellText(cells[c]) : '';
      if (text.length > 160) longCells += 1;
      if (String(text).trim()) nonempty += 1;
      line.push(text);
    }
    matrix.push(line);
  });
  if (matrix.length < 3) return null;
  // Some settings widgets render toggle states as plain text above a site action.
  if (mode.value === 2 && matrix.slice(0, -1).every(row => /^(on|off)$/i.test(row[1])) &&
      (/^[\w-]+(?:\.[\w-]+)+$/.test(matrix.at(-1)![0]) || rows.at(-1)!.querySelector('button, a, [role="button"]'))) return null;
  if (nonempty < matrix.length * mode.value * 0.45) return null;
  if (longCells > matrix.length) return null;
  let caption = captionOf(el);
  if (!caption && el.previousElementSibling && /^H[1-6]$/.test(el.previousElementSibling.tagName)) {
    caption = textOf(el.previousElementSibling);
  }
  return {
    element: el,
    kind: 'div',
    caption: caption,
    rows: matrix,
    rowCount: matrix.length,
    colCount: mode.value,
    headerRowCount: 1,
    layout: false,
    hidden: isHidden(el),
    inFrame: inFrame(el.ownerDocument),
    truncated: false
  };
}

function findDivGrids(doc: Document): DetectedTable[] {
  const found: DetectedTable[] = [];
  visit(doc, el => {
    const grid = gridFromContainer(el);
    if (grid) found.push(grid);
  }, 12000);
  return found.filter(item => !found.some(other => other !== item && item.element.contains(other.element)));
}

export function collect(doc: Document): DetectedTable[] {
  const tables: DetectedTable[] = [];
  for (const element of findElements(doc)) {
    const model = buildModel(element);
    if (model) tables.push({ element, ...model });
  }
  return tables.concat(findDivGrids(doc));
}

function rankOf(item: TableModel) {
  return item.layout ? 2 : item.kind === 'div' ? 1 : 0;
}

export function orderTables<T extends TableModel & { order?: number }>(items: T[]) {
  return items.map((item, index) => ({ ...item, order: item.order ?? index }))
    .sort((a, b) => rankOf(a) - rankOf(b) || a.order - b.order);
}

export function presentFrames(frames: { frameId: number; tables: ScannedTable[] }[]): FramedTable[] {
  return orderTables(frames.flatMap(({ frameId, tables }) => tables.map(table => ({ ...table, frameId }))));
}
