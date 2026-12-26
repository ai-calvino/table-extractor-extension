import { bounds, inside, linesOf, maxWords, type Box, type Word } from './grid.ts';

// Edges of long horizontal and vertical rules, in the detection bitmap's pixels.
interface Rule { at: number; start: number; end: number }

function rules(light: Uint8Array, length: number, count: number, horizontal: boolean) {
  const along = horizontal ? 1 : count, across = horizontal ? length : 1;
  const minimum = Math.max(horizontal ? 38 : 24, Math.min(90, Math.round(length * .055)));
  const result: Rule[] = [];
  for (let at = 1; at < count; at++) {
    let start = -1, end = -1, hits = 0;
    for (let i = 0, p = at * across; i < length; i++, p += along) {
      // Use contrast across a rule, not a fixed ink colour. Adjacent cells,
      // antialiased intersections and a dark theme need the same treatment.
      if (Math.abs(light[p] - light[p - across]) >= 17) {
        if (start < 0) start = i;
        end = i;
        hits++;
      }
      if (start < 0 || (i < length - 1 && i - end < 4)) continue;
      if (end - start + 1 >= minimum && hits >= .78 * (end - start + 1)) {
        result.push({ at, start, end });
        if (result.length > 1500) return []; // Avoid quadratic work on textures.
      }
      start = -1;
      hits = 0;
    }
  }
  return result;
}

function ordered(boxes: Box[]) {
  if (boxes.length > 12) return []; // Let the user select a smaller area, never truncate.
  return boxes.sort((a, b) => a.top - b.top || a.left - b.left);
}

function distinct(values: number[]) {
  let last = -Infinity, n = 0;
  for (const v of values.sort((a, b) => a - b)) if (v - last > 6) { last = v; n++; }
  return n;
}

function edges(rules: Rule[], across: Rule[]): [number, number] | undefined {
  const positions = rules.map(r => r.at);
  if (distinct(positions) < 3) return;
  // In an open grid the outermost row or column has no closing rule.
  // Include its extent only if the typical perpendicular stroke reaches it.
  const median = (key: 'start'|'end') => across.map(r => r[key]).sort((a,b) => a-b)[Math.floor(across.length/2)];
  return [Math.min(positions[0], median('start')), Math.max(positions.at(-1)!, median('end'))];
}

// Find connected grids, not just a bounding box around every long line on
// the page. A rectangle around a picture or a horizontal divider is not a table.
function grids(light: Uint8Array, width: number, height: number): Box[] {
  const rows = rules(light, width, height, true);
  const cols = rules(light, height, width, false);
  const parent = Array.from({ length: rows.length + cols.length }, (_, i) => i);
  function root(i: number): number {
    while (i !== parent[i]) { parent[i] = parent[parent[i]]; i = parent[i]; }
    return i;
  }
  const crosses = (r: Rule, c: Rule) => c.at >= r.start - 4 && c.at <= r.end + 4 &&
    r.at >= c.start - 4 && r.at <= c.end + 4;
  // Require each participating stroke to cross two distinct perpendicular
  // rules. A stray line touching one border must not grow the crop to the page.
  const supported = (rule: Rule, others: Rule[]) => {
    let first: number | undefined;
    for (const other of others) if (crosses(rule, other)) {
      first ??= other.at;
      if (other.at - first > 6) return true;
    }
    return false;
  };
  const validRows = rows.map(r => supported(r, cols));
  const validCols = cols.map(c => supported(c, rows));
  for (let i = 0; i < rows.length; i++) if (validRows[i]) {
    for (let j = 0; j < cols.length; j++) if (validCols[j] && crosses(rows[i], cols[j])) {
      parent[root(rows.length + j)] = root(i);
    }
  }
  const groups = new Map<number, { cols: Rule[]; rows: Rule[] }>();
  for (let i = 0; i < parent.length; i++) {
    const id = root(i);
    const group = groups.get(id) ?? { cols: [], rows: [] };
    if (i < rows.length) group.rows.push(rows[i]);
    else group.cols.push(cols[i - rows.length]);
    groups.set(id, group);
  }
  const boxes: Box[] = [];
  for (const { cols, rows } of groups.values()) {
    if (rows.length < 3 || cols.length < 3) continue;
    const xs = edges(cols, rows), ys = edges(rows, cols);
    if (!xs || !ys) continue;
    const [x, right] = xs, [y, bottom] = ys;
    if (right - x < 36 || bottom - y < 22) continue;
    boxes.push({ left: Math.max(0, x - 6), top: Math.max(0, y - 6),
      right: Math.min(width, right + 6), bottom: Math.min(height, bottom + 6) });
  }
  return boxes;
}

