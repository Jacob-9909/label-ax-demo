/**
 * Pure template-studio logic: the draft shape, defaults, sample text, free-block geometry checks,
 * grid hit-testing and the undo history. Ported from the legacy app.js / studio.js.
 */
import { snapBlock } from '@/lib/geometry';
import { createGrid, gridBoundarySegments, scaleGridAxis, type Axis } from '@/lib/grid';
import type { CellKey, FieldKey, GridCell, LabelElement, LabelGrid, Layout, Product, Template } from '@/lib/types';
import { isInteger, PRODUCT_KEYS, TEMPLATE_FIELD_NAMES } from '@/features/workspace/products';

export type Mode = 'grid' | 'free';
/** Inputs keep what the user typed, so free-layout numbers can be strings until saved. */
export type Num = number | string;

export interface DraftElement extends Omit<LabelElement, 'x' | 'y' | 'width' | 'height'> {
  x: Num;
  y: Num;
  width: Num;
  height: Num;
}

export interface TemplateDraft {
  vendor: string;
  name: string;
  width: Num;
  height: Num;
  font_size: Num;
  elements: DraftElement[];
  grid: LabelGrid;
}

export interface StudioHistory {
  past: string[];
  future: string[];
}

export interface StudioState {
  draft: TemplateDraft;
  mode: Mode;
  gridSelection: number[];
  freeSelection: number[];
  /** The saved template being edited, or null for a new or copied draft. */
  editing: Template | null;
  dirty: boolean;
  /** Block positions before the last 세로 정렬 or reorder, for 정렬 되돌리기. */
  previousBlocks: DraftElement[] | null;
  history: StudioHistory;
}

export const MM_PX = 96 / 25.4;
export const PT_MM = 25.4 / 72;
export const ZOOM_STEPS = [25, 50, 75, 100, 125, 150, 200, 300, 400, 600, 800];
export const MAX_BLOCKS = 20;

export const FIELD_PREFIXES: Partial<Record<CellKey, string>> = {
  name: '', sku: 'SKU: ', price_krw: '', spec: '규격: ', origin: '원산지: ', age: '연령: ', kc: 'KC: ', caution: '주의: ', label_copy: '', static: '',
};

export const FIELD_ENTRIES = Object.entries(TEMPLATE_FIELD_NAMES) as [FieldKey, string][];

export const round1 = (n: number) => Math.round(n * 10) / 10;
/** A positive number, or the fallback while an input is empty or invalid. */
export const num = (value: unknown, fallback: number) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

export const fieldName = (key: CellKey) => (key === 'empty' ? '빈 셀' : TEMPLATE_FIELD_NAMES[key] || key);

export function defaultElements(width = 90, height = 52): LabelElement[] {
  if (width <= 8 || height < 13) return [{ key: 'name', label: '', text: '', x: 0, y: 0, width, height, align: 'left' }];
  const fields: [FieldKey, string][] = [['name', ''], ['spec', '규격: '], ['origin', '원산지: '], ['age', '연령: '], ['caution', '주의: '], ['price_krw', ''], ['sku', 'SKU: ']];
  const h = Math.floor((height - 6) / fields.length * 10) / 10;
  return fields.map(([key, label], i) => ({ key, label, text: '', x: 4, y: Math.round((3 + i * h) * 10) / 10, width: Math.max(1, width - 8), height: h, align: 'left' }));
}

export const emptyTemplate = (): TemplateDraft => ({
  vendor: '', name: '', width: 90, height: 52, font_size: 9, elements: defaultElements(), grid: createGrid(90, 52),
});

/** Change what a cell or block shows, carrying the matching prefix ("원산지: ") over. Mutates `slot`. */
export function applyFieldKey(slot: GridCell | DraftElement, key: CellKey) {
  const old = slot.key;
  (slot as GridCell).key = key;
  if (key === 'empty') {
    Object.assign(slot, { label: '', text: '' });
    if ('font_size' in slot) slot.font_size = null;
    return;
  }
  if (!slot.label || slot.label === FIELD_PREFIXES[old]) slot.label = FIELD_PREFIXES[key] ?? '';
  if (key === 'static' && !slot.text) slot.text = '고정 문구';
}

