import type { Span } from '../../src/model.ts';
import { inside, layout, maxCells, maxColumns, maxWords, type Box, type Mark, type Sheet, type Word } from '../grid.ts';
import { alignedTables } from '../regions.ts';

export interface Structure {
  score: number;
  tokens: string[];
  boxes: Box[];
}
export interface Reading {
  words: Word[];
  structure?: Structure;
}
export interface StructuredSheet extends Sheet {
  merges: Span[];
  route: 'table' | 'positions' | 'manual';
}

interface Cell {
  r: number;
  c: number;
  height: number;
  width: number;
  box: Box;
  content: Word[];
}

function isBox(b: Box) {
  return Number.isFinite(b.left + b.right + b.top + b.bottom) && b.left < b.right && b.top < b.bottom;
}

// SLANet sometimes splits an opening tag across several tokens. Recognize the
// exact table grammar without sending predicted markup through an HTML parser.
function decode(structure: Structure) {
  const { boxes, tokens, score } = structure;
  if (!Number.isFinite(score) || score < .72 || boxes.length < 2 || boxes.length > maxCells ||
      tokens.length > 5000 || tokens.some(token => token.length > 64)) return;
  const markup = tokens.join('').replace(/<\/?(?:thead|tbody|tfoot)>/g, '');
  const token = /<tr>|<\/tr>|<td((?: (?:rowspan|colspan)="\d{1,2}"){0,2})><\/td>/gy;
  const cells: Cell[] = [], taken: boolean[][] = [];
  let r = -1, c = 0, width = 0, rowOpen = false, offset = 0;
  while (offset < markup.length) {
    const item = token.exec(markup);
    if (!item) return;
    offset = token.lastIndex;
    if (item[0] === '<tr>') {
      if (rowOpen || ++r >= maxCells) return;
      rowOpen = true;
      c = 0;
      continue;
    }
    if (!rowOpen) return;
    if (item[0] === '</tr>') {
      rowOpen = false;
      if (!taken[r]?.length) return;
      continue;
    }
    const attrs = item[1];
    const h = Number(attrs.match(/rowspan="(\d+)"/)?.[1] ?? 1);
    const w = Number(attrs.match(/colspan="(\d+)"/)?.[1] ?? 1);
    if (h < 1 || w < 1 || h > 20 || w > 20 || /(\w+)span=.*\1span=/.test(attrs)) return;
    while (taken[r]?.[c]) c++;
    width = Math.max(width, c + w);
    if (width > maxColumns || (r + h) * width > maxCells) return;
    for (let i = r; i < r + h; i++) {
      const row = taken[i] ??= [];
      for (let j = c; j < c + w; j++) {
        if (row[j]) return;
        row[j] = true;
      }
    }
    const box = boxes[cells.length];
    if (!box || !isBox(box)) return;
    cells.push({ r, c, height: h, width: w, box, content: [] });
    c += w;
  }
  if (rowOpen || r < 1 || width < 2 || cells.length !== boxes.length || taken.length !== r + 1 ||
      taken.some(row => row.length !== width || row.filter(Boolean).length !== width)) return;
  return { cells, width, height: taken.length };
}

function match(word: Word, cells: Cell[]) {
  const cx = (word.left + word.right) / 2, cy = (word.top + word.bottom) / 2;
  const size = (word.right - word.left) * (word.bottom - word.top);
  let best: Cell | undefined, score = 0;
  for (const cell of cells) {
    const b = cell.box;
    const w = Math.min(b.right, word.right) - Math.max(b.left, word.left);
    const h = Math.min(b.bottom, word.bottom) - Math.max(b.top, word.top);
    if (w <= 0 || h <= 0) continue;
    const fraction = w * h / size;
    const center = inside(b, word);
    if (!center && fraction < .45) continue;
    const dx = (2 * cx - b.left - b.right) / (b.right - b.left);
    const dy = (2 * cy - b.top - b.bottom) / (b.bottom - b.top);
    const quality = fraction + Number(center) + .25 / (1 + dx * dx + dy * dy);
    if (quality > score) { best = cell; score = quality; }
  }
  return best;
}

