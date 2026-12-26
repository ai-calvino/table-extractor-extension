import { collect } from './extract.ts';
import * as TE from './formats.ts';
import * as TableI18n from './i18n.ts';
import { t, type Language } from './i18n.ts';
import { copyTable, downloadTable } from './io.ts';
import type { ExtensionMessage, ScannedTable, TableModel } from './model.ts';
import { disabledHosts, lastFormat } from './preferences.ts';

interface Entry {
  el: HTMLElement;
  model: TableModel;
  localId: number;
}

interface ContentState {
  entries: Entry[];
  tableIndices: WeakMap<Element, number>;
  marked: HTMLElement | null;
  previousStyle: [name: string, value: string, priority: string][];
  hoverEnabled: boolean;
  disabledHosts: Record<string, boolean>;
  lastFormat: TE.FormatId;
  formatPrefs: TE.FormatPreference[];
  activeIndex: number;
  contextEl: HTMLElement | null;
  contextReported: boolean | null;
  scanning: boolean;
  pointerX: number;
  pointerY: number;
  icon: HTMLButtonElement | null;
  menu: HTMLDivElement | null;
  menuOpen: boolean;
  overUi: boolean;
  hideTimer: number;
  markTimer: number;
  rescanTimer: number;
  toastTimer: number;
  toastSerial: number;
  host: HTMLDivElement | null;
  root: ShadowRoot | null;
}

