/** Grid template operations. All sizes are millimetres rounded to 0.1 mm. Functions never mutate their input. */
import type { GridCell, LabelGrid } from './types';

export const GRID_MIN_MM = 1;
export type Axis = 'rows' | 'cols';

const byPosition = (a: GridCell, b: GridCell) => a.row - b.row || a.col - b.col;
const tenth = (value: number) => Math.round(value * 10) / 10;
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

export const emptyCell = (row: number, col: number): GridCell => ({
  row, col, row_span: 1, col_span: 1, key: 'empty', label: '', text: '', align: 'left', font_size: null,
});

export function resetCellFontSizes(grid: LabelGrid): LabelGrid {
  return { ...grid, cells: grid.cells.map(cell => ({ ...cell, font_size: null })) };
}

/** Scale sizes to a new total, keeping their proportions in whole tenths of a millimetre. */
function distributeTenths(sizes: number[], total: number): number[] {
  const units = Math.round(total * 10), current = sum(sizes);
  if (!Number.isFinite(total) || current <= 0) throw Error('크기를 확인하세요.');
  const raw = sizes.map(n => n * units / current), parts = raw.map(Math.floor);
  const rest = units - sum(parts);
  const order = raw.map((n, i) => ({ i, fraction: n - parts[i] })).sort((a, b) => b.fraction - a.fraction || a.i - b.i);
  for (let j = 0; j < rest; j++) parts[order[j % order.length].i]++;
  const result = parts.map(n => n / 10);
  if (result.some(n => n < GRID_MIN_MM)) throw Error(`변경한 크기에서 모든 행과 열이 ${GRID_MIN_MM}mm 이상이어야 합니다.`);
  return result;
}

const partition = (total: number, count: number) => distributeTenths(Array(count).fill(1), total);

export function createGrid(width: number, height: number): LabelGrid {
  // Keep a single cell for free layouts too small for the default grid.
  if (Math.min(width, height) < 3 * GRID_MIN_MM) {
    return { rows: [Math.max(GRID_MIN_MM, height)], cols: [Math.max(GRID_MIN_MM, width)], cells: [emptyCell(0, 0)] };
  }
  const cells: GridCell[] = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) cells.push(emptyCell(r, c));
  const defaults: [number, GridCell['key'], string][] = [[0, 'name', ''], [3, 'origin', '원산지: '], [4, 'age', '연령: '], [5, 'price_krw', ''], [6, 'caution', '주의: ']];
  for (const [index, key, label] of defaults) Object.assign(cells[index], { key, label });
  return { rows: partition(height, 3), cols: partition(width, 3), cells };
}

export function mergeGridCells(grid: LabelGrid, indices: number[]): LabelGrid {
  if (indices.length < 2 || new Set(indices).size !== indices.length) throw Error('병합할 셀을 두 개 이상 선택하세요.');
  const selected = indices.map(i => grid.cells[i]);
  if (selected.some(c => !c)) throw Error('선택한 셀을 확인해 주세요.');
  const r0 = Math.min(...selected.map(c => c.row)), c0 = Math.min(...selected.map(c => c.col));
  const r1 = Math.max(...selected.map(c => c.row + c.row_span)), c1 = Math.max(...selected.map(c => c.col + c.col_span));
  const area = selected.reduce((n, c) => n + c.row_span * c.col_span, 0);
  if (area !== (r1 - r0) * (c1 - c0)) throw Error('병합할 셀을 빈틈없는 사각형으로 선택하세요.');
  const filled = selected.filter(c => c.key !== 'empty' || c.label || c.text);
  if (filled.length > 1) throw Error('내용이 있는 셀이 여러 개입니다. 유지할 항목 하나만 남겨 주세요.');
  const source = filled[0] ?? selected[0];
  const merged = { ...source, row: r0, col: c0, row_span: r1 - r0, col_span: c1 - c0 };
  return { ...grid, cells: [...grid.cells.filter((_, i) => !indices.includes(i)), merged].sort(byPosition) };
}

export function splitGridCell(grid: LabelGrid, index: number): LabelGrid {
  const cell = grid.cells[index];
  if (!cell || (cell.row_span === 1 && cell.col_span === 1)) throw Error('병합된 셀을 선택하세요.');
  const cells = grid.cells.filter((_, i) => i !== index);
  for (let r = cell.row; r < cell.row + cell.row_span; r++) {
    for (let c = cell.col; c < cell.col + cell.col_span; c++) {
      cells.push(r === cell.row && c === cell.col ? { ...cell, row_span: 1, col_span: 1 } : emptyCell(r, c));
    }
  }
  return { ...grid, cells: cells.sort(byPosition) };
}

