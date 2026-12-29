/**
 * Free layout canvas.
 * - Click or drag empty space (marquee) to select one or multiple blocks; Shift/Ctrl/Cmd toggles.
 * - Drag selected block(s) to move together; edges snap with alignment guides.
 * - Drag e/s/se handles on a single block or multi-selection bounding box to resize.
 * - Drag outer right/bottom/corner handles on the canvas edge to resize the label itself
 *   (double-click or Enter fits the label tightly around its blocks).
 */
import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { snapBlock } from '@/lib/geometry';
import {
  fieldName, fitLabelToElements, fitsFree, freeConflicts, freeSelectionBounds,
  moveFreeSelection, num, numericBoxes, round1, scaleFreeSelection, slotSampleValue,
  type Box, type TemplateDraft,
} from './model';
import { useStudio } from './StudioContext';

type ResizeDir = 'e' | 's' | 'se';

type Gesture =
  | { kind: 'marquee'; startX: number; startY: number; rect: DOMRect; moved: boolean }
  | { kind: 'drag'; indices: number[]; startX: number; startY: number; original: TemplateDraft; rect: DOMRect; moved: boolean }
  | { kind: 'resize'; i: number; dir: ResizeDir; startX: number; startY: number; original: TemplateDraft; rect: DOMRect; moved: boolean }
  | { kind: 'group-resize'; indices: number[]; dir: ResizeDir; startX: number; startY: number; original: TemplateDraft; bounds: Box; rect: DOMRect; moved: boolean }
  | { kind: 'label-resize'; dir: ResizeDir; startX: number; startY: number; startW: number; startH: number; startMmPx: number; original: TemplateDraft; moved: boolean };

interface LiveBadge { text: string; left: string; top: string; variant?: 'e' | 's' | 'se' | 'block' }

const overlap = (a: Box, b: Box) =>
  a.x < b.x + b.width - 0.001 && b.x < a.x + a.width - 0.001 && a.y < b.y + b.height - 0.001 && b.y < a.y + a.height - 0.001;

/** Where a box lines up with the label edges, centre or other blocks. */
function snapGuidesForBox(draft: TemplateDraft, box: Box, skip: Set<number>) {
  const w = Number(draft.width), h = Number(draft.height), xs = [0, w, w / 2], ys = [0, h, h / 2];
  draft.elements.forEach((e, j) => {
    if (!skip.has(j)) {
      xs.push(Number(e.x), Number(e.x) + Number(e.width));
      ys.push(Number(e.y), Number(e.y) + Number(e.height));
    }
  });
  const hit = (values: number[], guides: number[]) => values.map(v => guides.find(g => Math.abs(g - v) < 0.05)).find(v => v !== undefined);
  return {
    x: hit([box.x, box.x + box.width, box.x + box.width / 2], xs),
    y: hit([box.y, box.y + box.height, box.y + box.height / 2], ys),
  };
}

