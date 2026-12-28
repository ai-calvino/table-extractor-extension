import * as TE from '../src/formats.ts';
import * as TableI18n from '../src/i18n.ts';
import { t, type Language, type MessageKey } from '../src/i18n.ts';
import { byId as $, find } from '../src/dom.ts';
import { tableIcon, type Icon } from '../src/ui.ts';
import { copyTable, downloadBlob, downloadTable, workbookBlob } from '../src/io.ts';
import { presentFrames } from '../src/extract.ts';
import { disabledHosts, lastFormat } from '../src/preferences.ts';
import type { ExtensionMessage, FramedTable } from '../src/model.ts';

interface PopupTable extends FramedTable {
  index: number;
  columns: number[];
  selected: boolean;
  format: TE.FormatId;
}

interface PopupState {
  tab?: chrome.tabs.Tab;
  tables: PopupTable[];
  results: PopupTable[];
  scanning: boolean;
  error: MessageKey | '';
  formatPrefs: TE.FormatPreference[];
  lastFormat: TE.FormatId;
}

const list = $('list');
const selectAll = $<HTMLInputElement>('select-all');
const detail = $<HTMLDialogElement>('detail');
const search = $<HTMLInputElement>('search');
const filter = $<HTMLSelectElement>('filter');
const meta = $('page-meta');
const downloadAll = $<HTMLButtonElement>('download-all');
const hoverGlobal = $<HTMLInputElement>('hover-global');
const hoverSite = $<HTMLInputElement>('hover-site');
const imageScan = $<HTMLInputElement>('image-scan');
const imageStatus = $('image-status');
let imageJob: AbortController | undefined;
const dirty = $('dirty');
const toastEl = $('toast');
const state: PopupState = {
  tables: [], results: [], scanning: false, error: '',
  formatPrefs: TE.defaultFormatPrefs(), lastFormat: 'tsv'
};
let toastTimer: number;
let searchTimer: number;
let highlightTimer: number;
let clearTimer: number;

function toast(message: string) {
  toastEl.textContent = message;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { toastEl.hidden = true; }, 2000);
}

function hostOf(url = '') {
  try { return new URL(url).hostname; } catch { return ''; }
}

function pageProblem(url?: string) {
  if (!url) return 'noTab';
  if (/^(chrome|edge|about|devtools|view-source|chrome-extension|chrome-untrusted):/i.test(url)) return 'internal';
  if (/^https?:\/\/(chromewebstore\.google\.com|microsoftedge\.microsoft\.com\/addons)/i.test(url)) return 'store';
  return /^(https?|file):/i.test(url) ? '' : 'unsupported';
}

function explain(err: unknown) {
  if (state.tab?.url?.startsWith('file:')) return 'localFile';
  if (/cannot access|restricted|gallery/i.test(err instanceof Error ? err.message : String(err))) return 'blocked';
  return 'retry';
}

function titleOf(table: PopupTable) {
  return table.caption || t('table', table.index + 1);
}

function empty(message: MessageKey, hint?: MessageKey) {
  const box = document.createElement('div');
  box.className = 'empty';
  box.innerHTML = tableIcon('mark');
  const heading = document.createElement('strong');
  heading.textContent = t(message);
  box.append(heading);
  if (hint) {
    const text = document.createElement('p');
    text.textContent = t(hint);
    box.append(text);
  }
  if (message === 'noMatches' || message === 'noData') {
    const clear = document.createElement('button');
    clear.textContent = message === 'noData' ? t('showLayout', state.tables.length) : t('clear');
    clear.onclick = () => {
      search.value = '';
      filter.value = message === 'noData' ? 'layout' : 'all';
      render();
      search.focus();
    };
    box.append(clear);
  }
  list.replaceChildren(box);
}

function matches(table: PopupTable, query: string) {
  if (!query || titleOf(table).toLowerCase().includes(query)) return true;
  return table.rows.some(row => row.some(cell => cell.toLowerCase().includes(query)));
}

