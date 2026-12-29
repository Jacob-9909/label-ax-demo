/** Outer row/column track rails for resizing an entire row or column at once. */
import { IconEqual, IconLayoutGrid } from '@tabler/icons-react';
import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { GRID_MIN_MM, resizeGridTrack, type Axis } from '@/lib/grid';
import type { LabelGrid } from '@/lib/types';
import { NumField } from './inputs';
import { round1 } from './model';
import { useStudio } from './StudioContext';
import { useTemplateActions } from './useTemplateActions';

export type TrackGuide = { axis: Axis; at: number } | null;

type Drag = {
  axis: Axis;
  index: number;
  startPos: number;
  rect: DOMRect;
  original: LabelGrid;
  moved: boolean;
};

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

function positionPopover(popover: HTMLElement | null, trigger: HTMLElement) {
  if (!popover) return;
  const rect = trigger.getBoundingClientRect();
  const top = Math.min(window.innerHeight - 160, Math.max(8, rect.bottom + 4));
  const left = Math.min(window.innerWidth - 228, Math.max(8, rect.left));
  popover.style.top = `${top}px`;
  popover.style.left = `${left}px`;
}

export function GridTrackRails({ onGuide }: { onGuide: (guide: TrackGuide) => void }) {
  const { s, get, update, checkpoint } = useStudio();
  const { setTrackSize, equalizeAxis } = useTemplateActions();
  const grid = s.draft.grid;
  const colsRef = useRef<HTMLDivElement>(null);
  const rowsRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const [badge, setBadge] = useState<{ axis: Axis; at: number; text: string } | null>(null);
  const [openTrack, setOpenTrack] = useState<{ axis: Axis; index: number } | null>(null);

  const applyGrid = (next: LabelGrid, dirty: boolean) => update(prev => ({
    ...prev,
    dirty: prev.dirty || dirty,
    draft: { ...prev.draft, grid: next, width: round1(sum(next.cols)), height: round1(sum(next.rows)) },
  }), true);

  const handleAt = (target: LabelGrid, axis: Axis, index: number) =>
    sum(target[axis].slice(0, index + 1)) / sum(target[axis]) * 100;

  const onTrackPointerDown = (e: PointerEvent<HTMLButtonElement>, axis: Axis, index: number) => {
    const rail = (axis === 'cols' ? colsRef.current : rowsRef.current);
    if (!rail) return;
    dragRef.current = {
      axis,
      index,
      startPos: axis === 'cols' ? e.clientX : e.clientY,
      rect: rail.getBoundingClientRect(),
      original: structuredClone(grid),
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
    const at = handleAt(grid, axis, index);
    onGuide({ axis, at });
    setBadge({ axis, at, text: `${axis === 'cols' ? '열' : '행'} 전체 ${grid[axis][index].toFixed(1)}mm` });
  };

  const onTrackPointerMove = (e: PointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const { axis, index, original, rect, startPos } = d;
    const total = sum(original[axis]);
    const length = axis === 'cols' ? rect.width : rect.height;
    const rawDelta = ((axis === 'cols' ? e.clientX : e.clientY) - startPos) * total / Math.max(1, length);
    const snap = (value: number) => e.shiftKey || e.altKey ? Math.round(value / 5) * 5 : Math.round(value * 10) / 10;
    const other = index < original[axis].length - 1 ? index + 1 : index - 1;
    const max = original[axis][index] + original[axis][other] - GRID_MIN_MM;
    const targetSize = Math.max(GRID_MIN_MM, Math.min(max, snap(original[axis][index] + rawDelta)));
    try {
      const next = resizeGridTrack(original, axis, index, targetSize);
      d.moved = Math.abs(rawDelta) > 0.01;
      applyGrid(next, d.moved);
      const at = handleAt(next, axis, index);
      onGuide({ axis, at });
      setBadge({ axis, at, text: `${axis === 'cols' ? '열' : '행'} 전체 ${next[axis][index].toFixed(1)}mm` });
    } catch { /* out of range */ }
  };

  const finishDrag = () => {
    const d = dragRef.current;
    if (!d) return;
    dragRef.current = null;
    setBadge(null);
    onGuide(null);
    if (d.moved) checkpoint();
  };

  const cancelDrag = () => {
    const d = dragRef.current;
    if (!d) return;
    dragRef.current = null;
    setBadge(null);
    onGuide(null);
    applyGrid(d.original, false);
  };

  const onTrackKeyDown = (e: KeyboardEvent<HTMLButtonElement>, axis: Axis, index: number) => {
    const back = axis === 'cols' ? 'ArrowLeft' : 'ArrowUp';
    const forward = axis === 'cols' ? 'ArrowRight' : 'ArrowDown';
    if (e.key !== back && e.key !== forward) return;
    e.preventDefault();
    const step = (e.key === forward ? 1 : -1) * (e.shiftKey ? 5 : 0.1);
    const current = get().draft.grid;
    try {
      const next = resizeGridTrack(current, axis, index, current[axis][index] + step);
      applyGrid(next, true);
      checkpoint();
      onGuide({ axis, at: handleAt(next, axis, index) });
    } catch { /* at limit */ }
  };

  const toggleMenu = (popoverId: string, trigger: HTMLElement) => {
    positionPopover(document.getElementById(popoverId), trigger);
  };

  const closePopover = (popoverId: string) => {
    const el = document.getElementById(popoverId) as (HTMLElement & { hidePopover?: () => void }) | null;
    el?.hidePopover?.();
  };

  const renderAxisRail = (axis: Axis) => {
    const sizes = grid[axis];
    const isCols = axis === 'cols';
    const total = sum(sizes);
    const style: CSSProperties = isCols
      ? { gridTemplateColumns: sizes.map(n => `minmax(0,${n}fr)`).join(' ') }
      : { gridTemplateRows: sizes.map(n => `minmax(0,${n}fr)`).join(' ') };

    return (
      <div
        className={isCols ? 'grid-tracks-cols' : 'grid-tracks-rows'}
        ref={isCols ? colsRef : rowsRef}
        style={style}
        aria-label={isCols ? '열 전체 너비 조절 막대' : '행 전체 높이 조절 막대'}
      >
        {sizes.map((size, i) => {
          const popoverId = `grid-track-pop-${axis}`;
          return (
            <button
              key={i}
              type="button"
              className="grid-track-label"
              title={`${i + 1}${isCols ? '열 전체 너비' : '행 전체 높이'} ${size.toFixed(1)}mm (클릭하여 입력)`}
              popoverTarget={popoverId}
              disabled={sizes.length <= 1}
              onClick={e => {
                setOpenTrack({ axis, index: i });
                toggleMenu(popoverId, e.currentTarget);
              }}
            >
              <b>{i + 1}{isCols ? '열' : '행'}</b>
              <small>{size.toFixed(1)}</small>
            </button>
          );
        })}
        {sizes.slice(0, -1).map((_, i) => {
          const at = sum(sizes.slice(0, i + 1)) / total * 100;
          const posStyle: CSSProperties = isCols ? { left: `${at}%` } : { top: `${at}%` };
          return (
            <button
              key={`handle-${i}`}
              type="button"
              className={`grid-track-handle grid-track-handle-${axis}`}
              data-grid-track={axis}
              data-track-index={i}
              style={posStyle}
              aria-label={`${i + 1}${isCols ? '열과 ' + (i + 2) + '열' : '행과 ' + (i + 2) + '행'} 전체 경계 조절`}
              title={`끌어서 ${isCols ? '열 전체 너비' : '행 전체 높이'} 한 번에 조절 (Shift: 5mm 간격)`}
              onPointerEnter={() => { if (!dragRef.current) onGuide({ axis, at }); }}
              onPointerLeave={() => { if (!dragRef.current) onGuide(null); }}
              onFocus={() => onGuide({ axis, at })}
              onBlur={() => { if (!dragRef.current) onGuide(null); }}
              onPointerDown={e => onTrackPointerDown(e, axis, i)}
              onPointerMove={onTrackPointerMove}
              onPointerUp={finishDrag}
              onPointerCancel={cancelDrag}
              onKeyDown={e => onTrackKeyDown(e, axis, i)}
            />
          );
        })}
        {badge && badge.axis === axis && (
          <div
            className={`grid-resize-badge grid-track-badge-${axis}`}
            style={isCols ? { left: `${badge.at}%` } : { top: `${badge.at}%` }}
            aria-hidden="true"
          >
            {badge.text}
          </div>
        )}
        <div id={`grid-track-pop-${axis}`} className="grid-track-popover" popover="auto" role="dialog" aria-label={isCols ? '열 전체 크기 입력' : '행 전체 크기 입력'}>
          {openTrack && openTrack.axis === axis && grid[axis][openTrack.index] !== undefined && (
            <>
              <NumField
                key={`${axis}-${openTrack.index}-${grid[axis][openTrack.index]}`}
                id={`track-input-${axis}`}
                label={`전체 ${openTrack.index + 1}${isCols ? '열 너비' : '행 높이'}`}
                unit="mm"
                min={GRID_MIN_MM}
                value={grid[axis][openTrack.index].toFixed(1)}
                onCommit={value => setTrackSize(axis, openTrack.index, value)}
              />
              <button
                type="button"
                className="btn btn-sm btn-subtle"
                onClick={() => {
                  equalizeAxis(axis);
                  closePopover(`grid-track-pop-${axis}`);
                }}
              >
                <IconEqual size={14} stroke={1.75} aria-hidden="true" />
                {isCols ? '열 균등' : '행 균등'}
              </button>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      <button
        type="button"
        className="grid-tracks-corner"
        popoverTarget="grid-track-menu"
        aria-label="행 열 전체 도구"
        title="모든 행/열 균등 배분 및 크기 조절 안내"
        onClick={e => toggleMenu('grid-track-menu', e.currentTarget)}
      >
        <IconLayoutGrid size={14} stroke={1.75} aria-hidden="true" />
      </button>
      <div id="grid-track-menu" className="grid-track-popover grid-track-menu" popover="auto" role="menu" aria-label="행 열 균등 배분">
        <button
          type="button"
          className="btn btn-sm btn-subtle"
          disabled={grid.cols.length <= 1}
          onClick={() => { equalizeAxis('cols'); closePopover('grid-track-menu'); }}
        >
          <IconEqual size={14} stroke={1.75} aria-hidden="true" />
          모든 열 너비 균등
        </button>
        <button
          type="button"
          className="btn btn-sm btn-subtle"
          disabled={grid.rows.length <= 1}
          onClick={() => { equalizeAxis('rows'); closePopover('grid-track-menu'); }}
        >
          <IconEqual size={14} stroke={1.75} aria-hidden="true" />
          모든 행 높이 균등
        </button>
        <div className="grid-track-help">
          <p>바깥쪽 막대: 열과 행 전체를 한 번에 조절</p>
          <p>안쪽 경계선: 해당 셀 하나만 따로 조절</p>
        </div>
      </div>
      {renderAxisRail('cols')}
      {renderAxisRail('rows')}
    </>
  );
}