/** The product shown on the canvas: the chosen row, or `{상품명}` placeholders when there are no products. */
export function sampleRow(rows: Product[], index: number): Record<string, unknown> {
  return rows[index] ?? Object.fromEntries(FIELD_ENTRIES.filter(([key]) => key !== 'static').map(([key, label]) => [key, `{${label}}`]));
}

export interface SampleContext {
  row: Record<string, unknown>;
  /** Show `{항목 이름}` instead of the sample value. */
  fieldNames: boolean;
}

export function slotSampleValue(slot: { key: CellKey; text: string }, ctx: SampleContext) {
  if (slot.key === 'static') return slot.text;
  if (ctx.fieldNames) return `{${fieldName(slot.key)}}`;
  const value = String(ctx.row[slot.key] ?? '');
  if (slot.key === 'price_krw' && isInteger(value)) return Number(value).toLocaleString() + '원';
  return value || `{${fieldName(slot.key)}}`;
}

export function gridCellText(cell: GridCell, ctx: SampleContext) {
  if (cell.key === 'empty') return '빈 셀';
  return cell.label + slotSampleValue(cell, ctx);
}

/** Labels per A4 sheet (190 × 277 mm printable, 3 mm gaps). */
export function sheetCapacity(w: number, h: number) {
  const columns = Math.floor((190 + 3) / (w + 3)), lines = Math.floor((277 + 3) / (h + 3));
  return { columns: Math.max(0, columns), lines: Math.max(0, lines) };
}

export function draftLayout(draft: TemplateDraft, mode: Mode): Layout {
  return {
    width: Number(draft.width), height: Number(draft.height), font_size: Number(draft.font_size),
    ...(mode === 'grid'
      ? { grid: draft.grid }
      : { elements: draft.elements.map(e => ({ ...e, x: Number(e.x), y: Number(e.y), width: Number(e.width), height: Number(e.height) })) }),
  };
}

const overlap = (a: number[], b: number[]) =>
  a[0] < b[0] + b[2] - 0.001 && b[0] < a[0] + a[2] - 0.001 && a[1] < b[1] + b[3] - 0.001 && b[1] < a[1] + a[3] - 0.001;

/** Indices of free blocks that overlap another block or leave the label. The server rejects these on save. */
export function freeConflicts(draft: TemplateDraft) {
  const w = Number(draft.width), h = Number(draft.height), bad = new Set<number>();
  const list = draft.elements.map(e => [Number(e.x), Number(e.y), Number(e.width), Number(e.height)]);
  list.forEach((box, i) => {
    const [x, y, ew, eh] = box;
    if (!box.every(Number.isFinite) || x < 0 || y < 0 || ew <= 0 || eh <= 0 || x + ew > w + 0.001 || y + eh > h + 0.001) bad.add(i);
    list.forEach((other, j) => { if (j > i && overlap(box, other)) { bad.add(i); bad.add(j); } });
  });
  return bad;
}

export interface Box { x: number; y: number; width: number; height: number }

/** Whether block `i` may take `box` without leaving the label or overlapping another block. */
export function fitsFree(draft: TemplateDraft, i: number, box: Box) {
  const w = Number(draft.width), h = Number(draft.height);
  if (box.width < 1 || box.height < 1 || box.x < -0.001 || box.y < -0.001 || box.x + box.width > w + 0.001 || box.y + box.height > h + 0.001) return false;
  const own = [box.x, box.y, box.width, box.height];
  return draft.elements.every((e, j) => j === i || !overlap(own, [Number(e.x), Number(e.y), Number(e.width), Number(e.height)]));
}

export const numericBoxes = (elements: DraftElement[]) =>
  elements.map(e => ({ ...e, x: Number(e.x), y: Number(e.y), width: Number(e.width), height: Number(e.height) }));