// For borderless screenshots, locate bands of ink first. A continuous gutter
// between the fields on adjacent lines is stronger evidence than word spacing.
// Suppress grids we have already found, so the same table is never read twice.
function inkLines(light: Uint8Array, width: number, height: number, skip: Box[]) {
  const ink = new Uint8Array(light.length);
  for (let y = 1; y < height; y++) {
    for (let x = 1, p = y * width + 1; x < width; x++, p++) {
      if (Math.abs(light[p] - light[p - 1]) >= 32 || Math.abs(light[p] - light[p - width]) >= 32) ink[p] = 1;
    }
  }
  for (const box of skip) {
    for (let y = box.top; y < box.bottom; y++) ink.fill(0, y * width + box.left, y * width + box.right);
  }
  const rows = new Uint16Array(height);
  for (let y = 0, p = 0; y < height; y++) {
    for (let x = 0; x < width; x++, p++) rows[y] += ink[p];
  }
  const lines: Box[][] = [], active = new Uint8Array(width);
  for (let y = 0; y < height;) {
    if (rows[y++] < 5) continue;
    const top = y - 1;
    while (y < height && rows[y] >= 5) y++;
    const bottom = y, size = bottom - top;
    if (size < 7 || size > Math.min(130, height / 4)) continue;
    active.fill(0);
    for (let row = top; row < bottom; row++) {
      for (let x = 0; x < width; x++) active[x] |= ink[row * width + x];
    }
    const line: Box[] = [];
    let left = -1, right = -1;
    for (let x = 0; x < width; x++) {
      if (active[x]) {
        if (left < 0) left = x;
        right = x + 1;
      }
      if (left >= 0 && (x === width - 1 || x - right > .7 * size)) {
        if (right - left >= .28 * size) line.push({left, right, top, bottom});
        left = -1;
      }
    }
    if (line.length) lines.push(line);
  }
  return lines;
}

export function visualTables(pixels: Uint8ClampedArray | Uint8Array, width: number, height: number): Box[] {
  if (width < 40 || height < 26 || pixels.length !== width * height * 4) return [];
  const light = new Uint8Array(width * height);
  for (let i = 0, p = 0; i < light.length; i++, p += 4) {
    light[i] = (pixels[p] + 2 * pixels[p + 1] + pixels[p + 2]) >> 2;
  }
  const ruled = grids(light, width, height);
  if (ruled.length >= 12) return ordered(ruled);
  const lines = inkLines(light, width, height, ruled);
  const extra = bands(lines, bounds(width, height), true).filter(b => !ruled.some(r =>
    r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top));
  return ordered(ruled.concat(extra));
}

// PDF and word-based OCR can split a sentence into dozens of boxes. Join
// ordinary word spaces before testing for recurring column boundaries.
function fields(line: Box[], unit: number) {
  const groups: Box[] = [];
  for (const w of line) {
    const last = groups.at(-1);
    if (last && w.left - last.right < .85 * unit) {
      last.right = Math.max(last.right, w.right);
      last.top = Math.min(last.top, w.top);
      last.bottom = Math.max(last.bottom, w.bottom);
    } else groups.push({ left:w.left, right:w.right, top:w.top, bottom:w.bottom });
  }
  return groups;
}