export function FreeCanvas() {
  const { s, get, update, edit, checkpoint, sample, preview, selectElement, selectElements, addFreeElement, busy, draggedField, dropTarget, setDropTarget, setMessage } = useStudio();
  const { draft, freeSelection } = s;
  const w = num(draft.width, 90), h = num(draft.height, 52);
  const conflicts = freeConflicts(draft);
  const canvasRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const [guides, setGuides] = useState<{ x?: number; y?: number } | null>(null);
  const [marquee, setMarquee] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const [badge, setBadge] = useState<LiveBadge | null>(null);
  const { warnings, mode: warningMode } = preview.preview;
  const overflow = (i: number) => warningMode === 'free' && warnings.some(x => x.kind === 'element' && x.index === i);
  const groupBounds = freeSelection.length >= 2 ? freeSelectionBounds(draft.elements, freeSelection) : null;

  const onCanvasPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || e.target !== e.currentTarget || busy) return;
    gesture.current = { kind: 'marquee', startX: e.clientX, startY: e.clientY, rect: canvasRef.current!.getBoundingClientRect(), moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
  };

  const onBlockPointerDown = (e: PointerEvent<HTMLButtonElement>, i: number) => {
    if ((e.target as HTMLElement).closest('[data-resize],[data-free-label-resize]') || e.button !== 0) return;
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      e.preventDefault();
      e.stopPropagation();
      selectElement(i, 'canvas', 'toggle');
      return;
    }
    const current = get();
    const indices = current.freeSelection.includes(i) ? current.freeSelection : [i];
    if (!current.freeSelection.includes(i)) selectElements([i]);
    gesture.current = {
      kind: 'drag',
      indices,
      startX: e.clientX,
      startY: e.clientY,
      original: structuredClone(current.draft),
      rect: canvasRef.current!.getBoundingClientRect(),
      moved: false,
    };
    canvasRef.current!.setPointerCapture(e.pointerId);
    e.preventDefault();
    e.stopPropagation();
  };

  const onHandlePointerDown = (e: PointerEvent<HTMLSpanElement>, i: number, dir: ResizeDir) => {
    if (busy || e.button !== 0) return;
    gesture.current = {
      kind: 'resize',
      i,
      dir,
      startX: e.clientX,
      startY: e.clientY,
      original: structuredClone(get().draft),
      rect: canvasRef.current!.getBoundingClientRect(),
      moved: false,
    };
    canvasRef.current!.setPointerCapture(e.pointerId);
    e.preventDefault();
    e.stopPropagation();
  };

  const onGroupHandlePointerDown = (e: PointerEvent<HTMLSpanElement>, dir: ResizeDir) => {
    if (busy || e.button !== 0) return;
    const current = get();
    const bounds = freeSelectionBounds(current.draft.elements, current.freeSelection);
    if (!bounds) return;
    gesture.current = {
      kind: 'group-resize',
      indices: [...current.freeSelection],
      dir,
      startX: e.clientX,
      startY: e.clientY,
      original: structuredClone(current.draft),
      bounds,
      rect: canvasRef.current!.getBoundingClientRect(),
      moved: false,
    };
    canvasRef.current!.setPointerCapture(e.pointerId);
    e.preventDefault();
    e.stopPropagation();
  };

  const onLabelHandlePointerDown = (e: PointerEvent<HTMLButtonElement>, dir: ResizeDir) => {
    if (busy || e.button !== 0) return;
    const current = get().draft;
    const startW = num(current.width, 90), startH = num(current.height, 52);
    const rect = canvasRef.current!.getBoundingClientRect();
    const startMmPx = rect.width / Math.max(1, startW);
    gesture.current = {
      kind: 'label-resize',
      dir,
      startX: e.clientX,
      startY: e.clientY,
      startW,
      startH,
      startMmPx: startMmPx > 0 ? startMmPx : 4,
      original: structuredClone(current),
      moved: false,
    };
    canvasRef.current!.setPointerCapture(e.pointerId);
    e.preventDefault();
    e.stopPropagation();
    setBadge({
      text: dir === 'e' ? `라벨 가로 ${startW.toFixed(1)}mm` : dir === 's' ? `라벨 세로 ${startH.toFixed(1)}mm` : `라벨 ${startW.toFixed(1)} × ${startH.toFixed(1)}mm`,
      left: dir === 's' ? '50%' : '100%',
      top: dir === 'e' ? '50%' : '100%',
      variant: dir,
    });
  };

  const onPointerMove = (e: PointerEvent) => {
    const g = gesture.current;
    if (!g) return;

    if (g.kind === 'marquee') {
      if (Math.hypot(e.clientX - g.startX, e.clientY - g.startY) < 4 && !g.moved) return;
      g.moved = true;
      const clampX = (x: number) => Math.max(0, Math.min(g.rect.width, x - g.rect.left));
      const clampY = (y: number) => Math.max(0, Math.min(g.rect.height, y - g.rect.top));
      const x0 = clampX(g.startX), y0 = clampY(g.startY), x1 = clampX(e.clientX), y1 = clampY(e.clientY);
      const left = Math.min(x0, x1) / Math.max(1, g.rect.width) * 100;
      const top = Math.min(y0, y1) / Math.max(1, g.rect.height) * 100;
      const width = Math.abs(x1 - x0) / Math.max(1, g.rect.width) * 100;
      const height = Math.abs(y1 - y0) / Math.max(1, g.rect.height) * 100;
      setMarquee({ left, top, width, height });
      const current = get().draft, dw = num(current.width, 90), dh = num(current.height, 52);
      const area: Box = { x: left / 100 * dw, y: top / 100 * dh, width: width / 100 * dw, height: height / 100 * dh };
      const hits = current.elements.flatMap((item, i) =>
        overlap(area, { x: Number(item.x), y: Number(item.y), width: Number(item.width), height: Number(item.height) }) ? [i] : [],
      );
      selectElements(hits);
      return;
    }

    if (g.kind === 'label-resize') {
      const snap = (value: number) => (e.shiftKey || e.altKey ? Math.round(value / 5) * 5 : round1(value));
      const nextW = g.dir === 's' ? g.startW : Math.max(5, Math.min(190, snap(g.startW + (e.clientX - g.startX) / g.startMmPx)));
      const nextH = g.dir === 'e' ? g.startH : Math.max(5, Math.min(130, snap(g.startH + (e.clientY - g.startY) / g.startMmPx)));
      g.moved = nextW !== g.startW || nextH !== g.startH;
      edit(d => { d.width = round1(nextW); d.height = round1(nextH); }, true);
      setBadge({
        text: g.dir === 'e' ? `라벨 가로 ${nextW.toFixed(1)}mm` : g.dir === 's' ? `라벨 세로 ${nextH.toFixed(1)}mm` : `라벨 ${nextW.toFixed(1)} × ${nextH.toFixed(1)}mm`,
        left: g.dir === 's' ? '50%' : '100%',
        top: g.dir === 'e' ? '50%' : '100%',
        variant: g.dir,
      });
      return;
    }

    const dw = Number(g.original.width), dh = Number(g.original.height);

    if (g.kind === 'resize') {
      const el = g.original.elements[g.i];
      const origX = Number(el.x), origY = Number(el.y), origW = Number(el.width), origH = Number(el.height);
      const snap = (value: number, edges: number[]) => edges.find(edge => Math.abs(edge - value) <= 0.8) ?? round1(value);
      const others = g.original.elements.filter((_, j) => j !== g.i);
      const xEdges = [dw, ...others.flatMap(o => [Number(o.x), Number(o.x) + Number(o.width)])];
      const yEdges = [dh, ...others.flatMap(o => [Number(o.y), Number(o.y) + Number(o.height)])];
      let width = origW, height = origH;
      if (g.dir !== 's') {
        const next = origW + (e.clientX - g.startX) * dw / Math.max(1, g.rect.width);
        width = Math.max(1, e.shiftKey || e.altKey ? Math.round(next / 5) * 5 : round1(snap(origX + next, xEdges) - origX));
      }
      if (g.dir !== 'e') {
        const next = origH + (e.clientY - g.startY) * dh / Math.max(1, g.rect.height);
        height = Math.max(1, e.shiftKey || e.altKey ? Math.round(next / 5) * 5 : round1(snap(origY + next, yEdges) - origY));
      }
      const nextBox: Box = { x: origX, y: origY, width, height };
      const wasConflict = freeConflicts(g.original).has(g.i);
      let allowed = fitsFree(g.original, g.i, nextBox);
      if (!allowed && wasConflict && width >= 1 && height >= 1) {
        const origBox: Box = { x: origX, y: origY, width: origW, height: origH };
        const noNewOverlap = g.original.elements.every((o, j) => {
          if (j === g.i) return true;
          const ob: Box = { x: Number(o.x), y: Number(o.y), width: Number(o.width), height: Number(o.height) };
          return overlap(origBox, ob) || !overlap(nextBox, ob);
        });
        const notWorseX = origX + width <= Math.max(dw + 0.001, origX + origW + 0.001);
        const notWorseY = origY + height <= Math.max(dh + 0.001, origY + origH + 0.001);
        allowed = noNewOverlap && notWorseX && notWorseY;
      }
      if (!allowed) return;
      g.moved = width !== origW || height !== origH;
      edit(d => { Object.assign(d.elements[g.i], { width, height }); }, true);
      setBadge({ text: `${width.toFixed(1)} × ${height.toFixed(1)}mm`, left: `${(origX + width / 2) / dw * 100}%`, top: `${origY / dh * 100}%`, variant: 'block' });
      return;
    }

    if (g.kind === 'group-resize') {
      const b = g.bounds;
      const snap = (value: number) => (e.shiftKey || e.altKey ? Math.round(value / 5) * 5 : round1(value));
      const targetW = g.dir === 's' ? b.width : Math.max(1, snap(b.width + (e.clientX - g.startX) * dw / Math.max(1, g.rect.width)));
      const targetH = g.dir === 'e' ? b.height : Math.max(1, snap(b.height + (e.clientY - g.startY) * dh / Math.max(1, g.rect.height)));
      const scaled = scaleFreeSelection(g.original, g.indices, { x: b.x, y: b.y, width: targetW, height: targetH });
      if (!scaled) return;
      g.moved = targetW !== b.width || targetH !== b.height;
      edit(d => { d.elements = scaled; }, true);
      setBadge({
        text: `선택 ${g.indices.length}개 ${targetW.toFixed(1)} × ${targetH.toFixed(1)}mm`,
        left: `${(b.x + targetW / 2) / dw * 100}%`,
        top: `${b.y / dh * 100}%`,
        variant: 'block',
      });
      return;
    }

    // drag (single or multi)
    const dx = (e.clientX - g.startX) * dw / Math.max(1, g.rect.width);
    const dy = (e.clientY - g.startY) * dh / Math.max(1, g.rect.height);
    if (Math.hypot(e.clientX - g.startX, e.clientY - g.startY) < 2 && !g.moved) return;
    g.moved = true;

    if (g.indices.length === 1) {
      const idx = g.indices[0], item = g.original.elements[idx];
      const iw = Number(item.width), ih = Number(item.height);
      const x = Number(item.x) + dx, y = Number(item.y) + dy;
      const rounded = { x: Math.round(x / 5) * 5, y: Math.round(y / 5) * 5 };
      let position = e.shiftKey || e.altKey
        ? (fitsFree(g.original, idx, { ...rounded, width: iw, height: ih }) ? rounded : null)
        : snapBlock(numericBoxes(g.original.elements), idx, x, y, dw, dh);
      if (!position && freeConflicts(g.original).has(idx)) {
        const clamp = (v: number, size: number, limit: number) =>
          size <= limit ? Math.max(0, Math.min(limit - size, v)) : Math.max(limit - size, Math.min(0, v));
        position = { x: round1(clamp(x, iw, dw)), y: round1(clamp(y, ih, dh)) };
      }
      if (!position) return;
      edit(d => { Object.assign(d.elements[idx], position); }, true);
      setGuides(snapGuidesForBox(g.original, { ...position, width: iw, height: ih }, new Set([idx])));
      setBadge({ text: `${position.x.toFixed(1)}, ${position.y.toFixed(1)}mm`, left: `${(position.x + iw / 2) / dw * 100}%`, top: `${position.y / dh * 100}%`, variant: 'block' });
      return;
    }

    const moved = moveFreeSelection(g.original, g.indices, dx, dy, e.shiftKey || e.altKey);
    if (!moved) return;
    const nextBounds = freeSelectionBounds(moved, g.indices);
    edit(d => { d.elements = moved; }, true);
    if (nextBounds) {
      setGuides(snapGuidesForBox(g.original, nextBounds, new Set(g.indices)));
      setBadge({ text: `선택 ${g.indices.length}개 이동`, left: `${(nextBounds.x + nextBounds.width / 2) / dw * 100}%`, top: `${nextBounds.y / dh * 100}%`, variant: 'block' });
    }
  };

  const onPointerUp = () => {
    const g = gesture.current;
    if (!g) return;
    gesture.current = null;
    setGuides(null);
    setMarquee(null);
    setBadge(null);
    if (g.kind === 'marquee') {
      if (!g.moved) selectElements([]);
      return;
    }
    if (g.moved) checkpoint();
  };

  const onPointerCancel = () => {
    const g = gesture.current;
    if (!g) return;
    gesture.current = null;
    setGuides(null);
    setMarquee(null);
    setBadge(null);
    if (g.kind === 'marquee') return;
    update(prev => ({ ...prev, draft: g.original }), true);
  };

  const fitLabel = () => {
    const current = get().draft;
    const next = fitLabelToElements(current);
    if (!next) return;
    edit(d => { d.width = next.width; d.height = next.height; });
    setMessage(`라벨 크기를 ${next.width.toFixed(1)} × ${next.height.toFixed(1)}mm로 맞췄습니다.`);
  };

  const onLabelHandleKeyDown = (e: KeyboardEvent<HTMLButtonElement>, dir: ResizeDir) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      fitLabel();
      return;
    }
    const step = e.shiftKey ? 5 : 0.1;
    let dw = 0, dh = 0;
    if (dir !== 's' && e.key === 'ArrowLeft') dw = -step;
    if (dir !== 's' && e.key === 'ArrowRight') dw = step;
    if (dir !== 'e' && e.key === 'ArrowUp') dh = -step;
    if (dir !== 'e' && e.key === 'ArrowDown') dh = step;
    if (!dw && !dh) return;
    e.preventDefault();
    const current = get().draft;
    const nextW = round1(Math.max(5, Math.min(190, num(current.width, 90) + dw)));
    const nextH = round1(Math.max(5, Math.min(130, num(current.height, 52) + dh)));
    edit(d => { d.width = nextW; d.height = nextH; });
  };

  return (
    <div className={dropTarget === 'canvas' ? 'template-canvas field-drop' : 'template-canvas'} id="tpl-canvas" ref={canvasRef}
      onPointerDown={onCanvasPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel}
      onDragOver={e => { if (draggedField.current === null) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setDropTarget('canvas'); }}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropTarget(null); }}
      onDrop={e => {
        const key = draggedField.current;
        if (key === null) return;
        draggedField.current = null;
        setDropTarget(null);
        if (key === 'empty') return;
        e.preventDefault();
        const rect = e.currentTarget.getBoundingClientRect();
        addFreeElement(key, { x: (e.clientX - rect.left) / rect.width * w, y: (e.clientY - rect.top) / rect.height * h });
      }}>
      {draft.elements.map((item, i) => {
        const selected = freeSelection.includes(i);
        const showSingleHandles = selected && freeSelection.length === 1;
        const classes = ['template-element', selected && 'selected', conflicts.has(i) && 'conflict', overflow(i) && 'overflow'].filter(Boolean).join(' ');
        const style: CSSProperties = {
          left: `${Number(item.x) / w * 100}%`, top: `${Number(item.y) / h * 100}%`,
          width: `${Number(item.width) / w * 100}%`, height: `${Number(item.height) / h * 100}%`, textAlign: item.align,
        };
        return (
          <button key={i} type="button" className={classes} data-drag-element={i} aria-pressed={selected}
            aria-label={`${fieldName(item.key)} 블록, 왼쪽 ${item.x} 위 ${item.y} mm`} title="끌어서 이동, Shift 또는 Ctrl 클릭으로 다중 선택" style={style}
            onPointerDown={e => onBlockPointerDown(e, i)}
            onClick={e => { if (e.detail === 0) selectElement(i, 'canvas', e.shiftKey || e.ctrlKey || e.metaKey ? 'toggle' : 'replace'); }}>
            <span className="el-text">{item.label + slotSampleValue(item, sample)}</span>
            {showSingleHandles && (['e', 's', 'se'] as const).map(dir => (
              <span key={dir} className={`resize-handle ${dir}`} data-resize={dir} aria-hidden="true" onPointerDown={e => onHandlePointerDown(e, i, dir)} />
            ))}
          </button>
        );
      })}
      {groupBounds && (
        <div
          className="free-group-box"
          style={{
            left: `${groupBounds.x / w * 100}%`,
            top: `${groupBounds.y / h * 100}%`,
            width: `${groupBounds.width / w * 100}%`,
            height: `${groupBounds.height / h * 100}%`,
          }}
        >
          {(['e', 's', 'se'] as const).map(dir => (
            <span key={dir} className={`resize-handle ${dir}`} data-group-resize={dir} aria-hidden="true"
              title="끌어서 선택한 블록 전체 크기 조절" onPointerDown={e => onGroupHandlePointerDown(e, dir)} />
          ))}
        </div>
      )}
      {marquee && (
        <div
          className="free-marquee"
          style={{ left: `${marquee.left}%`, top: `${marquee.top}%`, width: `${marquee.width}%`, height: `${marquee.height}%` }}
          aria-hidden="true"
        />
      )}
      {(['e', 's', 'se'] as const).map(dir => (
        <button
          key={dir}
          type="button"
          className={`free-label-handle free-label-handle-${dir}`}
          data-free-label-resize={dir}
          aria-label={dir === 'e' ? '라벨 가로 크기 조절' : dir === 's' ? '라벨 세로 크기 조절' : '라벨 가로 세로 크기 조절'}
          title={dir === 'e' ? '끌어서 라벨 가로 조절 / 더블클릭으로 내용에 맞춤' : dir === 's' ? '끌어서 라벨 세로 조절 / 더블클릭으로 내용에 맞춤' : '끌어서 라벨 가로 세로 조절 / 더블클릭으로 내용에 맞춤'}
          onPointerDown={e => onLabelHandlePointerDown(e, dir)}
          onKeyDown={e => onLabelHandleKeyDown(e, dir)}
          onDoubleClick={e => { e.stopPropagation(); fitLabel(); }}
          onClick={e => e.stopPropagation()}
        />
      ))}
      <span className="snap-guide x" hidden={guides?.x === undefined} style={guides?.x !== undefined ? { left: `${guides.x / w * 100}%` } : undefined} />
      <span className="snap-guide y" hidden={guides?.y === undefined} style={guides?.y !== undefined ? { top: `${guides.y / h * 100}%` } : undefined} />
      {badge && (
        <div
          className={`grid-resize-badge free-badge${badge.variant ? ` free-badge-${badge.variant}` : ''}`}
          style={{ left: badge.left, top: badge.top }}
          aria-hidden="true"
        >
          {badge.text}
        </div>
      )}
    </div>
  );
}