/**
 * Where a new block goes: at `at` (a drop point) or near the bottom, trying full, half and 20 mm widths.
 * Returns null when no free spot exists.
 */
export function placeFreeElement(draft: TemplateDraft, key: FieldKey, at: { x: number; y: number } | null, copy: DraftElement | null): DraftElement | null {
  const w = num(draft.width, 90), h = num(draft.height, 52);
  const lineHeight = Math.ceil((num(draft.font_size, 9) * PT_MM * 1.25 + 0.6) * 2) / 2;
  const base = { key, label: FIELD_PREFIXES[key] ?? '', text: key === 'static' ? '새 문구' : '', align: 'left' as const, height: lineHeight };
  for (const width of copy ? [Number(copy.width)] : [w - 8, Math.round((w - 8) / 2 * 10) / 10, Math.min(20, w)]) {
    const item: DraftElement = copy
      ? { ...copy, x: Number(copy.x), y: Number(copy.y) }
      : { ...base, width: Math.max(1, round1(width)), x: at ? Math.max(0, round1(at.x)) : 4, y: at ? Math.max(0, round1(at.y)) : Math.max(0, h - lineHeight - 2) };
    const proposed = numericBoxes([...draft.elements, item]);
    const position = snapBlock(proposed, proposed.length - 1, Number(item.x), Number(item.y), w, h);
    if (position) return { ...item, ...position };
  }
  return null;
}

const boxOverlap = (a: Box, b: Box) =>
  a.x < b.x + b.width - 0.001 && b.x < a.x + a.width - 0.001 && a.y < b.y + b.height - 0.001 && b.y < a.y + a.height - 0.001;

const elementBox = (e: DraftElement): Box => ({ x: Number(e.x), y: Number(e.y), width: Number(e.width), height: Number(e.height) });

/** Scale positive heights into `totalHeight` in tenths of a mm, keeping every item >= 1 mm. */
function distributeHeights(heights: number[], totalHeight: number): number[] | null {
  const n = heights.length;
  const units = Math.floor(totalHeight * 10 + 0.001);
  if (!n || units < n * 10) return null;
  const safe = heights.map(h => (Number.isFinite(h) && h > 0 ? h : 1));
  const total = sum(safe);
  const parts = safe.map(h => Math.max(10, Math.floor(h / total * units)));
  let diff = sum(parts) - units;
  while (diff > 0) {
    const order = parts.map((p, i) => ({ i, p })).filter(x => x.p > 10).sort((a, b) => b.p - a.p || a.i - b.i);
    if (!order.length) return null;
    parts[order[0].i]--;
    diff--;
  }
  while (diff < 0) {
    const remainders = safe.map((h, i) => ({ i, r: h / total * units - parts[i] })).sort((a, b) => b.r - a.r || a.i - b.i);
    parts[remainders[0].i]++;
    diff++;
  }
  return parts.map(p => p / 10);
}

/** 세로 정렬: stack blocks top to bottom in reading order, shrinking proportionally if they overflow. Mutates the elements. */
export function stackElements(draft: TemplateDraft): boolean {
  const w = Number(draft.width), h = Number(draft.height);
  const sorted = draft.elements.map((e, i) => ({ e, i })).sort((a, b) => Number(a.e.y) - Number(b.e.y) || Number(a.e.x) - Number(b.e.x));
  if (!sorted.length || !Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0 || h < sorted.length) return false;
  const total = sorted.reduce((n, v) => n + Number(v.e.height), 0);
  if (!Number.isFinite(total)) return false;
  const inset = w > 6 ? 3 : 0;
  const blockW = Math.max(1, round1(w - 2 * inset));
  if (total <= h + 0.001) {
    let y = Math.min(3, Math.floor((h - total + 0.001) * 5) / 10);
    for (const { e } of sorted) {
      e.x = inset;
      e.y = Math.round(y * 10) / 10;
      e.width = w - 2 * inset;
      y += Number(e.height);
    }
    return true;
  }
  const scaled = distributeHeights(sorted.map(v => Number(v.e.height)), h);
  if (!scaled) return false;
  let y = 0;
  sorted.forEach(({ e }, idx) => {
    e.x = inset;
    e.y = round1(y);
    e.width = blockW;
    e.height = scaled[idx];
    y += scaled[idx];
  });
  return true;
}