function updateSelection() {
  const total = state.results.length;
  const selected = state.results.filter(table => table.selected).length;
  $('count').textContent = t('selected', selected, total);
  selectAll.checked = selected > 0 && selected === total;
  selectAll.indeterminate = selected > 0 && selected < total;
  selectAll.disabled = !total;
  downloadAll.disabled = !selected;
}

function projected(table: PopupTable) {
  const cols = table.columns;
  if (cols.length === table.colCount) return table;
  return { ...table, colCount: cols.length, rows: table.rows.map(row => cols.map(i => row[i])) };
}

function labelButton(button: HTMLButtonElement, name: MessageKey, icon: Icon, showText = false) {
  button.innerHTML = tableIcon(icon);
  button.title = t(name);
  button.setAttribute('aria-label', button.title);
  if (showText) button.append(t(name));
}

function renderPreview(card: HTMLElement, table: PopupTable) {
  const grid = find<HTMLTableElement>(card, 'table');
  grid.replaceChildren();
  const cols = table.columns;
  find(card, '.meta').textContent = t('size', table.rowCount, table.colCount);
  const info = find(card, '.details');
  info.replaceChildren();
  if (table.kind === 'ocr') info.append(t('reviewImage'));
  if (cols.length !== table.colCount) info.append(t('columns', cols.length, table.colCount));
  for (const flag of ['inFrame', 'hidden', 'layout', 'truncated'] as const) {
    if (!table[flag]) continue;
    const tag = document.createElement('span');
    tag.textContent = t(flag === 'inFrame' ? 'frame' : flag);
    info.append(tag);
  }
  for (const [index, row] of table.rows.slice(0, 3).entries()) {
    const tr = grid.insertRow();
    for (const col of cols.slice(0, 4)) {
      const td = document.createElement(index === 0 && table.headerRowCount ? 'th' : 'td');
      td.textContent = row[col].slice(0, 120);
      td.title = row[col].slice(0, 500);
      tr.append(td);
    }
    if (cols.length > 4) {
      const more = tr.insertCell();
      more.style.width = '40px';
      more.textContent = index ? '…' : '+' + (cols.length - 4);
    }
  }
}

function renderCard(table: PopupTable, formats: TE.Format[]) {
  const template = $<HTMLTemplateElement>('card');
  const card = find(template.content, '.card').cloneNode(true) as HTMLElement;
  card.dataset.key = table.frameId + ':' + table.localId;
  const title = titleOf(table);
  find(card, 'h2').textContent = title;
  find(card, 'h2').title = title;
  find(card, '.kind').textContent = table.kind === 'div' ? t('grid') : table.kind.toUpperCase();
  const pick = find<HTMLInputElement>(card, '.pick');
  pick.checked = table.selected;
  pick.setAttribute('aria-label', t('select', title));
  pick.onchange = () => {
    table.selected = pick.checked;
    updateSelection();
  };
  const locate = find<HTMLButtonElement>(card, '.locate');
  labelButton(locate, 'locate', 'locate');
  locate.hidden = table.kind === 'ocr';
  locate.disabled = table.hidden;
  locate.onclick = () => highlight(table, true);
  card.onmouseenter = () => {
    if (table.hidden || table.kind === 'ocr') return scheduleClear();
    clearTimeout(clearTimer);
    clearTimeout(highlightTimer);
    highlightTimer = window.setTimeout(() => highlight(table, false), 130);
  };
  card.onmouseleave = scheduleClear;
  labelButton(find<HTMLButtonElement>(card, '.expand'), 'preview', 'expand');
  find<HTMLButtonElement>(card, '.expand').onclick = find(card, '.preview').onclick = () => openDetail(table, card);
  find(card, '.preview').title = t('preview');
  renderPreview(card, table);

  const select = find<HTMLSelectElement>(card, '.format');
  select.setAttribute('aria-label', t('format') + ' · ' + title);
  for (const format of formats) select.add(new Option(format.label, format.id));
  if (!formats.some(f => f.id === table.format)) table.format = formats[0].id;
  select.value = table.format;
  const copy = find<HTMLButtonElement>(card, '.copy');
  const save = find<HTMLButtonElement>(card, '.save');
  labelButton(copy, 'copy', 'copy', true);
  labelButton(save, 'download', 'download', true);
  function updateFormat() {
    if (!TE.isFormatId(select.value)) return;
    table.format = select.value;
    const name = TE.formatById(table.format).label;
    copy.dataset.copy = save.dataset.save = table.format;
    copy.setAttribute('aria-label', t('copy') + ' ' + name);
    save.setAttribute('aria-label', t('download') + ' ' + name);
  }
  select.onchange = updateFormat;
  updateFormat();
  copy.onclick = () => onAction('copy', projected(table));
  save.onclick = () => onAction('save', projected(table));
  return card;
}

