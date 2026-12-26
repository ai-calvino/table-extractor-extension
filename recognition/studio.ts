import '../src/ui.ts';
import { byId as $ } from '../src/dom.ts';
import { bindLanguage, language, t } from '../src/i18n.ts';
import type { Rows, Span } from '../src/model.ts';
import { asset, makeCanvas, openDocument, tableAreas, type DocumentSource, type Frame } from './document.ts';
import { layout, type Box, type Word, type Mark, type Locations } from './grid.ts';
import { label, localize, type Key } from './labels.ts';
import { recognize } from './ocr.ts';
import { review } from './review.ts';
import { selection } from './selection.ts';
import { extractWeb, snapshot, type Source } from './web.ts';
import { readSelection } from './paddle/client.ts';
import { reconstruct, textRegions, type Reading } from './paddle/structure.ts';

declare const __PADDLE__: boolean;
const file = $<HTMLInputElement>('file');
const page = $<HTMLInputElement>('page');
const method = $<HTMLSelectElement>('method');
const structured = $<HTMLInputElement>('structure');
if (__PADDLE__) {
  const option = new Option('', 'paddle');
  option.dataset.r = 'paddle';
  const quick = method.querySelector<HTMLOptionElement>('[value=ocr]')!;
  quick.dataset.r = 'quick';
  method.insertBefore(option, quick);
}
const lang = $<HTMLSelectElement>('ocr-language');
const progress = $<HTMLProgressElement>('progress');
const stage = selection();
const output = review(notify, (page, box) => stage.highlight(page === pageNumber ? box : undefined));
let doc: DocumentSource | undefined, web: Source | undefined, frame: Frame | undefined;
let pageNumber = 1;
let cache: { key: string; reading: Reading; triedLayout: boolean } | undefined;
let detected: { engine: string; boxes: Box[]; words: Word[] } | undefined;
let busy = false, job: AbortController | undefined;

function notify(text: string, alert = false) {
  $('status').textContent = text;
  $('status').parentElement!.classList.toggle('alert', alert);
}

function controls() {
  const ocr = method.value === 'ocr';
  stage.configure(method.value === 'cards');
  const waiting = $('waiting');
  waiting.querySelector('h3')!.textContent = label(job ? 'readingLocal' : 'edit');
  waiting.querySelector('p')!.textContent = job ? label('localHint') : label('ready');
  lang.hidden = !ocr;
  $('structure-box').hidden = method.value !== 'paddle';
  $('pager').hidden = !doc?.pdf;
  $<HTMLButtonElement>('prev').disabled = pageNumber <= 1;
  $<HTMLButtonElement>('next').disabled = pageNumber >= (doc?.pages ?? 1);
  $('cancel').hidden = !job;
  $('run').hidden = !!job;
  progress.hidden = !job;
  for (const el of document.querySelectorAll<HTMLElement>('#home, #open, #language, #result, #source > :not(.bottom), .bottom > :not(#cancel)')) {
    el.inert = busy;
  }
  $('work').setAttribute('aria-busy', String(busy));
}

function loading(start: boolean) {
  busy = start;
  if (start) { notify(label(job ? 'loadModel' : 'loading')); progress.value = 0; }
  else job = undefined;
  controls();
}

function show(frameData: Frame, index: number, carry: boolean) {
  frame = frameData;
  cache = undefined;
  detected = undefined;
  page.value = String(pageNumber = index);
  page.max = String(doc!.pages);
  $('pages').textContent = '/ ' + page.max;
  for (const option of method.options) {
    option.hidden = option.value === 'native' ? !doc!.pdf : ['ocr', 'paddle'].includes(option.value) ? false : !web;
    option.disabled = option.hidden;
  }
  method.value = web ? 'text' : frame.words.length ? 'native' : __PADDLE__ ? 'paddle' : 'ocr';
  $('home').hidden = true;
  $('work').hidden = $('open').hidden = false;
  stage.mount(frame.canvas, carry, web ? [] : tableAreas(frame));
  notify('');
}