function install() {
  if (globalThis.__tablePicker) return;

  const state: ContentState = {
    entries: [],
    tableIndices: new WeakMap(),
    marked: null,
    previousStyle: [],
    hoverEnabled: true,
    disabledHosts: {},
    lastFormat: 'tsv',
    formatPrefs: TE.defaultFormatPrefs(),
    activeIndex: -1,
    contextEl: null,
    contextReported: null,
    scanning: false,
    pointerX: 0,
    pointerY: 0,
    icon: null,
    menu: null,
    menuOpen: false,
    overUi: false,
    hideTimer: 0,
    markTimer: 0,
    rescanTimer: 0,
    toastTimer: 0,
    toastSerial: 0,
    host: null,
    root: null
  };

  function hostName() {
    try { return location.hostname || ''; } catch (err) { return ''; }
  }

  function hoverActive() {
    if (state.hoverEnabled === false) return false;
    const host = hostName();
    return !(host && state.disabledHosts && state.disabledHosts[host]);
  }

  function uiRoot() {
    if (state.root) return state.root;
    const host = document.createElement('div');
    host.id = '__tp-root';
    host.lang = TableI18n.language();
    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `
      :host {
        all: initial; position: fixed; z-index: 2147483646; top: 0; left: 0;
        width: 0; height: 0; pointer-events: none; direction: ltr;
        --ink: #171717; --paper: #fff; --line: #e1e1e1; --soft: #ededed;
        --accent: #191919; --hover: #393939; --on-accent: white; --muted: #595959;
        font: 12px/1.35 system-ui, "PingFang SC", "Microsoft YaHei", sans-serif;
      }
      @media (prefers-color-scheme:dark) {
        :host {
          --ink: #f5f5f5; --paper: #1e1e1e; --line: #383838; --soft: #353535;
          --accent: #f5f5f5; --hover: #d8d8d8; --on-accent: #151515; --muted: #ababab;
        }
      }
      * { box-sizing: border-box; }
      [hidden] { display: none !important; }
      button { font: inherit; border: 0; cursor: pointer; color: inherit; background: transparent; border-radius: 5px; }
      button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
      button:hover { color: var(--accent); background: var(--soft); }
      #__tp-icon, #__tp-menu, #__tp-toast {
        position: fixed; pointer-events: auto; background: var(--paper); color: var(--ink);
        border: 1px solid var(--line); box-shadow: 0 4px 18px #00000020, 0 1px 4px #00000014;
      }
      #__tp-icon {
        display: grid; place-items: center; width: 24px; height: 24px; padding: 0;
        color: var(--on-accent); background: var(--accent); border-color: var(--paper);
      }
      #__tp-icon:hover { box-shadow: 0 0 0 3px var(--soft); }
      #__tp-icon:focus-visible { outline-color: var(--on-accent); }
      #__tp-icon svg { width: 15px; height: 15px; }
      #__tp-menu { width: min(216px, 100vw - 16px); max-height: min(310px, var(--menu-space, 100vh - 16px)); overflow: auto; padding: 6px; border-radius: 9px; scrollbar-width: thin; }
      #__tp-menu .summary { padding: 1px 5px 5px; color: var(--muted); font-size: 11px; }
      #__tp-quick {
        display: flex; align-items: center; gap: 5px; width: 100%; text-align: left;
        background: var(--accent); color: var(--on-accent); padding: 6px; margin-bottom: 3px; font-weight: 600; overflow-wrap: anywhere;
      }
      #__tp-quick:focus-visible { outline-color: var(--on-accent); }
      #__tp-quick:hover { background: var(--hover); }
      .row { display: flex; align-items: center; gap: 2px; border-bottom: 1px solid var(--line); padding: 1px 0; }
      .row:last-child { border: none; }
      .name { flex: 1; text-align: left; padding: 4px 5px; min-width: 0; overflow-wrap: anywhere; }
      .icon-btn { flex: none; width: 24px; height: 24px; padding: 0; color: var(--muted); display: grid; place-items: center; }
      svg { width: 14px; height: 14px; display: block; flex: none; }
      #__tp-toast {
        left: 50%; bottom: 16px; transform: translateX(-50%); pointer-events: none;
        background: var(--ink); color: var(--paper); border: 0; border-radius: 7px; padding: 6px 10px;
      }
    `;
    shadow.appendChild(style);
    (document.documentElement || document.body).appendChild(host);
    state.host = host;
    state.root = shadow;
    return shadow;
  }

  function eventInUi(event: Event) {
    if (!state.host) return false;
    const path = event.composedPath ? event.composedPath() : [];
    for (let i = 0; i < path.length; i++) {
      if (path[i] === state.host) return true;
    }
    return event.target === state.host;
  }

  function toast(message: string) {
    const root = uiRoot();
    let el = root.getElementById('__tp-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = '__tp-toast';
      el.setAttribute('role', 'status');
      root.appendChild(el);
    }
    el.textContent = message;
    el.dataset.serial = String(++state.toastSerial);
    el.hidden = false;
    clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(function () { el.hidden = true; }, 1400);
  }

  function clearHighlight() {
    clearTimeout(state.markTimer);
    if (!state.marked) return;
    state.marked.classList.remove('__tp-mark');
    for (const [property, value, priority] of state.previousStyle) {
      state.marked.style.setProperty(property, value, priority);
    }
    state.marked = null;
  }

  function markElement(el: HTMLElement, scroll: boolean) {
    if (state.marked === el && !scroll) return;
    clearHighlight();
    if (!el || !el.isConnected) return;
    state.marked = el;
    state.previousStyle = ['outline', 'outline-offset', 'box-shadow', 'scroll-margin'].map(property =>
      [property, el.style.getPropertyValue(property), el.style.getPropertyPriority(property)]
    );
    el.classList.add('__tp-mark');
    // The inner white ring keeps the dark outline visible on dark websites.
    const shadow = getComputedStyle(el).boxShadow;
    const ring = '0 0 0 2px #fff';
    el.style.setProperty('box-shadow', shadow && shadow !== 'none' ? ring + ', ' + shadow : ring, 'important');
    el.style.setProperty('outline', '2px solid #191919', 'important');
    el.style.setProperty('outline-offset', '2px', 'important');
    if (!scroll) return;
    el.style.setProperty('scroll-margin', '72px', 'important');
    el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'auto' });
  }

  function highlight(localId: number, scroll: boolean) {
    const entry = state.entries[localId];
    if (!entry) return;
    markElement(entry.el, scroll !== false);
    // A popup can be dismissed without a mouseleave event.
    clearTimeout(state.markTimer);
    state.markTimer = window.setTimeout(clearHighlight, 3000);
  }

  function remember(id: TE.FormatId) {
    state.lastFormat = id;
    try {
      chrome.storage.local.set({ lastFormat: id }).catch(() => {});
    } catch {
      // The extension may have reloaded while this tab was open.
    }
    refreshQuickLabel();
  }

  function activeEntry(): Entry | undefined {
    return state.entries[state.activeIndex];
  }

  async function copyFormat(id: TE.FormatId) {
    const entry = activeEntry();
    if (!entry) return;
    try {
      const copied = await copyTable(id, entry.model, state.activeIndex);
      if (copied) remember(id);
      toast(t(copied ? 'copied' : 'copyFailed'));
    } catch (err) {
      console.error('[Table Extractor]', err);
      toast(t('copyFailed'));
    }
  }

  function downloadFormat(id: TE.FormatId) {
    const entry = activeEntry();
    if (!entry) return;
    if (id === 'xlsx' && !globalThis.XLSX) return toast(t('missingExcel'));
    try {
      downloadTable(id, entry.model, state.activeIndex);
      remember(id);
      toast(t('downloading'));
    } catch (err) {
      console.error('[Table Extractor]', err);
      toast(t('downloadFailed'));
    }
  }

  function refreshQuickLabel() {
    const button = state.root && state.root.getElementById('__tp-quick');
    if (!button) return;
    const format = TE.resolveQuickFormat(state.lastFormat, state.formatPrefs);
    button.innerHTML = TE.ICONS.copy;
    button.append(t('quick', format.label));
  }

  function ensureIcon() {
    if (state.icon) return;
    const root = uiRoot();
    const button = document.createElement('button');
    button.id = '__tp-icon';
    button.type = 'button';
    button.hidden = true;
    button.setAttribute('aria-label', t('extract'));
    button.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="11" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M1.5 6.2h13M6.2 6.2v7.3M10.4 6.2v7.3" stroke="currentColor" stroke-width="1.2"/></svg>';
    button.addEventListener('blur', hideSoon);
    button.addEventListener('mouseenter', function () { state.overUi = true; });
    button.addEventListener('mouseleave', function () { state.overUi = false; hideSoon(); });
    button.addEventListener('click', function (event) {
      event.preventDefault();
      event.stopPropagation();
      if (state.menuOpen) closeMenu();
      else {
        openMenu();
        if (!event.detail) root.getElementById('__tp-quick')?.focus({ preventScroll: true });
      }
    });
    root.appendChild(button);
    state.icon = button;
  }

  function iconButton(kind: keyof typeof TE.ICONS, format: TE.Format) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'icon-btn';
    button.innerHTML = TE.ICONS[kind];
    if (kind === 'copy') {
      button.title = t('copy');
      button.setAttribute('aria-label', t('copy') + ' ' + format.label);
      button.setAttribute('data-copy', format.id);
      button.addEventListener('click', function (event) {
        event.preventDefault();
        event.stopPropagation();
        copyFormat(format.id);
      });
    } else {
      button.title = t('download');
      button.setAttribute('aria-label', t('download') + ' ' + format.label);
      button.setAttribute('data-save', format.id);
      button.addEventListener('click', function (event) {
        event.preventDefault();
        event.stopPropagation();
        downloadFormat(format.id);
      });
    }
    return button;
  }

  function openMenu() {
    const entry = activeEntry();
    if (!entry || !state.icon) return;
    const { model } = entry;
    const root = uiRoot();
    closeMenu();
    const menu = document.createElement('div');
    menu.id = '__tp-menu';
    menu.setAttribute('role', 'group');
    menu.setAttribute('aria-label', t('extract'));
    state.icon.setAttribute('aria-expanded', 'true');
    const summary = document.createElement('div');
    summary.className = 'summary';
    summary.textContent = t('size', model.rowCount, model.colCount) + (model.truncated ? ' · ' + t('truncated') : '');
    menu.appendChild(summary);
    const quick = document.createElement('button');
    quick.id = '__tp-quick';
    quick.type = 'button';
    quick.addEventListener('click', function (event) {
      event.preventDefault();
      event.stopPropagation();
      copyFormat(TE.resolveQuickFormat(state.lastFormat, state.formatPrefs).id);
    });
    menu.appendChild(quick);
    TE.visibleFormats(state.formatPrefs).forEach(function (format) {
      const row = document.createElement('div');
      row.className = 'row';
      const name = document.createElement('button');
      name.type = 'button';
      name.className = 'name';
      name.textContent = format.label;
      name.setAttribute('data-copy', format.id);
      name.setAttribute('aria-label', t('copy') + ' ' + format.label);
      name.addEventListener('click', function (event) {
        event.preventDefault();
        event.stopPropagation();
        copyFormat(format.id);
      });
      row.appendChild(name);
      row.appendChild(iconButton('copy', format));
      row.appendChild(iconButton('download', format));
      menu.appendChild(row);
    });
    menu.addEventListener('mouseenter', function () { state.overUi = true; });
    menu.addEventListener('mouseleave', function () { state.overUi = false; hideSoon(); });
    root.appendChild(menu);
    state.menu = menu;
    state.menuOpen = true;
    refreshQuickLabel();
    positionUi();
  }

  function closeMenu() {
    if (state.icon) state.icon.setAttribute('aria-expanded', 'false');
    if (state.menu) {
      state.menu.remove();
      state.overUi = !!state.icon && state.icon.matches(':hover');
    }
    state.menu = null;
    state.menuOpen = false;
  }

  function positionUi() {
    const entry = activeEntry();
    if (!entry || !entry.el || !entry.el.isConnected || !state.icon) return;
    const rect = entry.el.getBoundingClientRect();
    const offscreen = rect.bottom < 0 || rect.top > window.innerHeight || rect.right < 0 || rect.left > window.innerWidth;
    if ((!rect.width && !rect.height) || (offscreen && !state.menuOpen)) {
      state.icon.hidden = true;
      if (!state.menuOpen) return;
    }
    state.icon.hidden = false;
    // Align by the rendered dimensions, including narrow frames and wrapped labels.
    const gap = 8;
    const icon = state.icon.getBoundingClientRect();
    const top = Math.max(gap, Math.min(rect.top + gap, window.innerHeight - icon.height - gap));
    const left = Math.max(gap, Math.min(rect.right - icon.width - gap, window.innerWidth - icon.width - gap));
    state.icon.style.top = top + 'px';
    state.icon.style.left = left + 'px';
    if (!state.menu) return;
    const below = top + icon.height + 4;
    const spaceBelow = window.innerHeight - below - gap;
    const spaceAbove = top - gap - 4;
    const space = Math.max(spaceBelow, spaceAbove);
    // Prefer a scrollable menu beside the trigger. Very short frames need all available space.
    state.menu.style.setProperty('--menu-space', (space < 100 ? Math.max(0, window.innerHeight - gap * 2) : space) + 'px');
    const menu = state.menu.getBoundingClientRect();
    const menuTop = menu.height <= spaceBelow ? below : Math.max(gap, top - menu.height - 4);
    const menuLeft = Math.max(gap, Math.min(left + icon.width - menu.width, window.innerWidth - menu.width - gap));
    state.menu.style.top = menuTop + 'px';
    state.menu.style.left = menuLeft + 'px';
  }

  function hideSoon() {
    clearTimeout(state.hideTimer);
    state.hideTimer = window.setTimeout(function () {
      if (state.overUi || state.menuOpen || state.root?.activeElement === state.icon && state.icon?.matches(':focus-visible')) return;
      if (state.icon) state.icon.hidden = true;
      clearHighlight();
      state.activeIndex = -1;
    }, 280);
  }

  function showIcon(index: number) {
    if (!hoverActive()) return;
    const entry = state.entries[index];
    if (!entry || !entry.el || !entry.el.isConnected) return;
    if (entry.model && entry.model.hidden) return;
    ensureIcon();
    clearTimeout(state.hideTimer);
    const changed = state.activeIndex !== index;
    state.activeIndex = index;
    if (changed && state.menuOpen) closeMenu();
    markElement(entry.el, false);
    positionUi();
  }

  function hideAll() {
    closeMenu();
    if (state.icon) state.icon.hidden = true;
    clearHighlight();
    state.activeIndex = -1;
  }

  function parentNode(node: Element): Element | null {
    if (node.parentElement) return node.parentElement;
    return node.parentNode instanceof ShadowRoot ? node.parentNode.host : null;
  }

  function tableIndexFromTarget(target: EventTarget | null) {
    if (!(target instanceof Element)) return -1;
    // Walking up from the pointer also picks the innermost nested table.
    for (let node: Element | null = target; node; node = parentNode(node)) {
      const index = state.tableIndices.get(node);
      if (index != null && node.isConnected && !state.entries[index].model.hidden) return index;
    }
    return -1;
  }

  function reportInside(inside: boolean) {
    if (state.contextReported === inside) return;
    state.contextReported = inside;
    try {
      chrome.runtime.sendMessage({ type: 'tp-context-target', inside } satisfies ExtensionMessage).catch(function () {});
    } catch (err) {
      /* the service worker may be restarting */
    }
  }

  function rememberContextTarget(event: MouseEvent) {
    if (eventInUi(event)) return;
    const target = event.composedPath()[0] || event.target;
    const index = tableIndexFromTarget(target);
    state.contextEl = index >= 0 ? state.entries[index].el : null;
    reportInside(index >= 0);
  }

  function contextEntryIndex() {
    if (!state.contextEl || !state.contextEl.isConnected) return -1;
    return state.tableIndices.get(state.contextEl) ?? -1;
  }

  function runContextAction(action: string | number) {
    const index = contextEntryIndex();
    if (index < 0) return;
    state.activeIndex = index;
    if (action === 'tp-xlsx') downloadFormat('xlsx');
  }

  function setHover(on: boolean) {
    state.hoverEnabled = !!on;
    if (!hoverActive()) hideAll();
  }

  function scan(language?: Language): ScannedTable[] {
    if (language) TableI18n.set(language);
    try {
      if (!state.menuOpen) clearHighlight();
      const current = activeEntry();
      const items = collect(document);
      state.tableIndices = new WeakMap();
      state.entries = items.map(function (item, index) {
        // Ambiguous layout tables remain accessible in the popup only.
        if (!item.layout) state.tableIndices.set(item.element, index);
        const { element, ...model } = item;
        return { el: element, model, localId: index };
      });
      if (current) {
        state.activeIndex = state.tableIndices.get(current.el) ?? -1;
        if (state.activeIndex < 0) hideAll();
      }
      return state.entries.map(function (entry) {
        return Object.assign({ localId: entry.localId }, entry.model);
      });
    } catch (err) {
      console.error('[表格助手]', err);
      return [];
    }
  }

  function nodeMatters(node: Node) {
    if (!(node instanceof Element)) return false;
    if (node.id && String(node.id).indexOf('__tp') === 0) return false;
    if (node === state.host) return false;
    const tag = node.tagName;
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'LINK' || tag === 'META' || tag === 'BR') return false;
    return true;
  }

  function scheduleRescan() {
    clearTimeout(state.rescanTimer);
    state.rescanTimer = window.setTimeout(function () {
      if (state.scanning) return;
      state.scanning = true;
      scan();
      if (state.menuOpen) openMenu();
      showUnderPointer();
      try {
        chrome.runtime.sendMessage({ type: 'tp-dirty' } satisfies ExtensionMessage).catch(function () {});
      } catch (err) {
        /* popup is closed */
      }
      state.scanning = false;
    }, 400);
  }

  function watch() {
    if (!document.documentElement || typeof MutationObserver !== 'function') return;
    const observer = new MutationObserver(function (records) {
      const changed = records.some(function (record) {
        const target = record.target instanceof Element ? record.target : record.target.parentElement;
        if (target && target.closest('table,[role=grid],[role=table]')) return true;
        if (record.type === 'characterData') return tableIndexFromTarget(target) >= 0;
        const nodes = [...record.addedNodes, ...record.removedNodes];
        return nodes.some(nodeMatters) ||
          (nodes.some(node => node.nodeType === 3) && tableIndexFromTarget(record.target) >= 0);
      });
      if (changed) scheduleRescan();
    });
    observer.observe(document.documentElement, { childList: true, characterData: true, subtree: true });
    document.addEventListener('input', function (event) {
      if (tableIndexFromTarget(event.composedPath()[0]) >= 0) scheduleRescan();
    }, true);
  }

  function showUnderPointer() {
    if (!hoverActive()) return;
    const hit = document.elementFromPoint(state.pointerX, state.pointerY);
    if (!hit || hit === state.host) return;
    if (state.root && hit.getRootNode && hit.getRootNode() === state.root) return;
    const index = tableIndexFromTarget(hit);
    if (index >= 0) showIcon(index);
  }

  function onPointer(event: MouseEvent) {
    if (typeof event.clientX === 'number') {
      state.pointerX = event.clientX;
      state.pointerY = event.clientY;
    }
    if (!hoverActive()) return;
    if (eventInUi(event)) {
      state.overUi = true;
      return;
    }
    state.overUi = false;
    const target = event.composedPath()[0] || event.target;
    const index = tableIndexFromTarget(target);
    if (index < 0) {
      hideSoon();
      return;
    }
    showIcon(index);
  }

  document.addEventListener('mouseover', function (event) {
    rememberContextTarget(event);
    onPointer(event);
  }, true);
  document.addEventListener('contextmenu', function (event) {
    rememberContextTarget(event);
  }, true);
  document.addEventListener('mouseout', function (event) {
    if (event.relatedTarget) return;
    reportInside(false);
  }, true);
  document.addEventListener('click', function (event) {
    if (!state.menuOpen) return;
    if (eventInUi(event)) return;
    const target = event.target;
    if (target instanceof HTMLElement && target.dataset.tpDownload) return;
    closeMenu();
    hideSoon();
  }, true);
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && state.menuOpen) {
      const restoreFocus = eventInUi(event);
      closeMenu();
      if (restoreFocus) state.icon?.focus({ preventScroll: true });
      else hideSoon();
    }
  });
  window.addEventListener('scroll', positionUi, true);
  window.addEventListener('resize', positionUi);

  try {
    chrome.storage.onChanged.addListener(function (changes, area) {
      if (area !== 'local') return;
      if (changes.language) {
        TableI18n.set(changes.language.newValue);
        if (state.host) state.host.lang = TableI18n.language();
        if (state.icon) state.icon.setAttribute('aria-label', t('extract'));
        for (const { model } of state.entries) {
          for (const [row, col] of model.nestedCells || []) model.rows[row][col] = t('nested');
        }
        if (state.menuOpen) openMenu();
      }
      if (changes.hoverEnabled) state.hoverEnabled = changes.hoverEnabled.newValue !== false;
      if (changes.hoverDisabledHosts) state.disabledHosts = disabledHosts(changes.hoverDisabledHosts.newValue);
      if (changes.lastFormat) state.lastFormat = lastFormat(changes.lastFormat.newValue);
      if (changes.formatPrefs) {
        state.formatPrefs = TE.normalizeFormatPrefs(changes.formatPrefs.newValue);
        if (state.menuOpen) openMenu();
      }
      if (!hoverActive()) hideAll();
      refreshQuickLabel();
    });
  } catch (err) {
    /* ignore */
  }

  try {
    chrome.runtime.onMessage.addListener(function (message: ExtensionMessage) {
      if (message && message.type === 'tp-context-action') runContextAction(message.action);
    });
  } catch (err) {
    /* ignore */
  }

  uiRoot();
  watch();
  try {
    chrome.storage.local.get({ language: 'auto', hoverEnabled: true, hoverDisabledHosts: {}, lastFormat: 'tsv', formatPrefs: null }, function (data) {
      TableI18n.set(data?.language);
      if (state.host) state.host.lang = TableI18n.language();
      state.hoverEnabled = !data || data.hoverEnabled !== false;
      state.disabledHosts = disabledHosts(data?.hoverDisabledHosts);
      state.lastFormat = lastFormat(data?.lastFormat);
      state.formatPrefs = TE.normalizeFormatPrefs(data?.formatPrefs);
      scan();
    });
  } catch (err) {
    scan();
  }

  globalThis.__tablePicker = {
    scan, highlight, clearHighlight, setOverlay: setHover, setHover, runAction: copyFormat
  };
}

install();