export function addGridAxis(grid: LabelGrid, axis: Axis): LabelGrid {
  const sizes = [...grid[axis]];
  if (sizes.length >= 8) throw Error('행과 열은 각각 최대 8개까지 가능합니다.');
  const total = tenth(sum(sizes));
  const size = sizes[sizes.length - 1], max = axis === 'cols' ? 190 : 130;
  if (tenth(total + size) > max) throw Error(`추가하면 라벨 ${axis === 'cols' ? '가로' : '세로'} 크기가 ${max}mm를 넘습니다. 현재 칸의 크기를 줄여 주세요.`);
  sizes.push(size);
  const cells = [...grid.cells];
  if (axis === 'rows') for (let c = 0; c < grid.cols.length; c++) cells.push(emptyCell(sizes.length - 1, c));
  else for (let r = 0; r < grid.rows.length; r++) cells.push(emptyCell(r, sizes.length - 1));
  return { ...grid, [axis]: sizes, cells: cells.sort(byPosition) };
}

export function removeGridAxis(grid: LabelGrid, axis: Axis): LabelGrid {
  const sizes = [...grid[axis]], last = sizes.length - 1;
  if (last === 0) throw Error('행과 열은 하나 이상 필요합니다.');
  const start = axis === 'rows' ? 'row' : 'col', span = axis === 'rows' ? 'row_span' : 'col_span';
  const affected = grid.cells.filter(c => c[start] + c[span] > last);
  if (affected.some(c => c[start] !== last || c[span] !== 1 || c.key !== 'empty' || c.label || c.text)) {
    throw Error('마지막 행 또는 열의 셀을 비우고 병합을 해제한 뒤 삭제하세요.');
  }
  sizes.pop();
  return { ...grid, [axis]: sizes, cells: grid.cells.filter(c => !affected.includes(c)) };
}

export function cellColumnNumber(grid: LabelGrid, cell: GridCell) {
  return 1 + grid.cells.filter(other =>
    other.col < cell.col && other.row <= cell.row && other.row + other.row_span > cell.row
  ).length;
}

/** Move the selected cell's vertical edge, keeping the label and unrelated rows fixed. */
export function resizeGridCellWidth(grid: LabelGrid, index: number, value: number): LabelGrid {
  const target = grid.cells[index];
  const edges = [0];
  for (const width of grid.cols) edges.push(tenth(edges.at(-1)! + width));
  const start = target.col, end = start + target.col_span;
  const moveRight = end < grid.cols.length;
  const boundary = moveRight ? end : start;
  if (!boundary || !Number.isFinite(value) || value < GRID_MIN_MM) {
    throw Error('셀 너비는 1mm 이상이어야 하며, 옆에 조정할 셀이 있어야 합니다.');
  }
  const next = tenth(moveRight ? edges[start] + value : edges[end] - value);
  if (next === edges[boundary]) return grid;

  // A vertically merged cell ties together all rows touching the edge.
  let top = target.row, bottom = target.row + target.row_span;
  const touches = (cell: GridCell) => (cell.col === boundary || cell.col + cell.col_span === boundary)
    && cell.row < bottom && cell.row + cell.row_span > top;
  while (true) {
    const connected = grid.cells.filter(touches);
    const first = Math.min(top, ...connected.map(cell => cell.row));
    const last = Math.max(bottom, ...connected.map(cell => cell.row + cell.row_span));
    if (first === top && last === bottom) break;
    top = first;
    bottom = last;
  }

  const boxes = grid.cells.map(cell => {
    const left = cell.col, right = left + cell.col_span;
    return {
      x0: left === boundary && touches(cell) ? next : edges[left],
      x1: right === boundary && touches(cell) ? next : edges[right],
    };
  });
  const coordinates = [...new Set(boxes.flatMap(({ x0, x1 }) => [x0, x1]))].sort((a, b) => a - b);
  const cols = coordinates.slice(1).map((x, i) => tenth(x - coordinates[i]));
  if (boxes.some(({ x0, x1 }) => tenth(x1 - x0) < GRID_MIN_MM) || cols.some(size => size < GRID_MIN_MM)) {
    throw Error('변경한 경계선과 다른 경계선 사이가 1mm 이상이어야 합니다.');
  }
  if (cols.length > 8) throw Error('라벨에 서로 다른 열 구간을 최대 8개까지 만들 수 있습니다.');

  return {
    ...grid,
    cols,
    cells: grid.cells.map((cell, i) => {
      const col = coordinates.indexOf(boxes[i].x0);
      return { ...cell, col, col_span: coordinates.indexOf(boxes[i].x1) - col };
    }),
  };
}

