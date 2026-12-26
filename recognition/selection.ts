import { byId as $ } from '../src/dom.ts';
import { bounds, maxColumns, type Box } from './grid.ts';
import { label } from './labels.ts';

interface Point { x: number; y: number }

export function selection() {
  const stage = $('stage'), box = $('box'), lines = $('lines');
  const picker = $<HTMLSelectElement>('region');
  let regions: Box[] = [];
  let choice = 'auto';
  let area: Box = bounds(1, 1);
  let canvas: HTMLCanvasElement | undefined;
  let origin: Point | undefined;
  let splits: number[] = [], guides: number[] = [];
  let dividing = false, products = false;
  let customHint: string | undefined;
  function point(event: PointerEvent): Point {
    const rect = stage.getBoundingClientRect();
    const x = Math.max(0, Math.min((event.clientX - rect.left) / rect.width, 1));
    const y = Math.max(0, Math.min((event.clientY - rect.top) / rect.height, 1));
    return { x: Math.round(x * canvas!.width), y: Math.round(y * canvas!.height) };
  }
  function paint(region = area) {
    if (!canvas) return;
    const { width, height } = canvas;
    const { left, right, top, bottom } = region;
    const x = (n: number) => n / width * 100 + '%';
    const y = (n: number) => n / height * 100 + '%';
    box.hidden = left === 0 && top === 0 && right === width && bottom === height;
    Object.assign(box.style, { left: x(left), top: y(top), width: x(right - left), height: y(bottom - top) });
    lines.replaceChildren();
    lines.classList.toggle('auto', !splits.length);
    if (dividing && !origin) {
      for (const cut of splits.length ? splits : guides) {
        const line = document.createElement('i');
        Object.assign(line.style, { left: x(cut), top: y(top), height: y(bottom - top) });
        lines.append(line);
      }
    }
  }
  function mode(divide: boolean) {
    dividing = divide && !products && !customHint;
    stage.classList.toggle('splitting', dividing);
    $('area').setAttribute('aria-pressed', String(!dividing));
    $('split').setAttribute('aria-pressed', String(dividing));
    $('split').hidden = products || !!customHint;
    $('hint').textContent = customHint ?? label(products ? 'cardsHint' : dividing ? 'splitHint' : 'areaHint');
    $('zoom').textContent = label(stage.classList.contains('zoom') ? 'fit' : 'zoom');
    paint();
  }
  function options() {
    const first = regions[0];
    picker.hidden = !first || (regions.length === 1 && first.left === 0 && first.top === 0 &&
      first.right === canvas?.width && first.bottom === canvas.height);
    if (picker.hidden) return;
    const items = regions.map((_, i) => new Option(label('regionNumber', i + 1, regions.length), String(i)));
    items.push(new Option(label('entire'), 'full'));
    if (choice === 'custom') items.push(new Option(label('customArea'), 'custom'));
    picker.replaceChildren(...items);
    picker.value = choice;
  }
  function choose(value: string) {
    choice = value;
    if (canvas) area = regions[Number(value)] ?? bounds(canvas.width, canvas.height);
    origin = undefined;
    splits = [];
    guides = [];
    $('reference').hidden = true;
    options();
    mode(false);
  }
  function locate(boxes: Box[]) {
    regions = boxes;
    choose(regions.length ? '0' : 'auto');
  }
  stage.onpointerdown = event => {
    if (!canvas || !event.isPrimary || event.button !== 0) return;
    const start = point(event);
    if (dividing) {
      if (start.x <= area.left || start.x >= area.right || start.y < area.top || start.y > area.bottom) return;
      const tolerance = canvas.width * 6 / stage.clientWidth;
      if (!splits.length) splits = [...guides];
      guides = [];
      const index = splits.findIndex(x => Math.abs(x - start.x) < tolerance);
      if (index >= 0) splits.splice(index, 1);
      else if (splits.length < maxColumns - 1) splits.push(start.x);
      if (choice === 'auto') choice = 'full';
      paint();
      return;
    }
    origin = start;
    stage.setPointerCapture(event.pointerId);
  };
  function rectangle(end: Point) {
    return {
      left: Math.min(origin!.x, end.x), top: Math.min(origin!.y, end.y),
      right: Math.max(origin!.x, end.x), bottom: Math.max(origin!.y, end.y)
    };
  }
  stage.onpointermove = event => {
    if (origin && event.isPrimary) paint(rectangle(point(event)));
  };
  stage.onpointerup = event => {
    if (!origin || !event.isPrimary) return;
    const next = rectangle(point(event));
    origin = undefined;
    if (next.right - next.left >= 8 && next.bottom - next.top >= 8) {
      area = next;
      guides = [];
      splits = [];
      choice = 'custom';
      $('reference').hidden = true;
      options();
    }
    paint();
  };
  stage.onpointercancel = () => { origin = undefined; paint(); };
  $('area').onclick = () => mode(false);
  $('split').onclick = () => mode(true);
  $('reset').onclick = () => choose('full');
  picker.onchange = () => choose(picker.value);
  $('zoom').onclick = () => { stage.classList.toggle('zoom'); mode(dividing); };
  return {
    area: () => area, cuts: () => [...splits],
    locate, auto: () => choice === 'auto',
    guide(cuts: number[]) { guides = cuts; paint(); },
    highlight(cell?: Box) {
      const reference = $('reference');
      reference.hidden = !cell || !canvas;
      if (!cell || !canvas) return;
      Object.assign(reference.style, {
        left: cell.left / canvas.width * 100 + '%', top: cell.top / canvas.height * 100 + '%',
        width: (cell.right - cell.left) / canvas.width * 100 + '%',
        height: (cell.bottom - cell.top) / canvas.height * 100 + '%'
      });
    },
    configure(cards: boolean, hint?: string) { products = cards; customHint = hint; options(); mode(dividing); },
    mount(image: HTMLCanvasElement, carry: boolean, boxes: Box[]) {
      const keep = carry && canvas?.width === image.width && canvas.height === image.height &&
        (choice === 'custom' || choice === 'full' || splits.length > 0);
      canvas?.remove();
      $('reference').hidden = true;
      canvas = image;
      stage.prepend(canvas);
      guides = [];
      if (!keep) {
        stage.classList.remove('zoom');
        locate(boxes);
      } else {
        regions = boxes;
        if (choice !== 'full') choice = 'custom';
        options();
      }
      mode(false);
    }
  };
}