/** Union bounding box of the selected free blocks, or null when nothing valid is selected. */
export function freeSelectionBounds(elements: DraftElement[], indices: number[]): Box | null {
  const boxes = [...new Set(indices)].map(i => elements[i]).filter(Boolean).map(elementBox);
  if (!boxes.length || boxes.some(b => ![b.x, b.y, b.width, b.height].every(Number.isFinite))) return null;
  const minX = Math.min(...boxes.map(b => b.x)), minY = Math.min(...boxes.map(b => b.y));
  const maxX = Math.max(...boxes.map(b => b.x + b.width)), maxY = Math.max(...boxes.map(b => b.y + b.height));
  return { x: round1(minX), y: round1(minY), width: round1(maxX - minX), height: round1(maxY - minY) };
}

/** Shift a group of free blocks together, clamping inside the label when possible and avoiding new overlaps. */
export function moveFreeSelection(draft: TemplateDraft, indices: number[], dx: number, dy: number, snap5mm = false): DraftElement[] | null {
  const sel = [...new Set(indices)].filter(i => draft.elements[i]);
  const bounds = freeSelectionBounds(draft.elements, sel);
  const dw = Number(draft.width), dh = Number(draft.height);
  if (!sel.length || !bounds || !Number.isFinite(dw) || !Number.isFinite(dh)) return null;
  const selectedSet = new Set(sel);
  let tx = bounds.x + dx, ty = bounds.y + dy;
  if (snap5mm) {
    tx = Math.round(tx / 5) * 5;
    ty = Math.round(ty / 5) * 5;
  }
  const clampAxis = (pos: number, size: number, limit: number) =>
    size <= limit ? Math.max(0, Math.min(limit - size, pos)) : Math.max(limit - size, Math.min(0, pos));
  const adx = round1(clampAxis(tx, bounds.width, dw) - bounds.x);
  const ady = round1(clampAxis(ty, bounds.height, dh) - bounds.y);
  const next = draft.elements.map((e, i) => selectedSet.has(i)
    ? { ...e, x: round1(Number(e.x) + adx), y: round1(Number(e.y) + ady) }
    : e);
  for (const i of sel) {
    const oldA = elementBox(draft.elements[i]), newA = elementBox(next[i]);
    for (let j = 0; j < draft.elements.length; j++) {
      if (selectedSet.has(j)) continue;
      const other = elementBox(draft.elements[j]);
      if (!boxOverlap(oldA, other) && boxOverlap(newA, other)) return null;
    }
  }
  return next;
}

