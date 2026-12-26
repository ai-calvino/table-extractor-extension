import type { Rows, Span } from '../src/model.ts';

export interface Box { left: number; top: number; right: number; bottom: number }
export interface Word extends Box { text: string; confidence?: number }
export type Mark = [row: number, column: number];
export type Locations = (Box | undefined)[][];
export interface Sheet { rows: Rows; warnings: Mark[]; cuts: number[]; locations: Locations }
export const maxCells = 6000;
export const maxColumns = 60;
export const maxWords = 18000;

export function bounds(width: number, height: number): Box {
  return { left: 0, top: 0, right: width, bottom: height };
}

export function inside(box: Box, word: Box) {
  const x = (word.left + word.right) / 2, y = (word.top + word.bottom) / 2;
  return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
}

export function linesOf(words: Word[]) {
  const lines: Word[][] = [];
  const sorted = words.filter(w => w.text.trim() && w.bottom > w.top && w.right >= w.left)
    .sort((a, b) => (a.top + a.bottom) - (b.top + b.bottom));
  let baseline = -Infinity, height = 0;
  for (const word of sorted) {
    const y = (word.top + word.bottom) / 2;
    const h = word.bottom - word.top;
    // A single superscript or a tall drop cap must not join neighboring rows.
    if (y - baseline > Math.max(height * .48, Math.min(h, height * 1.5) * .45)) {
      lines.push([]);
      baseline = y;
      height = h;
    }
    const line = lines.at(-1)!;
    line.push(word);
    baseline += (y - baseline) / line.length;
    height += (h - height) / line.length;
  }
  return lines.map(line => line.sort((a, b) => a.left - b.left));
}

// Look for repeated vertical whitespace. A row can vote for more than one
// separator when an intermediate cell is blank. Long titles crossing a gap
// count against the split but cannot erase a well-supported column.
function inferCuts(lines: Word[][], unit: number) {
  const events = new Map<number, [number, number]>();
  function event(x: number, gaps: number, occupied: number) {
    const value = events.get(x) ?? [0, 0];
    events.set(x, [value[0] + gaps, value[1] + occupied]);
  }
  for (const line of lines) {
    let end = line[0].right;
    event(line[0].left, 0, 1);
    for (const word of line.slice(1)) {
      if (word.left - end >= .85 * unit) {
        event(end, 1, -1);
        event(word.left, -1, 1);
      }
      end = Math.max(end, word.right);
    }
    event(end, 0, -1);
  }
  const cuts: number[] = [];
  let gaps = 0, occupied = 0, from: number | undefined;
  const threshold = Math.max(1, Math.ceil(lines.length * .38));
  for (const [x, [g, o]] of [...events].sort((a, b) => a[0] - b[0])) {
    gaps += g;
    occupied += o;
    if (gaps >= threshold && gaps > occupied * 2) {
      from ??= x;
    } else if (from !== undefined) {
      if (x - from >= .22 * unit) cuts.push((from + x) / 2);
      from = undefined;
    }
  }
  return cuts;
}

function needsSpace(before: Word, after: Word, height: number) {
  if (/\p{Script=Han}$/u.test(before.text) && /^\p{Script=Han}/u.test(after.text)) return false;
  return after.left - before.right > height * .1;
}

export function layout(words: Word[], area: Box, separators: number[] = []): Sheet {
  if (words.length > maxWords) throw RangeError();
  const visible = words.filter(w => inside(area, w));
  const lines = linesOf(visible);
  if (!lines.length) return { rows: [], warnings: [], cuts: [], locations: [] };
  const heights = lines.flat().map(w => w.bottom - w.top).sort((a, b) => a - b);
  const unit = heights[Math.floor(heights.length / 2)];
  const cuts = separators.length
    ? [...new Set(separators)].filter(x => x > area.left && x < area.right).sort((a, b) => a - b)
    : inferCuts(lines, unit);
  if (cuts.length >= maxColumns || (cuts.length + 1) * lines.length > maxCells) throw RangeError();
  const warnings: Mark[] = [];
  const locations: Locations = [];
  const rows = lines.map((line, r) => {
    const row = Array<string>(cuts.length + 1).fill('');
    const boxes = Array<Box | undefined>(row.length);
    locations.push(boxes);
    const uncertain = new Set<number>();
    let prev: Word | undefined;
    for (const word of line) {
      const index = cuts.findIndex(x => (word.left + word.right) / 2 < x);
      const column = index < 0 ? cuts.length : index;
      const space = row[column] && prev && needsSpace(prev, word, unit);
      row[column] += (space ? ' ' : '') + word.text.trim();
      const box = boxes[column] ?? word;
      boxes[column] = {
        left: Math.min(box.left, word.left), right: Math.max(box.right, word.right),
        top: Math.min(box.top, word.top), bottom: Math.max(box.bottom, word.bottom)
      };
      if ((word.confidence ?? 100) < 70) uncertain.add(column);
      prev = word;
    }
    for (const c of uncertain) warnings.push([r, c]);
    return row;
  });
  return { rows, warnings, cuts, locations };
}

export interface GridData { rows: Rows; merges: Span[] }

// Only remove a repeated header when every row interrupted by a vertical
// span also matches. Never slice through the middle of a merged cell.
export function joinPages(before: GridData, after: GridData, headers: boolean): GridData | null {
  if (!after.rows.length) return before;
  if (!before.rows.length) return after;
  if (before.rows[0].length !== after.rows[0].length) return null;
  let skip = headers ? 1 : 0;
  if (headers) {
    for (const [r, , h] of [...before.merges, ...after.merges].sort((a, b) => a[0] - b[0])) {
      if (r < skip) skip = Math.max(skip, r + h);
    }
    const spans = (data: GridData) => JSON.stringify(data.merges.filter(([r]) => r < skip));
    if (spans(before) !== spans(after) || before.rows.length < skip || after.rows.length < skip ||
        before.rows.slice(0, skip).some((row, r) => row.some((v, c) => v.trim() !== after.rows[r][c].trim()))) skip = 0;
  }
  const rows = before.rows.concat(after.rows.slice(skip));
  if (rows.length * rows[0].length > maxCells) throw RangeError();
  const merges = before.merges.concat(after.merges.filter(([r]) => r >= skip)
    .map(([r, c, h, w]): Span => [before.rows.length + r - skip, c, h, w]));
  return { rows, merges };
}

export function combine(before: Rows, after: Rows, headers: boolean) {
  return joinPages({ rows: before, merges: [] }, { rows: after, merges: [] }, headers)?.rows ?? null;
}

export function columnName(n: number) {
  let result = '';
  for (let i = n + 1; i > 0; i = Math.floor((i - 1) / 26)) result = String.fromCharCode(65 + (i - 1) % 26) + result;
  return result;
}