function aligned(a: Box[], b: Box[], unit: number) {
  let count = 0, next = 0;
  for (const w of a) {
    while (next < b.length && b[next].right < w.left - unit) next++;
    for (let j = next; j < b.length && b[j].left <= w.right + unit; j++) {
      const v = b[j];
      // Left aligned labels, centred headings and right aligned amounts.
      if (Math.min(Math.abs(w.left - v.left), Math.abs(w.right - v.right),
        Math.abs(w.left + w.right - v.left - v.right) / 2) > unit * .75) continue;
      next = j + 1;
      if (++count >= 2) return true;
      break;
    }
  }
  return false;
}

// Menus can share the row baselines of a borderless table. Only trim a
// detached outer field if its list continues on both sides of the table.
function tableFields(lines: Box[][], start: number, end: number, unit: number) {
  let rows = lines.slice(start, end);
  for (const left of [true, false]) {
    const outer = (line: Box[]) => left ? line[0] : line.at(-1)!;
    const edge = (box: Box) => left ? box.left : box.right;
    const x = edge(outer(rows[0]));
    const same = (line: Box[]) => Math.abs(edge(outer(line)) - x) <= unit * .6;
    if (!rows.every(row => row.length >= 3 && same(row) && (left ?
      row[1].left - row[0].right : row.at(-1)!.left - row.at(-2)!.right) >= 3 * unit)) continue;
    const continuation = (i: number, next: number) => {
      const line = lines[i];
      if (line?.length !== 1 || !same(line)) return false;
      const neighbor = outer(lines[next]);
      return Math.abs(line[0].top - neighbor.top) <= 3.5 * unit;
    };
    if (continuation(start-1, start) && continuation(end, end-1) &&
        (continuation(start-2, start-1) || continuation(end+1, end))) {
      rows = rows.map(row => left ? row.slice(1) : row.slice(0,-1));
    }
  }
  return rows;
}

// Borderless tables have no stroke to crop before OCR. Keep consecutive rows
// with recurring columns and stop at a title, paragraph or large vertical gap.
export function alignedTables(words: Word[], area: Box): Box[] {
  if (words.length > maxWords) throw RangeError();
  return bands(linesOf(words.filter(w => inside(area, w))), area, false);
}

function bands(text: Box[][], area: Box, pixels: boolean): Box[] {
  if (text.length < 2) return [];
  const heights = text.flat().map(w => w.bottom - w.top).sort((a, b) => a - b);
  const unit = heights[Math.floor(heights.length / 2)];
  const lines = text.map(line => fields(line, unit));
  const boxes: Box[] = [];
  let start = 0;
  for (let i = 1; i <= lines.length; i++) {
    const a = lines[i - 1], b = lines[i];
    if (b && a.length > 1 && b.length > 1 && b[0].top - a[0].bottom <= 3 * unit && aligned(a, b, unit)) continue;
    const first = start;
    start = i;
    if (i - first < 2) continue;
    const rows = tableFields(lines, first, i, unit);
    // A navigation bar and a heading can align by accident. Uncertain
    // regions get a second chance using actual word boxes after OCR.
    if (pixels && (rows.filter(row => row.length >= 3).length < 3 ||
        rows.some(row => Math.abs(row[0].bottom - row[0].top - unit) > .55 * unit))) continue;
    const group = rows.flat();
    const margin = pixels ? Math.min(13, Math.round((group[0].bottom - group[0].top) * .4)) : 0;
    const pad = Math.round(unit * .3) + margin;
    boxes.push({
      left: Math.max(area.left, Math.floor(Math.min(...group.map(w => w.left)) - pad)),
      top: Math.max(area.top, Math.floor(Math.min(...group.map(w => w.top)) - pad)),
      right: Math.min(area.right, Math.ceil(Math.max(...group.map(w => w.right)) + pad)),
      bottom: Math.min(area.bottom, Math.ceil(Math.max(...group.map(w => w.bottom)) + pad))
    });
  }
  return ordered(boxes);
}