/** Scale selected blocks proportionally into `target` using endpoint rounding so touching edges stay flush. */
export function scaleFreeSelection(draft: TemplateDraft, indices: number[], target: Box): DraftElement[] | null {
  const sel = [...new Set(indices)].filter(i => draft.elements[i]);
  const bounds = freeSelectionBounds(draft.elements, sel);
  const dw = Number(draft.width), dh = Number(draft.height);
  if (!sel.length || !bounds || bounds.width <= 0 || bounds.height <= 0 || target.width < 1 || target.height < 1) return null;
  const selectedSet = new Set(sel);
  const sx = target.width / bounds.width, sy = target.height / bounds.height;
  const next = draft.elements.map((e, i) => {
    if (!selectedSet.has(i)) return e;
    const x0 = Number(e.x), y0 = Number(e.y), x1 = x0 + Number(e.width), y1 = y0 + Number(e.height);
    const nx0 = round1(target.x + (x0 - bounds.x) * sx), nx1 = round1(target.x + (x1 - bounds.x) * sx);
    const ny0 = round1(target.y + (y0 - bounds.y) * sy), ny1 = round1(target.y + (y1 - bounds.y) * sy);
    return { ...e, x: nx0, y: ny0, width: round1(nx1 - nx0), height: round1(ny1 - ny0) };
  });
  for (const i of sel) {
    const oldB = elementBox(draft.elements[i]), newB = elementBox(next[i]);
    if (newB.width < 1 || newB.height < 1) return null;
    const wasInside = oldB.x >= -0.001 && oldB.y >= -0.001 && oldB.x + oldB.width <= dw + 0.001 && oldB.y + oldB.height <= dh + 0.001;
    const isInside = newB.x >= -0.001 && newB.y >= -0.001 && newB.x + newB.width <= dw + 0.001 && newB.y + newB.height <= dh + 0.001;
    if (wasInside && !isInside) return null;
    if (!wasInside) {
      if (newB.x < Math.min(-0.001, oldB.x - 0.001) || newB.y < Math.min(-0.001, oldB.y - 0.001)
        || newB.x + newB.width > Math.max(dw + 0.001, oldB.x + oldB.width + 0.001)
        || newB.y + newB.height > Math.max(dh + 0.001, oldB.y + oldB.height + 0.001)) return null;
    }
    for (let j = 0; j < draft.elements.length; j++) {
      if (j === i) continue;
      const oldOther = elementBox(draft.elements[j]), newOther = elementBox(next[j]);
      if (!boxOverlap(oldB, oldOther) && boxOverlap(newB, newOther)) return null;
    }
  }
  return next;
}

/** Fit overflowing blocks inside the label: preserve 2D layout when non-overlapping, else stack vertically. */
export function fitElementsToLabel(draft: TemplateDraft): boolean {
  const els = draft.elements, dw = Number(draft.width), dh = Number(draft.height);
  if (!els.length || !Number.isFinite(dw) || !Number.isFinite(dh) || dw <= 0 || dh <= 0) return false;
  const boxes = els.map(elementBox);
  let hasOverlap = false;
  for (let i = 0; i < boxes.length && !hasOverlap; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      if (boxOverlap(boxes[i], boxes[j])) { hasOverlap = true; break; }
    }
  }
  const bounds = freeSelectionBounds(els, els.map((_, i) => i));
  if (!hasOverlap && bounds && bounds.width > 0 && bounds.height > 0) {
    const tw = Math.min(dw, bounds.width), th = Math.min(dh, bounds.height);
    const tx = bounds.width > dw ? 0 : Math.max(0, Math.min(dw - bounds.width, bounds.x));
    const ty = bounds.height > dh ? 0 : Math.max(0, Math.min(dh - bounds.height, bounds.y));
    const sx = tw / bounds.width, sy = th / bounds.height;
    const candidates = els.map((e, i) => {
      const b = boxes[i];
      const nx0 = round1(tx + (b.x - bounds.x) * sx), nx1 = round1(tx + (b.x + b.width - bounds.x) * sx);
      const ny0 = round1(ty + (b.y - bounds.y) * sy), ny1 = round1(ty + (b.y + b.height - bounds.y) * sy);
      return { ...e, x: nx0, y: ny0, width: round1(nx1 - nx0), height: round1(ny1 - ny0) };
    });
    if (candidates.every(c => Number(c.width) >= 1 && Number(c.height) >= 1) && freeConflicts({ ...draft, elements: candidates }).size === 0) {
      draft.elements = candidates;
      return true;
    }
  }
  return stackElements(draft);
}

/** Suggest a label width/height that wraps all blocks with balanced margin (clamped to 190 x 130 mm). */
export function fitLabelToElements(draft: TemplateDraft): { width: number; height: number } | null {
  const bounds = freeSelectionBounds(draft.elements, draft.elements.map((_, i) => i));
  if (!bounds) return null;
  const padX = Math.max(0, Math.min(3, bounds.x));
  const padY = Math.max(0, Math.min(3, bounds.y));
  return {
    width: round1(Math.min(190, Math.max(5, bounds.x + bounds.width + padX))),
    height: round1(Math.min(130, Math.max(5, bounds.y + bounds.height + padY))),
  };
}