function joinText(words: Word[]) {
  const lines: Word[][] = [];
  for (const word of words.sort((a, b) => a.top - b.top)) {
    const last = lines.at(-1);
    if (!last || word.top > last[0].top + (last[0].bottom - last[0].top) * .55) lines.push([word]);
    else last.push(word);
  }
  return lines.map(line => line.sort((a, b) => a.left - b.left).map(w => w.text.trim())
    .join(' ').replace(/(?<=\p{Script=Han}) (?=\p{Script=Han})/gu, '')).join('\n');
}

function fromStructure(structure: Structure, words: Word[], area: Box): StructuredSheet | undefined {
  const model = decode(structure);
  if (!model || words.length < 2 || words.length > 2000) return;
  const { cells, width, height } = model;
  // Any unmatched reading invalidates this reconstruction. Preserve the entire
  // set of readings in the positional fallback, including orphaned headers.
  for (const word of words) {
    const cell = match(word, cells);
    if (!cell) return;
    cell.content.push(word);
  }
  const filled = cells.filter(cell => cell.content.length);
  if (filled.length < Math.min(words.length * .5, cells.length * .45) ||
      new Set(filled.map(c => c.r)).size < 2 || new Set(filled.map(c => c.c)).size < 2) return;
  const rows = Array.from({ length: height }, () => Array<string>(width).fill(''));
  const locations = Array.from({ length: height }, () => Array<Box | undefined>(width));
  const warnings: Mark[] = [], merges: Span[] = [];
  const ends = Array.from({ length: width - 1 }, () => [] as number[]);
  for (const cell of cells) {
    const { r, c, content, height: h, width: w } = cell;
    if (h > 1 || w > 1) merges.push([r, c, h, w]);
    if (c + w < width) ends[c + w - 1].push(cell.box.right);
    if (!content.length) continue;
    rows[r][c] = joinText(content);
    if (content.some(word => (word.confidence ?? 100) < 90)) warnings.push([r, c]);
    locations[r][c] = {
      left: Math.min(...content.map(x => x.left)), top: Math.min(...content.map(x => x.top)),
      right: Math.max(...content.map(x => x.right)), bottom: Math.max(...content.map(x => x.bottom))
    };
  }
  const cuts = ends.filter(x => x.length).map(xs => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)])
    .filter(x => x > area.left && x < area.right);
  return { rows, locations, warnings, merges, cuts, route: 'table' };
}

export function reconstruct(reading: Reading, area: Box, cuts: number[] = []): StructuredSheet {
  if (reading.words.length > maxWords) throw RangeError();
  const words = reading.words.filter(w => w.text.trim() && isBox(w) && inside(area, w));
  if (reading.structure && !cuts.length) {
    const model = fromStructure(reading.structure, words, area);
    if (model) return model;
  }
  return { ...layout(words, area, cuts), merges: [], route: cuts.length ? 'manual' : 'positions' };
}

// Only for an automatic full-page read with no visible grid. Never apply a
// whole-page structure prediction to a subset of its words.
export function textRegions(reading: Reading, area: Box): Box[] {
  if (reading.words.length > maxWords) throw RangeError();
  const regions = alignedTables(reading.words, area);
  if (regions.length === 1 && reading.words.every(w => inside(regions[0], w))) return [area];
  // A valid SLANet grid may still enclose titles and footnotes as sparse
  // rows. Prefer the aligned text band when it excludes unrelated words.
  if (!regions.length && reading.structure) {
    const sheet = fromStructure(reading.structure, reading.words, area);
    if (sheet && sheet.rows.filter(row => row.filter(Boolean).length >= 2).length >= 2) return [area];
  }
  return regions;
}