async function open(read: () => Promise<{ file: Blob; name: string; source?: Source }>, error: Key = 'badFile') {
  if (busy || (output.hasResult() && !window.confirm(label('discard')))) return;
  loading(true);
  let next: DocumentSource | undefined;
  try {
    const resource = await read();
    next = await openDocument(resource.file);
    const first = await next.render(1);
    await doc?.close().catch(() => {});
    doc = next;
    web = resource.source;
    $('name').textContent = $('name').title = resource.name;
    output.clear(resource.name.replace(/\.(?:pdf|png|jpe?g|webp)$/i, ''));
    show(first, 1, false);
  } catch (e) {
    if (next && next !== doc) await next.close().catch(() => {});
    notify(label(e instanceof RangeError ? 'tooLarge' : error), true);
  } finally { loading(false); }
}

async function changePage(index: number) {
  if (busy || !doc || !Number.isInteger(index) || index < 1 || index > doc.pages || index === pageNumber) {
    page.value = String(pageNumber);
    return;
  }
  loading(true);
  try {
    show(await doc.render(index), index, true);
  } catch {
    page.value = String(pageNumber);
    notify(label('badFile'), true);
  } finally { loading(false); }
}

async function extract() {
  if (busy || !frame) return;
  let area = stage.area();
  const ocr = method.value === 'ocr';
  const paddle = __PADDLE__ && method.value === 'paddle';
  const controller = new AbortController();
  if (ocr || paddle) job = controller;
  loading(true);
  try {
    let rows: Rows = [], words: Word[] = [], warnings: Mark[] = [], locations: Locations = [];
    let merges: Span[] = [], note = '';
    if (ocr || paddle) {
      const engine = paddle ? 'paddle' : lang.value;
      const key = JSON.stringify([engine, area]);
      const needsLayout = paddle && structured.checked && !stage.cuts().length;
      const prior = cache?.key === key ? cache : undefined;
      // A table picked from the OCR text already has words in page
      // coordinates. A manually drawn rectangle always gets its own OCR.
      const known = detected?.engine === engine && detected.boxes.includes(area) ? detected : undefined;
      let reading = known ? { words: known.words } : prior?.reading;
      if (!reading || (!known && needsLayout && !prior?.triedLayout)) {
        const report = (n: number) => {
          progress.value = n;
          const step = paddle && n < 14 ? 'loadModel' : needsLayout && n >= 82 ? 'restoring' : 'running';
          notify(label(step, n));
        };
        reading = paddle
          ? await readSelection(frame.canvas, area, controller.signal, report, needsLayout, reading?.words)
          : { words: await recognize(frame.canvas, area, lang.value === 'mixed', controller.signal, report) };
        controller.signal.throwIfAborted();
        cache = { key, reading, triedLayout: needsLayout };
      }
      words = reading.words;
      if (!web && stage.auto() && words.length) {
        const boxes = textRegions(reading, area);
        if (!boxes.length) return notify(label('noTable'), true);
        if (boxes[0] !== area) {
          detected = { engine, boxes, words };
          stage.locate(boxes);
          area = stage.area();
          reading = { words };
        }
      }
      if (paddle && structured.checked && words.length) {
        const sheet = reconstruct(reading, area, stage.cuts());
        ({ rows, warnings, locations, merges } = sheet);
        stage.guide(sheet.cuts);
        note = label(sheet.route === 'table' ? 'recovered' : sheet.route === 'manual' ? 'byCuts' : 'fallback');
      }
    } else if (method.value === 'native') {
      words = frame.words;
    } else if (web) {
      const data = await extractWeb(web, area, frame.canvas, method.value === 'text' ? 'text' : 'cards');
      if (method.value === 'cards') {
        if (!data.cards.length) return notify(label('noCards'), true);
        rows = [[label('product'), label('price'), label('url'), label('image')], ...data.cards];
      } else words = data.words;
    }
    if (!rows.length) {
      const sheet = layout(words, area, stage.cuts());
      if (!sheet.rows.length) return notify(label(ocr || paddle ? 'noOCR' : 'noText'), true);
      stage.guide(sheet.cuts);
      rows = sheet.rows;
      warnings = sheet.warnings;
      locations = sheet.locations;
    }
    if (!output.accept(rows, warnings, locations, pageNumber, merges)) return;
    notify([note, warnings.length ? label('warning', warnings.length) : label('review')].filter(Boolean).join(' · '));
  } catch (error) {
    if (controller.signal.aborted) notify(label('stopped'));
    else notify(label(error instanceof RangeError ? 'overflow' : paddle ? 'modelError' : ocr ? 'ocrFailed' : web ? 'changed' : 'noText'), true);
  } finally { loading(false); }
}