/** Index of the cell under a point of the grid preview. */
export function gridIndexAtPoint(grid: LabelGrid, rect: DOMRect, x: number, y: number) {
  const coord = (sizes: number[], position: number, length: number) => {
    const total = sum(sizes), p = Math.max(0, Math.min(total - 0.0001, position / length * total));
    let cursor = 0;
    for (let i = 0; i < sizes.length; i++) { cursor += sizes[i]; if (p < cursor) return i; }
    return sizes.length - 1;
  };
  const col = coord(grid.cols, x - rect.left, rect.width), row = coord(grid.rows, y - rect.top, rect.height);
  return grid.cells.findIndex(c => c.row <= row && c.col <= col && row < c.row + c.row_span && col < c.col + c.col_span);
}

export type ArrowKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown';
export const ARROWS: string[] = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];

/** The cell next to `index` in the arrow's direction, or -1. */
export function neighbourCell(grid: LabelGrid, index: number, key: ArrowKey) {
  const c = grid.cells[index];
  if (!c) return -1;
  const [r, col] = { ArrowLeft: [c.row, c.col - 1], ArrowRight: [c.row, c.col + c.col_span], ArrowUp: [c.row - 1, c.col], ArrowDown: [c.row + c.row_span, c.col] }[key];
  return grid.cells.findIndex(x => x.row <= r && r < x.row + x.row_span && x.col <= col && col < x.col + x.col_span);
}

export interface BoundaryHandle {
  axis: Axis;
  index: number;
  outer: boolean;
  /** Segment of the other axis the handle covers, in cell units. */
  start: number;
  end: number;
  /** Position and extent in percent of the label. */
  at: number;
  from: number;
  to: number;
}

/** Draggable lines between rows and columns (inner) and on the right and bottom edge (outer). */
export function boundaryHandles(grid: LabelGrid): BoundaryHandle[] {
  return (['cols', 'rows'] as Axis[]).flatMap(axis => grid[axis].flatMap((_, i) => {
    const outer = i === grid[axis].length - 1, other: Axis = axis === 'cols' ? 'rows' : 'cols';
    const at = sum(grid[axis].slice(0, i + 1)) / sum(grid[axis]) * 100;
    const segments = outer ? [{ start: 0, end: grid[other].length }] : gridBoundarySegments(grid, axis, i);
    const total = sum(grid[other]);
    return segments.map(({ start, end }) => ({
      axis, index: i, outer, start, end, at,
      from: sum(grid[other].slice(0, start)) / total * 100,
      to: sum(grid[other].slice(0, end)) / total * 100,
    }));
  }));
}

/** Open a saved template as a draft. Grid sizes are rounded to 0.1 mm so they add up to the label size. */
export function draftFromTemplate(template: Pick<Template, 'vendor' | 'name' | 'layout'>): { draft: TemplateDraft; mode: Mode } {
  const layout = structuredClone(template.layout);
  const draft: TemplateDraft = {
    vendor: template.vendor, name: template.name, ...layout,
    elements: layout.elements ?? defaultElements(layout.width, layout.height),
    grid: layout.grid ?? createGrid(layout.width, layout.height),
  };
  const mode: Mode = template.layout.grid ? 'grid' : 'free';
  if (mode === 'grid') {
    const w = round1(Number(draft.width)), h = round1(Number(draft.height));
    draft.width = w;
    draft.height = h;
    draft.grid = scaleGridAxis(scaleGridAxis(draft.grid, 'cols', w), 'rows', h);
  }
  return { draft, mode };
}

export const sortTemplates = (list: Template[]) =>
  [...list].sort((a, b) => a.vendor.localeCompare(b.vendor, 'ko') || a.name.localeCompare(b.name, 'ko') || a.id - b.id);

export const matchesSearch = (t: Template, query: string) => `${t.vendor} ${t.name}`.toLowerCase().includes(query.trim().toLowerCase());

