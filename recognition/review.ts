import { byId as $ } from '../src/dom.ts';
import { FORMATS, isFormatId } from '../src/formats.ts';
import { t } from '../src/i18n.ts';
import { copyTable, downloadTable } from '../src/io.ts';
import type { ExportTable, Rows, Span } from '../src/model.ts';
import { columnName, joinPages, maxCells, maxColumns, type Mark, type Box, type Locations } from './grid.ts';
import { label } from './labels.ts';

const cellLimit = 32767;
const button = (id: string) => $<HTMLButtonElement>(id);
const input = (id: string) => $<HTMLInputElement>(id);
const table = document.querySelector('table')!;
const formats = $<HTMLSelectElement>('format');

export function review(notify: (text: string, alert?: boolean) => void, highlight: (page: number, box?: Box) => void) {
  let rows: Rows = [], title = '', row = 0, col = 0;
  const past: Rows[] = [], future: Rows[] = [];
  const merged = new WeakMap<Rows, Span[]>();
  const merges = () => merged.get(rows) ?? [];
  const marked = new WeakMap<string[], Set<number>>();
  const sources = new WeakMap<string[], { page: number; boxes: Locations[number] }>();
  function carry(old: string[], next: string[], move = (c: number) => c) {
    const keep = new Set<number>();
    for (const i of marked.get(old) ?? []) {
      const col = move(i);
      if (col >= 0 && old[i] === next[col]) keep.add(col);
    }
    if (keep.size) marked.set(next, keep);
    const source = sources.get(old);
    if (source) {
      const boxes: Locations[number] = [];
      source.boxes.forEach((box, c) => { if (move(c) >= 0) boxes[move(c)] = box; });
      sources.set(next, { page: source.page, boxes });
    }
    return next;
  }
  const heading = input('header');
  const append = input('append');
  const nextCheck = button('check-next'), correct = button('check-correct');
  function pending() {
    return rows.reduce((count, line) => count + (marked.get(line)?.size ?? 0), 0);
  }
  function capacity(data: Rows) {
    return data[0].length <= maxColumns && data.length * data[0].length <= maxCells &&
      data.every(line => line.every(value => value.length <= cellLimit));
  }
  function controls() {
    $('waiting').hidden = !!rows.length;
    $('editing').hidden = $('append-box').hidden = !rows.length;
    if (!rows.length) append.checked = false;
    button('undo').disabled = !past.length;
    button('redo').disabled = !future.length;
    button('del-row').disabled = rows.length < 2;
    button('del-column').disabled = !rows.length || rows[0].length < 2;
    $('size').textContent = rows.length ? t('size', rows.length, rows[0].length) : '';
    button('unmerge').hidden = !merges().length;
    button('unmerge').textContent = label('separate');
    button('unmerge').title = label('mergeCount', merges().length) + ' · ' + label('mergeNote');
    button('unmerge').setAttribute('aria-label', label('separate'));
    const count = pending();
    nextCheck.hidden = correct.hidden = !count;
    nextCheck.textContent = label('nextCheck', count);
    correct.disabled = !marked.get(rows[row])?.has(col);
    table.classList.toggle('headers', heading.checked);
  }
  function selected(r: number, c: number) {
    row = r;
    col = c;
    correct.disabled = !marked.get(rows[row])?.has(col);
    for (const el of table.querySelectorAll('.active')) el.classList.remove('active');
    table.rows[r + 1].cells[0].className = 'active';
    table.rows[0].cells[c + 1].className = 'active';
    table.rows[r + 1].cells[c + 1].classList.add('active');
  }
  function draw() {
    highlight(0);
    controls();
    table.replaceChildren();
    if (!rows.length) return;
    const head = table.createTHead().insertRow();
    head.append(document.createElement('th'));
    rows[0].forEach((_, i) => {
      const th = document.createElement('th');
      th.scope = 'col';
      th.textContent = columnName(i);
      head.append(th);
    });
    const body = table.createTBody();
    for (const [r, line] of rows.entries()) {
      const tr = body.insertRow();
      const th = document.createElement('th');
      th.textContent = String(r + 1);
      th.scope = 'row';
      tr.append(th);
      for (const [c, value] of line.entries()) {
        const field = value.includes('\n') ? document.createElement('textarea') : document.createElement('input');
        if (field instanceof HTMLTextAreaElement) field.rows = Math.min(value.split('\n').length, 4);
        field.value = field.title = value;
        field.autocomplete = 'off';
        field.spellcheck = false;
        field.maxLength = cellLimit;
        field.setAttribute('aria-label', label('cell', columnName(c) + (r + 1)));
        if (marked.get(line)?.has(c)) {
          field.classList.add('uncertain');
          field.title = label('uncertain') + ' · ' + value;
          field.setAttribute('aria-description', label('uncertain'));
        }
        tr.insertCell().append(field);
      }
    }
    for (const [r, c, h, w] of merges()) {
      const anchor = body.rows[r].cells[c + 1];
      anchor.rowSpan = h;
      anchor.colSpan = w;
      for (let i = r; i < r + h; i++) {
        for (let j = c; j < c + w; j++) {
          if (i !== r || j !== c) body.rows[i].cells[j + 1].hidden = true;
        }
      }
      if (row >= r && row < r + h && col >= c && col < c + w) { row = r; col = c; }
    }
    selected(Math.min(row, rows.length - 1), Math.min(col, rows[0].length - 1));
  }
  function commit(data: Rows, redraw = true, spans: Span[] = merges()) {
    if (!capacity(data)) { notify(label('overflow'), true); return false; }
    merged.set(data, spans);
    if (rows.length) past.push(rows);
    if (past.length > 24) past.shift();
    future.length = 0;
    rows = data;
    if (redraw) draw();
    else controls();
    return true;
  }
  function reshape(data: Rows) {
    const prior = merges().length;
    if (!commit(data, true, [])) return false;
    if (prior) notify(label('unmerged'));
    return true;
  }
  function jumpToCheck() {
    const fields = [...table.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('.uncertain')];
    if (!fields.length) return;
    const current = fields.findIndex(field => field.closest('td')?.classList.contains('active'));
    const next = fields[(current + 1) % fields.length];
    next.focus({ preventScroll: true });
    next.scrollIntoView({ block: 'center', inline: 'nearest' });
    next.select();
  }
  nextCheck.onclick = jumpToCheck;
  correct.onclick = () => {
    if (!marked.get(rows[row])?.has(col)) return;
    // A confirmation changes only review metadata. Keep it undoable, and
    // preserve the original page, bounding boxes and merged cells.
    const next = rows.slice();
    next[row] = carry(rows[row], rows[row].slice());
    marked.get(next[row])!.delete(col);
    if (!commit(next)) return;
    const count = pending();
    notify(count ? label('warning', count) : label('allChecked'));
    if (count) jumpToCheck();
    else table.rows[row + 1].cells[col + 1].querySelector<HTMLElement>('input,textarea')?.focus();
  };
  button('unmerge').onclick = () => { reshape(rows.slice()); };
  function refresh() {
    const last = formats.value;
    formats.replaceChildren(...FORMATS.map(f => new Option(f.label, f.id)));
    formats.value = last || 'xlsx';
    draw();
  }
  table.addEventListener('focusin', event => {
    const field = event.target;
    if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return;
    selected(field.closest('tr')!.sectionRowIndex, field.closest('td')!.cellIndex - 1);
    const source = sources.get(rows[row]);
    highlight(source?.page ?? 0, source?.boxes[col]);
  });
  table.addEventListener('focusout', () => highlight(0));
  table.onchange = event => {
    const field = event.target;
    if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return;
    const r = field.closest('tr')!.sectionRowIndex, c = field.closest('td')!.cellIndex - 1;
    if (rows[r][c] === field.value) return;
    const next = rows.slice();
    next[r] = next[r].slice();
    next[r][c] = field.title = field.value;
    carry(rows[r], next[r]);
    field.classList.remove('uncertain');
    field.removeAttribute('aria-description');
    notify('');
    commit(next, false);
  };
  table.onkeydown = event => {
    if (event.key !== 'Enter' || event.isComposing || event.altKey) return;
    event.preventDefault();
    const step = event.shiftKey ? -1 : 1;
    let r = row + step;
    while (r >= 0 && r < rows.length && table.rows[r + 1].cells[col + 1].hidden) r += step;
    if (r >= 0 && r < rows.length) table.rows[r + 1].cells[col + 1].querySelector<HTMLElement>('input,textarea')?.focus();
    else if (event.target instanceof HTMLElement) event.target.blur();
  };
  table.onpaste = event => {
    const text = event.clipboardData?.getData('text/plain');
    if (!text || !/[\t\n]/.test(text)) return;
    event.preventDefault();
    if (text.length > 1_000_000) return notify(label('overflow'), true);
    const block = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').map(line => line.split('\t'));
    const w = block.reduce((n, line) => Math.max(n, col + line.length), rows[0].length);
    const h = Math.max(rows.length, row + block.length);
    if (h * w > maxCells || w > maxColumns) return notify(label('overflow'), true);
    reshape(Array.from({ length: h }, (_, r) => carry(rows[r] ?? [], Array.from({ length: w }, (_, c) =>
      block[r - row]?.[c - col] ?? rows[r]?.[c] ?? ''))));
  };
  button('undo').onclick = () => {
    if (!past.length) return;
    future.push(rows);
    rows = past.pop()!;
    draw();
    notify('');
  };
  button('redo').onclick = () => {
    if (!future.length) return;
    past.push(rows);
    rows = future.pop()!;
    draw();
    notify('');
  };
  button('add-row').onclick = () => {
    const next = rows.slice();
    next.splice(row + 1, 0, rows[0].map(() => ''));
    if (reshape(next)) table.rows[row + 2].cells[col + 1].querySelector('input')!.focus();
  };
  button('add-column').onclick = () => {
    const next = rows.map(line => carry(line, line.toSpliced(col + 1, 0, ''), i => i > col ? i + 1 : i));
    if (reshape(next)) table.rows[row + 1].cells[col + 2].querySelector('input')!.focus();
  };
  button('del-row').onclick = () => { reshape(rows.toSpliced(row, 1)); };
  button('del-column').onclick = () => {
    reshape(rows.map(line => carry(line, line.toSpliced(col, 1), i => i === col ? -1 : i > col ? i - 1 : i)));
  };
  button('replace').onclick = () => {
    $('change').hidden = !$('change').hidden;
    button('replace').setAttribute('aria-expanded', String(!$('change').hidden));
    if (!$('change').hidden) input('find').focus();
  };
  $('change').onsubmit = event => {
    event.preventDefault();
    const from = input('find').value, to = input('replacement').value;
    if (!from) return;
    let count = 0, length = 0;
    const next = rows.map(line => carry(line, line.map(value => {
      if (!value.includes(from) || length > 2_000_000) return value;
      const pieces = value.split(from);
      count += pieces.length - 1;
      length += value.length + (pieces.length - 1) * (to.length - from.length);
      return length <= 2_000_000 ? pieces.join(to) : value;
    })));
    if (length > 2_000_000) return notify(label('overflow'), true);
    if (!count) return notify(label('noMatch'));
    if (commit(next)) notify('');
  };
  heading.onchange = controls;
  function result(): ExportTable {
    return { rows, merges: merges(), caption: title, headerRowCount: Number(heading.checked) };
  }
  button('copy').onclick = async () => {
    try {
      const ok = isFormatId(formats.value) && await copyTable(formats.value, result(), 0);
      notify(ok ? t('copied') : t('copyFailed'), !ok);
    } catch { notify(t('copyFailed'), true); }
  };
  button('save').onclick = () => {
    try {
      if (!isFormatId(formats.value)) throw Error();
      downloadTable(formats.value, result(), 0);
      notify(label('done'));
    } catch { notify(t('downloadFailed'), true); }
  };
  return {
    refresh,
    hasResult: () => !!rows.length,
    clear(caption: string) {
      title = caption;
      rows = [];
      row = col = past.length = future.length = 0;
      input('find').value = input('replacement').value = '';
      heading.checked = $('change').hidden = true;
      button('replace').setAttribute('aria-expanded', 'false');
      draw();
    },
    accept(data: Rows, warnings: Mark[], locations: Locations, page: number, spans: Span[] = []) {
      locations.forEach((boxes, r) => sources.set(data[r], { boxes, page }));
      for (const [r, c] of warnings) {
        if (!marked.has(data[r])) marked.set(data[r], new Set());
        marked.get(data[r])!.add(c);
      }
      const incoming = { rows: data, merges: spans };
      const next = append.checked ? joinPages({ rows, merges: merges() }, incoming, heading.checked) : incoming;
      if (!next) { notify(label('mismatch'), true); return false; }
      row = append.checked ? Math.min(rows.length, next.rows.length - 1) : 0;
      col = 0;
      if (!commit(next.rows, true, next.merges)) return false;
      $('grid').scrollTop = append.checked ? $('grid').scrollHeight : 0;
      $('grid').scrollLeft = 0;
      return true;
    }
  };
}