// A real raster fixture, passed through the same OCR path as any file.
async function sample() {
  const zh = language() === 'zh';
  const { canvas, ctx } = makeCanvas(940, 360);
  const rows = zh
    ? [['订单', '商品', '数量', '金额'], ['007', '红茶', '12', '1536'], ['008', '咖啡', '18', '2142'], ['009', '牛奶', '25', '1350']]
    : [['Order', 'Product', 'Units', 'Total'], ['007', 'Tea', '12', '1536'], ['008', 'Coffee', '18', '2142'], ['009', 'Milk', '25', '1350']];
  ctx.font = '32px "Table UI SC", Arial, sans-serif';
  await document.fonts.load(ctx.font, rows.flat().join(''));
  const left = [20, 212, 524, 705, 920];
  ctx.fillStyle = '#eee';
  ctx.fillRect(20, 20, 900, 80);
  ctx.fillStyle = '#161616';
  ctx.strokeStyle = '#909090';
  ctx.lineWidth = 2;
  rows.forEach((row, r) => row.forEach((text, c) => {
    ctx.strokeRect(left[c], 20 + r * 80, left[c + 1] - left[c], 80);
    ctx.fillText(text, left[c] + 30, 70 + 80 * r);
  }));
  const file = await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(Error())));
  return { file, name: label('sample') + '.png' };
}

function openFile(value?: File) {
  if (value) void open(async () => ({ file: value, name: value.name || label('clipboard') }));
}
$('choose').onclick = $('open').onclick = () => file.click();
$('example').onclick = () => void open(sample);
if (__PADDLE__) {
  const demo = document.createElement('button');
  demo.id = 'sample-spans';
  demo.dataset.r = 'sampleSpans';
  demo.onclick = () => void open(async () => {
    const response = await fetch(asset('paddle/sample.png'));
    if (!response.ok) throw Error();
    return { file: await response.blob(), name: label('sampleSpans') + '.png' };
  });
  $('example').after(demo);
}
file.onchange = () => { openFile(file.files?.[0]); file.value = ''; };
document.ondragover = event => { event.preventDefault(); document.body.classList.add('dragging'); };
document.ondragleave = event => { if (!event.relatedTarget) document.body.classList.remove('dragging'); };
document.ondrop = event => {
  event.preventDefault();
  document.body.classList.remove('dragging');
  openFile(event.dataTransfer?.files[0]);
};
document.onpaste = event => {
  if (!event.clipboardData?.files.length) return;
  event.preventDefault();
  openFile(event.clipboardData.files[0]);
};
$('prev').onclick = () => void changePage(pageNumber - 1);
$('next').onclick = () => void changePage(pageNumber + 1);
page.onchange = () => void changePage(page.valueAsNumber);
page.onkeydown = event => { if (event.key === 'Enter') page.blur(); };
method.onchange = () => { stage.guide([]); controls(); notify(''); };
structured.onchange = () => { stage.guide([]); notify(''); };
$('run').onclick = () => void extract();
$('cancel').onclick = () => job?.abort();
window.addEventListener('pagehide', () => { job?.abort(); void doc?.close(); });

const capture = location.hash.match(/^#capture\/(\d+)\/(\d+)$/);
if (capture) history.replaceState(null, '', location.pathname);
const prefs = await chrome.storage.local.get('language').catch(() => ({} as Record<string, unknown>));
let initial = true;
bindLanguage(prefs.language, () => {
  document.title = t('app') + ' · ' + label('studio');
  localize();
  if (initial) lang.value = language() === 'zh' ? 'mixed' : 'eng';
  initial = false;
  output.refresh();
  controls();
  notify('');
}, text => notify(text, true));
if (capture) {
  await open(async () => {
    const { source, data } = await snapshot(Number(capture[1]), Number(capture[2]));
    if (!data.startsWith('data:image/png;base64,')) throw Error();
    return { source, file: await (await fetch(data)).blob(), name: label('screen') };
  }, 'captureFailed');
}