/** Server validation messages in plain Korean. */
export const cleanError = (text: string) => (/Input should|Field required/.test(text) ? '입력값 범위를 확인하세요.' : String(text).replace(/Value error, /g, ''));

/** Why the draft cannot be drawn as a PDF yet, or ''. */
export function previewProblem(layout: Layout, mode: Mode, draft: TemplateDraft) {
  const { width, height, font_size } = layout;
  if (!(width > 0 && width <= 190 && height > 0 && height <= 130 && font_size >= 1 && font_size <= 18)) {
    return '가로와 세로는 0보다 커야 합니다. 최대 크기는 190 × 130mm이고 글자는 1~18pt입니다.';
  }
  if (mode === 'free' && freeConflicts(draft).size) return '겹치거나 라벨 밖에 있는 블록이 있어 그릴 수 없습니다. 빨간 블록의 위치나 크기를 고쳐 주세요.';
  return '';
}

/** Body of POST /api/template-preview. */
export function previewRequest(draft: TemplateDraft, mode: Mode, row: Record<string, unknown>, view: 'label' | 'sheet', format: 'png' | 'pdf' = 'png') {
  return {
    layout: draftLayout(draft, mode),
    row: Object.fromEntries([...PRODUCT_KEYS, 'kc_required', 'label_copy'].map(k => [k, String(row[k] ?? '')])),
    view,
    format,
  };
}

/** Next zoom step in percent from the current scale. */
export function zoomStep(mmPx: number, direction: 1 | -1) {
  const pct = mmPx / MM_PX * 100;
  const next = direction > 0
    ? ZOOM_STEPS.find(z => z > pct + 1) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1]
    : [...ZOOM_STEPS].reverse().find(z => z < pct - 1) ?? ZOOM_STEPS[0];
  return next / 100 * MM_PX;
}

/* ---------- undo history ---------- */
export const snapshot = (s: Pick<StudioState, 'draft' | 'mode'>) => JSON.stringify({ d: s.draft, m: s.mode });

/** Record the current draft as an undo step unless it equals the last one. */
export function withCheckpoint(s: StudioState): StudioState {
  const snap = snapshot(s), { past, future } = s.history;
  if (past[past.length - 1] === snap) return s;
  const nextPast = [...past, snap];
  if (nextPast.length > 100) nextPast.shift();
  return { ...s, history: { past: nextPast, future: nextPast.length > 1 ? [] : future } };
}

function restoreSnapshot(s: StudioState, snap: string, history: StudioHistory): StudioState {
  const { d, m } = JSON.parse(snap) as { d: TemplateDraft; m: Mode };
  let gridSelection = s.gridSelection.filter(i => i < d.grid.cells.length);
  if (!gridSelection.length) gridSelection = [0];
  const freeSelection = s.freeSelection.filter(i => i < d.elements.length);
  return { ...s, draft: d, mode: m, dirty: true, previousBlocks: null, gridSelection, freeSelection, history };
}

export function undo(state: StudioState): StudioState | null {
  const s = withCheckpoint(state), past = [...s.history.past];
  if (past.length < 2) return null;
  const future = [...s.history.future, past.pop()!];
  return restoreSnapshot(s, past[past.length - 1], { past, future });
}

export function redo(s: StudioState): StudioState | null {
  const future = [...s.history.future];
  if (!future.length) return null;
  const snap = future.pop()!;
  return restoreSnapshot(s, snap, { past: [...s.history.past, snap], future });
}

/** A fresh history starting at the current draft, as after opening a template. */
export const resetHistory = (s: StudioState): StudioState =>
  withCheckpoint({ ...s, freeSelection: s.draft.elements.length ? [0] : [], history: { past: [], future: [] } });

export const initialStudioState = (): StudioState => withCheckpoint({
  draft: emptyTemplate(), mode: 'grid', gridSelection: [0], freeSelection: [], editing: null, dirty: false, previousBlocks: null,
  history: { past: [], future: [] },
});