function render(added?: PopupTable) {
  if (!added) scheduleClear();
  const query = search.value.trim().toLowerCase();
  const candidates = filter.value === 'all' ? state.tables
    : state.tables.filter(table => table.layout === (filter.value === 'layout'));
  state.results = candidates.filter(table => matches(table, query));
  updateSelection();
  search.placeholder = t('search');
  filter.setAttribute('aria-label', t('all') + ' / ' + t('data') + ' / ' + t('layout'));
  search.disabled = filter.disabled = !state.tables.length;
  if (state.scanning) {
    meta.textContent = t('scanning');
    return empty('scanning');
  }
  const host = hostOf(state.tab?.url);
  const total = candidates.length;
  if (state.error) {
    meta.textContent = host || t('unavailable');
    return empty(pageProblem(state.tab?.url) ? 'unavailable' : 'scanFailed', state.error);
  }
  meta.textContent = (host || t('page')) + ' · ' + t(total === 1 ? 'oneTable' : 'tables', total);
  meta.title = meta.textContent;
  if (!state.tables.length) return imageJob ? empty('readingImages') : empty('empty', 'emptyHint');
  if (!total && filter.value === 'data' && !query) return empty('noData');
  if (!state.results.length) return empty('noMatches');
  const formats = TE.visibleFormats(state.formatPrefs);
  // Keep focused controls and an open column editor attached as OCR arrives.
  if (added && list.querySelector('.card')) {
    if (state.results.includes(added)) list.append(renderCard(added, formats));
    return;
  }
  const cards = document.createDocumentFragment();
  for (const table of state.results) cards.append(renderCard(table, formats));
  list.replaceChildren(cards);
}

