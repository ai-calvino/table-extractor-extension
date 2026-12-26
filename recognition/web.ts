import type { Rows } from '../src/model.ts';
import type { Box, Word } from './grid.ts';

interface View {
  href: string; width: number; height: number; x: number; y: number; epoch: number;
}
export interface Source { tabId: number; view: View }
type Query = { view: View; area: Box; method: 'cards' | 'text' };
type Response = { view: View; words: Word[]; cards: Rows; changed?: boolean; overflow?: boolean };

// Injected in the top frame only. Keep the implementation self-contained.
// Initial capture reads only viewport metadata. Extraction needs another click.
export function readViewport(query?: Query): Response {
  const view = {
    href: location.href, width: innerWidth, height: innerHeight,
    x: scrollX, y: scrollY, epoch: performance.timeOrigin
  };
  const result: Response = { view, words: [], cards: [] };
  if (!query) return result;
  if ((Object.keys(view) as (keyof View)[]).some(k => view[k] !== query.view[k])) return { ...result, changed: true };
  const { area } = query;
  function visible(node: Element, box: DOMRect) {
    if (!box.width || !box.height || box.right <= area.left || box.left >= area.right ||
        box.top >= area.bottom || box.bottom <= area.top) return false;
    if (node.closest('script, style, noscript, template, input, select, textarea, [contenteditable], [hidden], [inert], [aria-hidden="true"]')) return false;
    if (!node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    const x = (Math.max(box.left, area.left) + Math.min(box.right, area.right)) / 2;
    const y = (Math.max(box.top, area.top) + Math.min(box.bottom, area.bottom)) / 2;
    const front = document.elementFromPoint(x, y);
    return !!front && (node.contains(front) || front.contains(node));
  }
  if (query.method === 'cards') {
    const groups = new Map<Element, Rows>();
    function url(s?: string) {
      if (!s) return '';
      try {
        const link = new URL(s, document.baseURI);
        if (/^https?:$/.test(link.protocol) && !link.username && !link.password) return link.href;
      } catch { /* Not a navigable address. */ }
      return '';
    }
    const selector = 'article,li,[role="listitem"],[itemtype$="/Product"],[data-product-id],.product,.product-card,.product-item,.goods-item,.item-card';
    const candidates = document.querySelectorAll<HTMLElement>(selector);
    if (candidates.length > 12000) return { ...result, overflow: true };
    for (const card of candidates) {
      const parent = card.parentElement;
      const rect = card.getBoundingClientRect();
      if (!parent || !visible(card, rect)) continue;
      const x = (rect.left + rect.right) / 2, y = (rect.top + rect.bottom) / 2;
      if (x < area.left || x > area.right || y < area.top || y > area.bottom) continue;
      function child<T extends HTMLElement>(css: string): T | undefined {
        return Array.from(card.querySelectorAll<T>(css)).find(el => visible(el, el.getBoundingClientRect()));
      }
      const heading = child<HTMLElement>('h1,h2,h3,h4,h5,h6,[itemprop="name"],[role="heading"],.name,.title,.product-title');
      const price = child<HTMLElement>('[itemprop="price"],[class*="price" i],.amount,[data-price]');
      const image = child<HTMLImageElement>('img');
      const link = heading?.closest('a') ?? heading?.querySelector('a') ?? card.closest('a') ?? child<HTMLAnchorElement>('a[href]');
      const name = (heading?.innerText || image?.alt || link?.innerText || '').trim().replace(/\s+/g, ' ');
      const amount = price?.innerText.trim() || card.innerText.match(/(?:[¥￥$€£]|USD|CNY|RMB)\s*\d[\d,.]*|\d[\d,.]*\s*元/i)?.[0] || '';
      const href = url(link?.href), src = url(image?.currentSrc || image?.src);
      if (!name || !amount || (!href && !src) || name.length > 250 || amount.length > 100) continue;
      if (!groups.has(parent)) groups.set(parent, []);
      groups.get(parent)!.push([name, amount, href, src]);
    }
    const cards = [...groups.values()].sort((a, b) => b.length - a.length)[0];
    if (cards?.length >= 2) result.cards = cards;
    return result;
  }
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let n = 0, scanned = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (++n > 120000) return { ...result, overflow: true };
    const parent = node.parentElement;
    const content = node.textContent;
    if (!parent || !content?.trim() || !visible(parent, parent.getBoundingClientRect())) continue;
    for (const match of content.matchAll(/\S+/gu)) {
      if (++scanned > 18000) return { ...result, overflow: true };
      range.setStart(node, match.index);
      range.setEnd(node, match.index + match[0].length);
      const { left, right, top, bottom } = range.getBoundingClientRect();
      if (right >= area.left && left <= area.right && bottom >= area.top && top <= area.bottom) {
        result.words.push({ text: match[0], left, right, top, bottom });
      }
    }
  }
  return result;
}

async function inspect(tabId: number, query?: Query) {
  const [frame] = await chrome.scripting.executeScript({
    target: { tabId }, func: readViewport, args: query ? [query] : []
  });
  if (!frame?.result || frame.result.changed) throw Error();
  if (frame.result.overflow) throw RangeError();
  return frame.result;
}

export async function snapshot(windowId: number, tabId: number) {
  async function checkActive() {
    const [tab] = await chrome.tabs.query({ active: true, windowId });
    if (tab?.id !== tabId || !/^https?:\/\//i.test(tab.url ?? '') || tab.pendingUrl) throw Error();
    return (await inspect(tabId)).view;
  }
  const me = await chrome.tabs.getCurrent();
  if (!me?.id || me.windowId !== windowId) throw Error();
  try {
    const view = await checkActive();
    const data = await chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
    if (JSON.stringify(view) !== JSON.stringify(await checkActive())) throw Error();
    return { source: { tabId, view }, data };
  } finally {
    // Do not pull focus away from another tab the user selected in the meantime.
    const [tab] = await chrome.tabs.query({ active: true, windowId });
    if (tab?.id === tabId) await chrome.tabs.update(me.id, { active: true });
  }
}

export async function extractWeb(source: Source, region: Box, image: HTMLCanvasElement, method: Query['method']) {
  const { view, tabId } = source;
  const sx = image.width / view.width, sy = image.height / view.height;
  const area = region;
  const data = await inspect(tabId, { method, view, area: {
    left: area.left / sx, top: area.top / sy, right: area.right / sx, bottom: area.bottom / sy
  } });
  return {
    cards: data.cards,
    words: data.words.map(w => ({
      text: w.text, left: w.left * sx, right: w.right * sx, top: w.top * sy, bottom: w.bottom * sy
    }))
  };
}