/** Move the selected cell's horizontal edge, keeping the label and unrelated columns fixed. */
export function resizeGridCellHeight(grid: LabelGrid, index: number, value: number): LabelGrid {
  const target = grid.cells[index];
  const edges = [0];
  for (const height of grid.rows) edges.push(tenth(edges.at(-1)! + height));
  const start = target.row, end = start + target.row_span;
  const moveBottom = end < grid.rows.length;
  const boundary = moveBottom ? end : start;
  if (!boundary || !Number.isFinite(value) || value < GRID_MIN_MM) {
    throw Error('셀 높이는 1mm 이상이어야 하며, 위아래에 조정할 셀이 있어야 합니다.');
  }
  const next = tenth(moveBottom ? edges[start] + value : edges[end] - value);
  if (next === edges[boundary]) return grid;

  // A horizontally merged cell ties together all columns touching the edge.
  let left = target.col, right = target.col + target.col_span;
  const touches = (cell: GridCell) => (cell.row === boundary || cell.row + cell.row_span === boundary)
    && cell.col < right && cell.col + cell.col_span > left;
  while (true) {
    const connected = grid.cells.filter(touches);
    const first = Math.min(left, ...connected.map(cell => cell.col));
    const last = Math.max(right, ...connected.map(cell => cell.col + cell.col_span));
    if (first === left && last === right) break;
    left = first;
    right = last;
  }

  const boxes = grid.cells.map(cell => {
    const top = cell.row, bottom = top + cell.row_span;
    return {
      y0: top === boundary && touches(cell) ? next : edges[top],
      y1: bottom === boundary && touches(cell) ? next : edges[bottom],
    };
  });
  const coordinates = [...new Set(boxes.flatMap(({ y0, y1 }) => [y0, y1]))].sort((a, b) => a - b);
  const rows = coordinates.slice(1).map((y, i) => tenth(y - coordinates[i]));
  if (boxes.some(({ y0, y1 }) => tenth(y1 - y0) < GRID_MIN_MM) || rows.some(size => size < GRID_MIN_MM)) {
    throw Error('변경한 경계선과 다른 경계선 사이가 1mm 이상이어야 합니다.');
  }
  if (rows.length > 8) throw Error('라벨에 서로 다른 행 구간을 최대 8개까지 만들 수 있습니다.');

  return {
    ...grid,
    rows,
    cells: grid.cells.map((cell, i) => {
      const row = coordinates.indexOf(boxes[i].y0);
      return { ...cell, row, row_span: coordinates.indexOf(boxes[i].y1) - row };
    }),
  };
}

/** Resize an entire row or column track by trading space with its neighbour, keeping label size fixed. */
export function resizeGridTrack(grid: LabelGrid, axis: Axis, index: number, value: number): LabelGrid {
  const sizes = [...grid[axis]];
  const other = index < sizes.length - 1 ? index + 1 : index - 1;
  if (other < 0 || !Number.isFinite(value) || value < GRID_MIN_MM) {
    throw Error(`인접 칸과 함께 조정하며 각 칸은 ${GRID_MIN_MM}mm 이상이어야 합니다.`);
  }
  value = tenth(value);
  const next = tenth(sizes[other] + sizes[index] - value);
  if (next < GRID_MIN_MM) throw Error(`인접 칸은 ${GRID_MIN_MM}mm 이상이어야 합니다.`);
  sizes[index] = value;
  sizes[other] = next;
  return { ...grid, [axis]: sizes };
}

/** Make all rows or columns equal while preserving the current total size. */
export function equalizeGridAxis(grid: LabelGrid, axis: Axis): LabelGrid {
  return { ...grid, [axis]: partition(tenth(sum(grid[axis])), grid[axis].length) };
}

export function maxColumnWidth(grid: LabelGrid, index: number) {
  return tenth(190 - sum(grid.cols) + grid.cols[index]);
}

