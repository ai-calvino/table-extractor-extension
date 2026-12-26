import { lastFormat as readLastFormat } from '../src/preferences.ts';
import * as TE from '../src/formats.ts';
import * as TableI18n from '../src/i18n.ts';
import { t } from '../src/i18n.ts';
import { byId as $, find } from '../src/dom.ts';
import { tableIcon } from '../src/ui.ts';

const list = $('list');
const essential = ['xlsx', 'md', 'tsv', 'csv', 'json'];
let prefs: TE.FormatPreference[];
let lastFormat: TE.FormatId = 'tsv';
let dragId: TE.FormatId | null = null;
let timer: number;
let revision = 0;

function say(message: string) {
  $('status').textContent = message;
  clearTimeout(timer);
  timer = window.setTimeout(() => { $('status').textContent = ''; }, 2300);
}

async function save() {
  const current = ++revision;
  try {
    await chrome.storage.local.set({ formatPrefs: prefs });
    if (current === revision) say(t('saved'));
  } catch {
    if (current !== revision) return;
    say(t('saveFailed'));
    const data = await chrome.storage.local.get('formatPrefs').catch(() => null);
    if (data && current === revision) {
      prefs = TE.normalizeFormatPrefs(data.formatPrefs);
      render();
    }
  }
}

function preview() {
  const formats = TE.visibleFormats(prefs);
  $('count').textContent = t('formatCount', formats.length, prefs.length);
  const quick = document.createElement('div');
  quick.className = 'quick flex';
  quick.innerHTML = tableIcon('copy');
  quick.append(t('quick', TE.resolveQuickFormat(lastFormat, prefs).label));
  $('preview').replaceChildren(quick);
  for (const format of formats) {
    const line = document.createElement('div');
    line.className = 'flex';
    line.innerHTML = '<span class="grow"></span>' + tableIcon('copy') + tableIcon('download');
    find(line, '.grow').textContent = format.label;
    $('preview').append(line);
  }
}

function move(id: TE.FormatId, target: number, control: 'up' | 'down' | 'drag') {
  const index = prefs.findIndex(item => item.id === id);
  if (index < 0 || target < 0 || target >= prefs.length || target === index) return;
  prefs.splice(target, 0, prefs.splice(index, 1)[0]);
  render();
  const row = list.children[target];
  const button = find<HTMLButtonElement>(row, '.' + control);
  (button.disabled ? find(row, 'input') : button).focus();
  save();
}

function button(kind: 'up' | 'down' | 'drag', name: string) {
  const el = document.createElement('button');
  el.className = 'icon quiet ' + kind;
  el.innerHTML = tableIcon(kind);
  el.title = t(kind) + ' ' + name;
  el.setAttribute('aria-label', el.title);
  return el;
}

function render() {
  $('common').title = t('essentialList');
  list.replaceChildren();
  prefs.forEach((item, index) => {
    const format = TE.formatById(item.id);
    const row = document.createElement('li');
    row.dataset.id = item.id;
    const handle = button('drag', format.label);
    handle.classList.add('handle');
    handle.draggable = true;
    handle.tabIndex = -1;
    const label = document.createElement('label');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = item.enabled;
    box.setAttribute('aria-label', t('show') + ' ' + format.label);
    const name = document.createElement('span');
    name.textContent = format.label;
    const ext = document.createElement('small');
    ext.textContent = '.' + format.ext;
    label.append(box, name, ext);
    const up = button('up', format.label);
    const down = button('down', format.label);
    up.disabled = index === 0;
    down.disabled = index === prefs.length - 1;
    up.onclick = () => move(item.id, index - 1, 'up');
    down.onclick = () => move(item.id, index + 1, 'down');
    box.onchange = () => {
      if (!box.checked && !prefs.some(other => other !== item && other.enabled)) {
        box.checked = true;
        return say(t('keepOne'));
      }
      item.enabled = box.checked;
      preview();
      save();
    };
    handle.ondragstart = event => {
      if (!event.dataTransfer) return;
      dragId = item.id;
      row.classList.add('dragging');
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', dragId);
    };
    const after = (event: DragEvent) => event.clientY > row.getBoundingClientRect().top + row.offsetHeight / 2;
    const clear = () => row.classList.remove('before', 'after');
    row.ondragover = event => {
      if (!dragId) return;
      event.preventDefault();
      clear();
      row.classList.add(after(event) ? 'after' : 'before');
    };
    row.ondragleave = event => { if (!(event.relatedTarget instanceof Node) || !row.contains(event.relatedTarget)) clear(); };
    row.ondragend = () => {
      dragId = null;
      row.classList.remove('dragging');
      clear();
    };
    row.ondrop = event => {
      if (!dragId) return;
      event.preventDefault();
      const from = prefs.findIndex(entry => entry.id === dragId);
      const to = index + Number(after(event)) - Number(from < index);
      clear();
      move(dragId, to, 'drag');
      dragId = null;
    };
    row.append(handle, label, up, down);
    list.append(row);
  });
  preview();
}

chrome.storage.local.get({ language: 'auto', formatPrefs: null, lastFormat: 'tsv' }).then(data => {
  prefs = TE.normalizeFormatPrefs(data.formatPrefs);
  lastFormat = readLastFormat(data.lastFormat);
  TableI18n.bindLanguage(data.language, () => {
    document.title = t('settings') + ' · ' + t('app');
    say('');
    render();
  }, say);
  $('reset').onclick = () => {
    prefs = TE.defaultFormatPrefs();
    render();
    save();
  };
  $('common').onclick = () => {
    for (const item of prefs) item.enabled = essential.includes(item.id);
    render();
    save();
  };
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.lastFormat) {
      lastFormat = readLastFormat(changes.lastFormat.newValue);
      preview();
    }
    if (changes.formatPrefs) {
      const incoming = TE.normalizeFormatPrefs(changes.formatPrefs.newValue);
      if (JSON.stringify(prefs) !== JSON.stringify(incoming)) {
        prefs = incoming;
        render();
      }
    }
  });
});