// Keep the draft separate so Escape and Cancel always leave exports unchanged.
const PAGE_SIZE = 25;
function openDetail(table: PopupTable, card: HTMLElement) {
  const draft = new Set(table.columns);
  const firstHeader = $<HTMLInputElement>('first-header');
  firstHeader.checked = table.headerRowCount > 0;
  let page = 0;
  const grid = $<HTMLTableElement>('full');
  const viewport = find(detail, '.grid');
  const all = $<HTMLInputElement>('all-columns');
  $('detail-name').textContent = titleOf(table);

  function sync() {
    all.checked = draft.size === table.colCount;
    all.indeterminate = draft.size > 0 && !all.checked;
    $<HTMLButtonElement>('apply').disabled = !draft.size;
    $('column-count').textContent = t('columns', draft.size, table.colCount);
  }

  function draw() {
    const header = firstHeader.checked ? table.rows[0] : null;
    const start = header ? 1 : 0;
    const pages = Math.max(1, Math.ceil((table.rowCount - start) / PAGE_SIZE));
    grid.replaceChildren();
    const head = grid.createTHead().insertRow();
    for (let col = 0; col < table.colCount; col++) {
      const th = document.createElement('th');
      const label = document.createElement('label');
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = draft.has(col);
      box.onchange = () => {
        if (box.checked) draft.add(col);
        else draft.delete(col);
        for (const row of grid.tBodies[0].rows) row.cells[col].classList.toggle('excluded', !box.checked);
        sync();
      };
      label.append(box, header?.[col] || t('column', col + 1));
      th.append(label);
      head.append(th);
    }
    const body = grid.createTBody();
    const from = start + page * PAGE_SIZE;
    for (const row of table.rows.slice(from, from + PAGE_SIZE)) {
      const tr = body.insertRow();
      row.forEach((value, col) => {
        const td = tr.insertCell();
        td.textContent = value;
        td.classList.toggle('excluded', !draft.has(col));
      });
    }
    viewport.scrollTop = 0;
    $('page-number').textContent = (page + 1) + ' / ' + pages;
    $<HTMLButtonElement>('prev').disabled = page === 0;
    $<HTMLButtonElement>('next').disabled = page + 1 >= pages;
    sync();
  }

  all.onchange = () => {
    draft.clear();
    if (all.checked) for (let i = 0; i < table.colCount; i++) draft.add(i);
    draw();
  };
  firstHeader.onchange = () => { page = 0; draw(); };
  $<HTMLButtonElement>('prev').onclick = () => { page--; draw(); };
  $<HTMLButtonElement>('next').onclick = () => { page++; draw(); };
  $('cancel').onclick = () => detail.close();
  $<HTMLButtonElement>('apply').onclick = () => {
    if (!draft.size) return;
    table.headerRowCount = firstHeader.checked ? Math.max(1, table.headerRowCount) : 0;
    table.columns = [...draft].sort((a, b) => a - b);
    renderPreview(card, table);
    detail.close();
  };
  draw();
  detail.showModal();
  viewport.scrollLeft = 0;
}

async function scanFrames(tabId: number) {
  function read(target: chrome.scripting.InjectionTarget) {
    return chrome.scripting.executeScript({
      target,
      // Chrome serializes this function, so all its dependencies must be in the tab.
      func: (language: Language) => globalThis.__tablePicker?.scan(language) ?? null,
      args: [TableI18n.language()]
    });
  }
  let frames;
  try {
    frames = await read({ tabId, allFrames: true });
  } catch {
    frames = await read({ tabId });
  }
  // Tabs open before installation may not have the content script yet.
  // Do not reload SheetJS or rescan frames that already returned tables.
  const frameIds = frames.filter(frame => frame.result === null).map(frame => frame.frameId);
  if (frameIds.length) {
    const target = { tabId, frameIds };
    const files = chrome.runtime.getManifest().content_scripts?.[0]?.js;
    if (!files?.length) throw new Error('Content scripts are missing from the manifest');
    try {
      await chrome.scripting.executeScript({ target, files });
      const loaded = await read(target);
      return frames.map(frame => loaded.find(item => item.frameId === frame.frameId) || frame);
    } catch (error) {
      if (frameIds.includes(0)) throw error;
      // A child frame can navigate or disappear while other results remain useful.
    }
  }
  return frames;
}

function stopImages() {
  imageJob?.abort();
  imageJob = undefined;
  imageStatus.textContent = '';
}

async function scanImages() {
  const tabId = state.tab?.id;
  if (!imageScan.checked || !globalThis.__scanPageImages || state.error || state.scanning || tabId == null) return;
  stopImages();
  const job = imageJob = new AbortController();
  if (!state.tables.length) empty('readingImages');
  else imageStatus.textContent = t('readingImages');
  try {
    const skipped = await globalThis.__scanPageImages(tabId, job.signal, rows => {
      if (job.signal.aborted) return;
      const index = state.tables.length;
      const table: PopupTable = {
        kind: 'ocr', caption: '', rows, rowCount: rows.length, colCount: rows[0].length,
        headerRowCount: 1, layout: false, hidden: false, inFrame: false, truncated: false,
        index, order: index, frameId: 0, localId: -1 - index, selected: false,
        columns: rows[0].map((_, i) => i), format: TE.resolveQuickFormat(state.lastFormat, state.formatPrefs).id
      };
      imageStatus.textContent = t('readingImages');
      state.tables.push(table);
      render(table);
    });
    if (!job.signal.aborted) imageStatus.textContent = skipped ? t('skippedImages') : '';
  } catch {
    if (!job.signal.aborted) imageStatus.textContent = t('skippedImages');
  } finally {
    if (imageJob === job) {
      imageJob = undefined;
      if (!state.tables.length) render();
    }
  }
}