/** Columns resize independently. Rows share space with their neighbour. */
export function resizeGridAxis(grid: LabelGrid, axis: Axis, index: number, value: number): LabelGrid {
  const sizes = [...grid[axis]];
  if (axis === 'cols') {
    const max = maxColumnWidth(grid, index);
    if (!Number.isFinite(value) || value < GRID_MIN_MM || tenth(value) > max) {
      throw Error(`열 너비는 ${GRID_MIN_MM}~${max}mm로 입력하세요.`);
    }
    sizes[index] = tenth(value);
    return { ...grid, cols: sizes };
  }
  const other = index < sizes.length - 1 ? index + 1 : index - 1;
  if (other < 0 || !Number.isFinite(value) || value < GRID_MIN_MM) throw Error(`인접 칸과 함께 조정하며 각 칸은 ${GRID_MIN_MM}mm 이상이어야 합니다.`);
  value = tenth(value);
  const next = tenth(sizes[other] + sizes[index] - value);
  if (next < GRID_MIN_MM) throw Error(`인접 칸은 ${GRID_MIN_MM}mm 이상이어야 합니다.`);
  sizes[index] = value;
  sizes[other] = next;
  return { ...grid, [axis]: sizes };
}

/** Move the outer edge: the last row or column grows or shrinks to reach the new total. */
export function resizeGridOuter(grid: LabelGrid, axis: Axis, value: number): LabelGrid {
  const sizes = [...grid[axis]], total = tenth(sum(sizes));
  const max = axis === 'cols' ? 190 : 130;
  value = tenth(value);
  if (!Number.isFinite(value) || value > max) throw Error(`라벨 ${axis === 'cols' ? '가로' : '세로'} 크기는 ${max}mm 이하여야 합니다.`);
  const last = tenth(sizes[sizes.length - 1] + value - total);
  if (last < GRID_MIN_MM) throw Error(`마지막 행과 열은 ${GRID_MIN_MM}mm 이상이어야 합니다.`);
  sizes[sizes.length - 1] = last;
  return { ...grid, [axis]: sizes };
}

export function scaleGridAxis(grid: LabelGrid, axis: Axis, total: number): LabelGrid {
  return { ...grid, [axis]: distributeTenths(grid[axis], total) };
}

/** Cells covered by the rectangle from start to end. A merged cell is included in full whenever the range touches it. */
export function selectGridRange(grid: LabelGrid, start: number, end: number): number[] {
  const a = grid.cells[start], b = grid.cells[end];
  if (!a || !b) return [];
  let top = Math.min(a.row, b.row), left = Math.min(a.col, b.col);
  let bottom = Math.max(a.row + a.row_span, b.row + b.row_span), right = Math.max(a.col + a.col_span, b.col + b.col_span);
  const touches = (c: GridCell) => c.row < bottom && c.row + c.row_span > top && c.col < right && c.col + c.col_span > left;
  let changed = true;
  while (changed) {
    changed = false;
    for (const c of grid.cells) {
      if (!touches(c)) continue;
      const t = Math.min(top, c.row), l = Math.min(left, c.col);
      const bt = Math.max(bottom, c.row + c.row_span), rt = Math.max(right, c.col + c.col_span);
      if (t !== top || l !== left || bt !== bottom || rt !== right) {
        top = t; left = l; bottom = bt; right = rt; changed = true;
      }
    }
  }
  return grid.cells.map((c, i) => (touches(c) ? i : -1)).filter(i => i >= 0);
}

/** Stretches of an inner boundary that no merged cell crosses, in units of the other axis.
 * Both column and row boundaries split per cell across the other axis, staying joined only through a merged cell touching the edge. */
export function gridBoundarySegments(grid: LabelGrid, axis: Axis, index: number): { start: number; end: number }[] {
  const vertical = axis === 'cols', count = vertical ? grid.rows.length : grid.cols.length;
  const limit = (vertical ? grid.cols : grid.rows).length;
  if (index < 0 || index >= limit - 1) return [];
  const blocked: boolean[] = Array(count).fill(false);
  for (const c of grid.cells) {
    const start = vertical ? c.col : c.row, span = vertical ? c.col_span : c.row_span;
    const other = vertical ? c.row : c.col, otherSpan = vertical ? c.row_span : c.col_span;
    if (start <= index && start + span > index + 1) for (let i = other; i < other + otherSpan; i++) blocked[i] = true;
  }
  const joined = (pos: number) => grid.cells.some(c => {
    const main = vertical ? c.col : c.row, mainSpan = vertical ? c.col_span : c.row_span;
    const cross = vertical ? c.row : c.col, crossSpan = vertical ? c.row_span : c.col_span;
    return (main === index + 1 || main + mainSpan === index + 1) && cross < pos && pos < cross + crossSpan;
  });
  const segments: { start: number; end: number }[] = [];
  let begin: number | null = null;
  for (let i = 0; i <= count; i++) {
    if (begin !== null && (i === count || blocked[i] || !joined(i))) {
      segments.push({ start: begin, end: i });
      begin = null;
    }
    if (i < count && !blocked[i] && begin === null) begin = i;
  }
  return segments;
}
