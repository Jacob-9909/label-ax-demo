/** Free-layout block geometry. Positions and sizes are millimetres. */
import type { LabelElement } from './types';

type Box = Pick<LabelElement, 'x' | 'y' | 'width' | 'height'>;

const overlaps = (x: number, y: number, w: number, h: number, b: Box) =>
  x < b.x + b.width - 0.001 && b.x < x + w - 0.001 && y < b.y + b.height - 0.001 && b.y < y + h - 0.001;

/** Closest free position for a dragged block. Edges within 1.5 mm of another block or the label edge attract it. */
export function snapBlock(elements: Box[], index: number, desiredX: number, desiredY: number, width: number, height: number): { x: number; y: number } | null {
  const item = elements[index], iw = Number(item.width), ih = Number(item.height);
  if (![width, height, iw, ih, desiredX, desiredY].every(Number.isFinite) || iw <= 0 || ih <= 0 || iw > width || ih > height) return null;
  const others = elements.filter((_, i) => i !== index)
    .map(e => ({ x: Number(e.x), y: Number(e.y), width: Number(e.width), height: Number(e.height) }));
  if (others.some(e => ![e.x, e.y, e.width, e.height].every(Number.isFinite))) return null;
  const clamp = (n: number, max: number) => Math.max(0, Math.min(max, n));
  const makeAxis = (raw: number, max: number, origin: 'x' | 'y', size: 'width' | 'height') => {
    const own = origin === 'x' ? iw : ih;
    const guides = [0, max];
    for (const e of others) {
      const start = e[origin], end = start + e[size];
      guides.push(start, end, start - own, end - own);
    }
    const valid = [...new Set(guides.filter(v => v >= 0 && v <= max).map(v => Math.round(v * 10) / 10))];
    const nearest = valid.reduce((a, b) => (Math.abs(b - raw) < Math.abs(a - raw) ? b : a), valid[0]);
    const preferred = Math.abs(nearest - raw) <= 1.5 ? nearest : clamp(Math.round(raw), max);
    return { preferred, values: [...new Set([preferred, clamp(Math.round(raw), max), ...valid])] };
  };
  const xs = makeAxis(clamp(desiredX, width - iw), width - iw, 'x', 'width');
  const ys = makeAxis(clamp(desiredY, height - ih), height - ih, 'y', 'height');
  let best: { x: number; y: number } | null = null, score = Infinity;
  for (const x of xs.values) {
    for (const y of ys.values) {
      if (others.some(b => overlaps(x, y, iw, ih, b))) continue;
      const distance = (x - xs.preferred) ** 2 + (y - ys.preferred) ** 2;
      if (distance < score) { score = distance; best = { x, y }; }
    }
  }
  return best;
}

/** Move a block to another position in reading order, reusing the occupied slots; fall back to a vertical stack. */
export function reorderBlocks<T extends Box>(elements: T[], from: number, to: number, width: number, height: number): T[] | null {
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || from >= elements.length || to >= elements.length
    || !Number.isFinite(width) || !Number.isFinite(height)) return null;
  const slots = elements.map(e => ({ x: Number(e.x), y: Number(e.y) })).sort((a, b) => a.y - b.y || a.x - b.x);
  const ordered = elements.map(e => ({ ...e }));
  ordered.splice(to, 0, ordered.splice(from, 1)[0]);
  const fits = (list: T[]) => list.every((a, i) => {
    const x = Number(a.x), y = Number(a.y), w = Number(a.width), h = Number(a.height);
    return [x, y, w, h].every(Number.isFinite) && x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= width + 0.001 && y + h <= height + 0.001
      && list.every((b, j) => i === j || !overlaps(x, y, w, h, { x: Number(b.x), y: Number(b.y), width: Number(b.width), height: Number(b.height) }));
  });
  ordered.forEach((e, i) => Object.assign(e, slots[i]));
  if (fits(ordered)) return ordered;
  let y = 3;
  for (const e of ordered) {
    e.x = 3;
    e.y = Math.round(y * 10) / 10;
    e.width = width - 6;
    y += Number(e.height);
  }
  return fits(ordered) ? ordered : null;
}
