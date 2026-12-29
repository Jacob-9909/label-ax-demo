/**
 * Grid layout canvas. Cells: click selects, Shift extends the range, Ctrl/⌘ toggles, dragging selects a range.
 * Boundaries: drag or arrow keys resize (inner lines trade size with the neighbour, outer lines change the label),
 * double-click or Enter fits the size to the cell's text.
 */
import { useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import { cellColumnNumber, GRID_MIN_MM, maxColumnWidth, resizeGridCellHeight, resizeGridCellWidth, resizeGridOuter, selectGridRange } from '@/lib/grid';
import type { GridCell, LabelGrid } from '@/lib/types';
import { boundaryHandles, fieldName, gridCellText, gridIndexAtPoint, round1, type BoundaryHandle } from './model';
import { useStudio } from './StudioContext';

type Gesture =
  | { kind: 'selection'; start: number; startX: number; startY: number; rect: DOMRect; moved: boolean }
  | { kind: 'boundary'; handle: BoundaryHandle; startX: number; startY: number; rect: DOMRect; original: LabelGrid; moved: boolean };

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
const sameList = (a: number[], b: number[]) => a.length === b.length && a.every((n, i) => n === b[i]);
const justify = (align: GridCell['align']) => (align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start');

/** The cell left of inner column boundary `index` in `row`: its width and the most it can take from its right neighbour. */
function columnEdge(grid: LabelGrid, index: number, row: number) {
  const at = (col: number) => grid.cells.findIndex(c => c.row <= row && row < c.row + c.row_span && c.col <= col && col < c.col + c.col_span);
  const width = (i: number) => sum(grid.cols.slice(grid.cells[i].col, grid.cells[i].col + grid.cells[i].col_span));
  const left = at(index), right = at(index + 1);
  return { left, width: width(left), max: width(left) + width(right) - GRID_MIN_MM };
}

/** The cell above inner row boundary `index` in `col`: its height and the most it can take from the cell below. */
function rowEdge(grid: LabelGrid, index: number, col: number) {
  const at = (row: number) => grid.cells.findIndex(c => c.col <= col && col < c.col + c.col_span && c.row <= row && row < c.row + c.row_span);
  const height = (i: number) => sum(grid.rows.slice(grid.cells[i].row, grid.cells[i].row + grid.cells[i].row_span));
  const top = at(index), bottom = at(index + 1);
  return { top, height: height(top), max: height(top) + height(bottom) - GRID_MIN_MM };
}

export function GridCanvas({ mmPx }: { mmPx: number }) {
  const { s, get, update, checkpoint, sample, preview, dismissTip, focusLater, setMessage, draggedField, dropTarget, setDropTarget, assignField } = useStudio();
  const grid = s.draft.grid, selection = s.gridSelection;
  const previewRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const suppressClick = useRef(false);
  const [badge, setBadge] = useState<{ text: string; axis: 'cols' | 'rows'; at: number; cross: number } | null>(null);
  const { warnings, mode: warningMode } = preview.preview;
  const overflow = (i: number) => warningMode === 'grid' && warnings.some(w => w.kind === 'cell' && w.index === i);

  /** Apply a new grid while dragging or nudging; the label size follows the grid. */
  const applyGrid = (next: LabelGrid, dirty: boolean, live = true) => update(prev => ({
    ...prev, dirty: prev.dirty || dirty,
    draft: { ...prev.draft, grid: next, width: round1(sum(next.cols)), height: round1(sum(next.rows)) },
  }), live);

  /* ---------- cells ---------- */
  const onCellPointerDown = (e: PointerEvent<HTMLButtonElement>, i: number) => {
    gesture.current = { kind: 'selection', start: i, startX: e.clientX, startY: e.clientY, rect: previewRef.current!.getBoundingClientRect(), moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onCellClick = (e: MouseEvent<HTMLButtonElement>, i: number) => {
    if (suppressClick.current) return;
    const first = get().gridSelection[0];
    if (e.shiftKey && first !== i) dismissTip();
    update(prev => {
      const current = prev.gridSelection;
      const next = e.shiftKey ? selectGridRange(prev.draft.grid, current[0], i)
        : (e.ctrlKey || e.metaKey) ? (current.includes(i) ? (current.length > 1 ? current.filter(n => n !== i) : current) : [...current, i]) : [i];
      return { ...prev, gridSelection: next };
    });
    focusLater(`[data-grid-cell="${i}"]`, true);
  };

  /* ---------- boundaries ---------- */
  const onBoundaryPointerDown = (e: PointerEvent<HTMLButtonElement>, handle: BoundaryHandle) => {
    gesture.current = { kind: 'boundary', handle, startX: e.clientX, startY: e.clientY, rect: previewRef.current!.getBoundingClientRect(), original: structuredClone(grid), moved: false };
    // The boundary button can be replaced when a row gets a new edge.
    previewRef.current!.setPointerCapture(e.pointerId);
    e.preventDefault();
  };

  const onPointerMove = (e: PointerEvent) => {
    const g = gesture.current;
    if (!g) return;
    if (g.kind === 'selection') {
      if (Math.hypot(e.clientX - g.startX, e.clientY - g.startY) < 4 && !g.moved) return;
      g.moved = true;
      const end = gridIndexAtPoint(get().draft.grid, g.rect, e.clientX, e.clientY);
      const next = selectGridRange(get().draft.grid, g.start, end);
      if (!sameList(next, get().gridSelection)) update(prev => ({ ...prev, gridSelection: next }), true);
      return;
    }
    const { handle: { axis, index, outer }, original, rect, startX, startY } = g;
    const total = sum(original[axis]);
    const delta = axis === 'cols' ? (e.clientX - startX) * total / rect.width : (e.clientY - startY) * total / rect.height;
    const snap = (value: number) => e.shiftKey || e.altKey ? Math.round(value / 5) * 5 : Math.round(value * 10) / 10;
    try {
      let next: LabelGrid;
      let text = '';
      if (outer) {
        const minimum = total - original[axis][original[axis].length - 1] + GRID_MIN_MM, maximum = axis === 'cols' ? 190 : 130;
        const size = Math.max(minimum, Math.min(maximum, snap(total + delta)));
        next = resizeGridOuter(original, axis, size);
        text = `라벨 ${axis === 'cols' ? '가로' : '세로'} ${round1(sum(next[axis])).toFixed(1)}mm`;
      } else if (axis === 'cols') {
        // Only the rows this handle covers change; other rows keep their cell widths.
        const edge = columnEdge(original, index, g.handle.start);
        const size = Math.max(GRID_MIN_MM, Math.min(edge.max, snap(edge.width + delta)));
        next = resizeGridCellWidth(original, edge.left, size);
        text = `셀 너비 ${size.toFixed(1)}mm`;
      } else {
        // Only the columns this handle covers change; other columns keep their cell heights.
        const edge = rowEdge(original, index, g.handle.start);
        const size = Math.max(GRID_MIN_MM, Math.min(edge.max, snap(edge.height + delta)));
        next = resizeGridCellHeight(original, edge.top, size);
        text = `셀 높이 ${size.toFixed(1)}mm`;
      }
      g.moved = Math.abs(delta) > 0.01;
      applyGrid(next, g.moved);
      const nextTotal = sum(next[axis]);
      const at = outer ? 100 : (sum(original[axis].slice(0, index + 1)) + (axis === 'cols' ? delta : delta)) / nextTotal * 100;
      const cross = (g.handle.from + g.handle.to) / 2;
      setBadge({ text, axis, at: Math.max(0, Math.min(100, at)), cross });
    } catch { /* out of range: keep the last valid size */ }
  };

  const onPointerUp = () => {
    const g = gesture.current;
    if (!g) return;
    gesture.current = null;
    setBadge(null);
    if (g.moved) {
      suppressClick.current = true;
      checkpoint();
      setTimeout(() => { suppressClick.current = false; }, 0);
    }
  };
  const onPointerCancel = () => {
    const g = gesture.current;
    gesture.current = null;
    setBadge(null);
    if (g?.kind === 'boundary') applyGrid(g.original, false);
  };

  /** Size the row or column so the text of the cell next to the boundary fits. */
  const fitBoundary = (handle: BoundaryHandle, point: { x: number; y: number } | null) => {
    const { draft, gridSelection } = get(), current = draft.grid, root = previewRef.current;
    if (!root) return;
    const { axis, index, outer } = handle, vertical = axis === 'cols';
    const start = vertical ? 'col' : 'row', cross = vertical ? 'row' : 'col';
    const span = (cell: GridCell, key: 'row' | 'col') => (key === 'row' ? cell.row_span : cell.col_span);
    const node = (i: number) => root.querySelector<HTMLElement>(`[data-grid-cell="${i}"]`);
    const candidates = current.cells.map((cell, i) => ({ cell, i })).filter(({ cell }) =>
      cell[start] + span(cell, start) === index + 1 && cell[cross] < handle.end && cell[cross] + span(cell, cross) > handle.start);
    const target = candidates.find(({ i }) => {
      if (!point) return i === gridSelection[0];
      const rect = node(i)!.getBoundingClientRect();
      return vertical ? point.y >= rect.top && point.y < rect.bottom : point.x >= rect.left && point.x < rect.right;
    }) || candidates[0];
    if (!target || target.cell.key === 'empty') return;
    const button = node(target.i), text = button?.querySelector('.cell-text');
    if (!button || !text) return;
    const probe = text.cloneNode(true) as HTMLElement;
    Object.assign(probe.style, { position: 'absolute', visibility: 'hidden', maxWidth: 'none', padding: 'var(--px)', width: vertical ? 'max-content' : button.clientWidth + 'px' });
    button.append(probe);
    const rect = probe.getBoundingClientRect();
    probe.remove();
    const sizes = current[axis];
    const colE = vertical && !outer ? columnEdge(current, index, target.cell.row) : null;
    const rowE = !vertical && !outer ? rowEdge(current, index, target.cell.col) : null;
    const before = colE || rowE ? 0 : sum(sizes.slice(target.cell[start], index));
    const needed = Math.ceil((vertical ? rect.width : rect.height) / mmPx * 10) / 10 - before;
    const total = sum(sizes);
    const maximum = colE ? colE.max : rowE ? rowE.max : vertical ? maxColumnWidth(current, index) : 130 - total + sizes[index];
    const size = round1(Math.max(GRID_MIN_MM, Math.min(maximum, needed)));
    if (size === (colE ? colE.width : rowE ? rowE.height : sizes[index])) return;
    let next: LabelGrid;
    try {
      next = colE ? resizeGridCellWidth(current, colE.left, size) : rowE ? resizeGridCellHeight(current, rowE.top, size) : resizeGridOuter(current, axis, total + size - sizes[index]);
    } catch { return; }
    checkpoint();
    update(prev => ({
      ...prev, dirty: true, gridSelection: [target.i],
      draft: { ...prev.draft, grid: next, width: round1(sum(next.cols)), height: round1(sum(next.rows)) },
    }));
    setMessage(needed > maximum ? '라벨 크기 제한 안에서 최대한 맞췄습니다.' : '');
    focusLater(`[data-grid-cell="${target.i}"]`);
  };

  const onBoundaryKeyDown = (e: KeyboardEvent<HTMLButtonElement>, handle: BoundaryHandle) => {
    if (e.key === 'Enter') { e.preventDefault(); fitBoundary(handle, null); return; }
    const { axis, index, outer } = handle;
    const back = axis === 'cols' ? 'ArrowLeft' : 'ArrowUp', forward = axis === 'cols' ? 'ArrowRight' : 'ArrowDown';
    if (e.key !== back && e.key !== forward) return;
    e.preventDefault();
    const step = e.key === forward ? 0.1 : -0.1, current = get().draft.grid;
    try {
      if (outer) applyGrid(resizeGridOuter(current, axis, sum(current[axis]) + step), true);
      else if (axis === 'cols') {
        const edge = columnEdge(current, index, handle.start);
        applyGrid(resizeGridCellWidth(current, edge.left, edge.width + step), true);
      } else {
        const edge = rowEdge(current, index, handle.start);
        applyGrid(resizeGridCellHeight(current, edge.top, edge.height + step), true);
      }
    } catch { /* at the limit */ }
  };

  const style: CSSProperties = {
    gridTemplateColumns: grid.cols.map(n => `minmax(0,${n}fr)`).join(' '),
    gridTemplateRows: grid.rows.map(n => `minmax(0,${n}fr)`).join(' '),
  };

  return (
    <div className="grid-preview" ref={previewRef} style={style} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel}>
      {grid.cells.map((c, i) => {
        const selected = selection.includes(i);
        const classes = ['grid-cell', c.key === 'empty' && 'empty-cell', selected && 'selected', overflow(i) && 'overflow', dropTarget === i && 'field-drop'].filter(Boolean).join(' ');
        const cellStyle = {
          gridRow: `${c.row + 1} / span ${c.row_span}`, gridColumn: `${c.col + 1} / span ${c.col_span}`, textAlign: c.align, justifyContent: justify(c.align),
          ...(c.font_size ? { '--cell-pt': c.font_size } : {}),
        } as CSSProperties;
        return (
          <button key={`${c.row}-${c.col}`} type="button" className={classes} data-grid-cell={i} aria-pressed={selected}
            aria-label={`${c.row + 1}행 ${cellColumnNumber(grid, c)}열 ${fieldName(c.key)}`} style={cellStyle}
            onPointerDown={e => onCellPointerDown(e, i)} onClick={e => onCellClick(e, i)}
            onDragOver={e => { if (draggedField.current === null) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setDropTarget(i); }}
            onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropTarget(t => (t === i ? null : t)); }}
            onDrop={e => {
              const key = draggedField.current;
              if (key === null) return;
              draggedField.current = null;
              e.preventDefault();
              setDropTarget(null);
              assignField(key, [i]);
            }}>
            <span className="cell-text">{gridCellText(c, sample)}</span>
          </button>
        );
      })}
      {boundaryHandles(grid).map(h => {
        const position = h.axis === 'cols'
          ? { left: `${h.at}%`, top: `${h.from}%`, height: `${h.to - h.from}%`, bottom: 'auto' }
          : { top: `${h.at}%`, left: `${h.from}%`, width: `${h.to - h.from}%`, right: 'auto' };
        return (
          <button key={`${h.axis}-${h.index}-${h.start}`} type="button" className={`grid-boundary grid-boundary-${h.axis}${h.outer ? ' grid-boundary-outer' : ''}`}
            data-grid-boundary={h.axis} data-boundary-index={h.index} data-segment-start={h.start} data-segment-end={h.end} data-grid-outer={h.outer || undefined}
            style={position} aria-label={`${h.axis === 'cols' ? '열' : '행'} ${h.index + 1} ${h.outer ? '바깥' : '내부'} 경계선 조절`}
            title={`${h.outer ? `끌어서 라벨 ${h.axis === 'cols' ? '가로' : '세로'} 크기 조절` : h.axis === 'cols' ? '끌어서 이 셀의 너비만 조절' : '끌어서 이 셀의 높이만 조절'} / 더블클릭 또는 Enter로 내용에 맞춤`}
            onPointerDown={e => onBoundaryPointerDown(e, h)} onKeyDown={e => onBoundaryKeyDown(e, h)}
            onDoubleClick={e => fitBoundary(h, { x: e.clientX, y: e.clientY })} />
        );
      })}
      {badge && (
        <div
          className={`grid-resize-badge grid-cell-badge-${badge.axis}`}
          style={(badge.axis === 'cols' ? { left: `${badge.at}%`, top: `${badge.cross}%` } : { top: `${badge.at}%`, left: `${badge.cross}%` }) as CSSProperties}
          aria-hidden="true"
        >
          {badge.text}
        </div>
      )}
    </div>
  );
}