imageScan.onchange = async () => {
  imageScan.disabled = true;
  try {
    await chrome.storage.local.set({ scanPageImages: imageScan.checked });
    if (imageScan.checked) void scanImages();
    else {
      stopImages();
      state.tables = state.tables.filter(table => table.kind !== 'ocr');
      render();
    }
  } catch {
    imageScan.checked = !imageScan.checked;
    toast(t('saveFailed'));
  } finally {
    imageScan.disabled = false;
  }
};
window.addEventListener('pagehide', stopImages);

async function scan() {
  if (state.scanning) return;
  stopImages();
  state.scanning = true;
  state.error = '';
  state.tables = [];
  hoverSite.disabled = true;
  dirty.hidden = true;
  $<HTMLButtonElement>('rescan').disabled = true;
  clearTimeout(searchTimer);
  render();
  try {
    [state.tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const tab = state.tab;
    state.error = pageProblem(tab?.url);
    if (state.error) return;
    if (tab?.id == null) {
      state.error = 'noTab';
      return;
    }
    const { hoverDisabledHosts } = await chrome.storage.local.get({ hoverDisabledHosts: {} });
    const host = hostOf(tab.url);
    hoverSite.checked = !!disabledHosts(hoverDisabledHosts)[host];
    hoverSite.disabled = !host || !hoverGlobal.checked;
    const frames = await scanFrames(tab.id);
    const tables = presentFrames(frames.map(frame => ({ frameId: frame.frameId, tables: frame.result ?? [] })));
    const format = TE.resolveQuickFormat(state.lastFormat, state.formatPrefs).id;
    state.tables = tables.map((table, index) => ({
      ...table, index, selected: !table.layout, format, columns: Array.from({ length: table.colCount }, (_, i) => i)
    }));
    const count = tables.filter(table => !table.layout).length;
    chrome.action.setBadgeText({ tabId: tab.id, text: count > 99 ? '99+' : count ? String(count) : '' }).catch(() => {});
    chrome.action.setBadgeBackgroundColor({ tabId: tab.id, color: '#191919' }).catch(() => {});
  } catch (error) {
    state.error = explain(error);
  } finally {
    state.scanning = false;
    $<HTMLButtonElement>('rescan').disabled = false;
    render();
    list.scrollTop = 0;
    void scanImages();
  }
}

let markedFrame: number | null = null;

function clearFrame() {
  if (markedFrame == null || state.tab?.id == null) return;
  chrome.scripting.executeScript({
    target: { tabId: state.tab.id, frameIds: [markedFrame] },
    func: () => globalThis.__tablePicker?.clearHighlight()
  }).catch(() => {});
  markedFrame = null;
}

function highlight(table: PopupTable, scroll: boolean) {
  clearTimeout(highlightTimer);
  clearTimeout(clearTimer);
  if (state.tab?.id == null) return;
  if (markedFrame !== table.frameId) clearFrame();
  markedFrame = table.frameId;
  chrome.scripting.executeScript({
    target: { tabId: state.tab.id, frameIds: [table.frameId] },
    func: (id: number, move: boolean) => globalThis.__tablePicker?.highlight(id, move),
    args: [table.localId, scroll]
  }).catch(() => {});
}

function scheduleClear() {
  clearTimeout(highlightTimer);
  clearTimeout(clearTimer);
  clearTimer = window.setTimeout(clearFrame, 120);
}

async function onAction(kind: 'copy' | 'save', table: PopupTable) {
  const { format, index } = table;
  try {
    if (kind === 'save') {
      downloadTable(format, table, index);
      toast(t('downloading'));
    } else {
      const copied = await copyTable(format, table, index);
      if (!copied) return toast(t('copyFailed'));
      toast(t('copied'));
    }
    chrome.storage.local.set({ lastFormat: format }).catch(() => {});
  } catch (err) {
    console.error(err);
    toast(t(kind === 'save' ? 'downloadFailed' : 'copyFailed'));
  }
}

$<HTMLButtonElement>('rescan').onclick = dirty.onclick = scan;
$('formats').onclick = () => chrome.runtime.openOptionsPage();
selectAll.onchange = () => {
  for (const table of state.results) table.selected = selectAll.checked;
  for (const box of list.querySelectorAll<HTMLInputElement>('.pick')) box.checked = selectAll.checked;
  updateSelection();
};
search.oninput = () => {
  clearTimeout(searchTimer);
  // Never export stale results while the user is typing.
  downloadAll.disabled = selectAll.disabled = true;
  searchTimer = window.setTimeout(() => { render(); list.scrollTop = 0; }, 100);
};
filter.onchange = () => { render(); list.scrollTop = 0; };
downloadAll.onclick = () => {
  const tables = state.results.filter(table => table.selected).map(projected);
  if (!tables.length) return;
  try {
    const host = hostOf(state.tab?.url) || t('page');
    downloadBlob(host + '-' + t('workBook') + '.xlsx', workbookBlob(tables));
    toast(t('downloading'));
  } catch {
    toast(t('downloadFailed'));
  }
};

hoverGlobal.onchange = async () => {
  try {
    await chrome.storage.local.set({ hoverEnabled: hoverGlobal.checked });
  } catch {
    hoverGlobal.checked = !hoverGlobal.checked;
    toast(t('saveFailed'));
  }
  hoverSite.disabled = !hoverGlobal.checked || !hostOf(state.tab?.url) || !!pageProblem(state.tab?.url);
};
hoverSite.onchange = async () => {
  const host = hostOf(state.tab?.url);
  if (!host) return;
  try {
    const data = await chrome.storage.local.get({ hoverDisabledHosts: {} });
    const hosts = disabledHosts(data.hoverDisabledHosts);
    if (hoverSite.checked) hosts[host] = true;
    else delete hosts[host];
    await chrome.storage.local.set({ hoverDisabledHosts: hosts });
  } catch {
    hoverSite.checked = !hoverSite.checked;
    toast(t('saveFailed'));
  }
};

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes.lastFormat) state.lastFormat = lastFormat(changes.lastFormat.newValue);
  if (changes.formatPrefs) {
    state.formatPrefs = TE.normalizeFormatPrefs(changes.formatPrefs.newValue);
    if (detail.open) detail.close();
    render();
  }
});

chrome.runtime.onMessage.addListener((message: ExtensionMessage, sender) => {
  if (message?.type === 'tp-dirty' && sender.tab?.id === state.tab?.id && !state.scanning) dirty.hidden = false;
});

async function init() {
  const prefs: Record<string, unknown> = await chrome.storage.local.get({
    scanPageImages: false, hoverEnabled: true, formatPrefs: null, lastFormat: 'tsv', language: 'auto'
  }).catch(() => ({}));
  state.formatPrefs = TE.normalizeFormatPrefs(prefs.formatPrefs);
  state.lastFormat = lastFormat(prefs.lastFormat);
  $('image-tools').hidden = !globalThis.__scanPageImages;
  imageScan.checked = prefs.scanPageImages === true;
  hoverGlobal.checked = prefs.hoverEnabled !== false;
  hoverGlobal.disabled = false;
  TableI18n.bindLanguage(prefs.language, () => {
    if (detail.open) detail.close();
    toastEl.hidden = true;
    for (const table of state.tables) {
      for (const [row, col] of table.nestedCells || []) table.rows[row][col] = t('nested');
    }
    render();
  }, toast);
  await scan();
}

init();
