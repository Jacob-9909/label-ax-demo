/**
 * Free layout canvas. Drag a block to move it (edges snap to the label and other blocks, guides show the
 * alignment), drag the right, bottom or corner handle of the selected block to resize it.
 */
import { useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { snapBlock } from '@/lib/geometry';
import { fieldName, fitsFree, freeConflicts, num, numericBoxes, round1, slotSampleValue, type TemplateDraft } from './model';
import { useStudio } from './StudioContext';

interface Drag { i: number; startX: number; startY: number; x: number; y: number; box: DOMRect }
interface Resize { i: number; dir: 'e' | 's' | 'se'; startX: number; startY: number; width: number; height: number; box: DOMRect }

/** Where the dragged block lines up with the label edges, centre or another block. */
function snapGuides(draft: TemplateDraft, i: number) {
  const item = draft.elements[i];
  if (!item) return { x: undefined, y: undefined };
  const w = Number(draft.width), h = Number(draft.height), xs = [0, w, w / 2], ys = [0, h, h / 2];
  draft.elements.forEach((e, j) => { if (j !== i) { xs.push(Number(e.x), Number(e.x) + Number(e.width)); ys.push(Number(e.y), Number(e.y) + Number(e.height)); } });
  const x = Number(item.x), y = Number(item.y), iw = Number(item.width), ih = Number(item.height);
  const hit = (values: number[], guides: number[]) => values.map(v => guides.find(g => Math.abs(g - v) < 0.05)).find(v => v !== undefined);
  return { x: hit([x, x + iw, x + iw / 2], xs), y: hit([y, y + ih, y + ih / 2], ys) };
}

export function FreeCanvas() {
  const { s, get, update, edit, sample, preview, selectElement, addFreeElement, busy, draggedField, dropTarget, setDropTarget } = useStudio();
  const { draft, freeSelection } = s;
  const w = num(draft.width, 90), h = num(draft.height, 52);
  const conflicts = freeConflicts(draft);
  const canvasRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const resize = useRef<Resize | null>(null);
  const [guideFor, setGuideFor] = useState<number | null>(null);
  const { warnings, mode: warningMode } = preview.preview;
  const overflow = (i: number) => warningMode === 'free' && warnings.some(x => x.kind === 'element' && x.index === i);
  const guides = guideFor === null ? null : snapGuides(draft, guideFor);

  const onBlockPointerDown = (e: PointerEvent<HTMLButtonElement>, i: number) => {
    if ((e.target as HTMLElement).closest('[data-resize]') || e.button !== 0) return;
    const item = get().draft.elements[i];
    drag.current = { i, startX: e.clientX, startY: e.clientY, x: Number(item.x), y: Number(item.y), box: canvasRef.current!.getBoundingClientRect() };
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
  };

  const onHandlePointerDown = (e: PointerEvent<HTMLSpanElement>, i: number, dir: Resize['dir']) => {
    if (busy) return;
    const el = get().draft.elements[i];
    resize.current = { i, dir, startX: e.clientX, startY: e.clientY, width: Number(el.width), height: Number(el.height), box: canvasRef.current!.getBoundingClientRect() };
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
    e.stopPropagation();
  };

  const onPointerMove = (e: PointerEvent) => {
    const current = get().draft, dw = Number(current.width), dh = Number(current.height);
    const r = resize.current;
    if (r) {
      const el = current.elements[r.i];
      const snap = (value: number, edges: number[]) => edges.find(g => Math.abs(g - value) <= 0.8) ?? round1(value);
      const others = current.elements.filter((_, j) => j !== r.i);
      const xEdges = [dw, ...others.flatMap(o => [Number(o.x), Number(o.x) + Number(o.width)])];
      const yEdges = [dh, ...others.flatMap(o => [Number(o.y), Number(o.y) + Number(o.height)])];
      let width = Number(el.width), height = Number(el.height);
      if (r.dir !== 's') {
        const next = r.width + (e.clientX - r.startX) * dw / r.box.width;
        width = e.shiftKey || e.altKey ? Math.round(next / 5) * 5 : round1(snap(Number(el.x) + next, xEdges) - Number(el.x));
      }
      if (r.dir !== 'e') {
        const next = r.height + (e.clientY - r.startY) * dh / r.box.height;
        height = e.shiftKey || e.altKey ? Math.round(next / 5) * 5 : round1(snap(Number(el.y) + next, yEdges) - Number(el.y));
      }
      if (!fitsFree(current, r.i, { x: Number(el.x), y: Number(el.y), width, height })) return;
      edit(d => { Object.assign(d.elements[r.i], { width, height }); }, true);
      return;
    }
    const g = drag.current;
    if (!g) return;
    const x = g.x + (e.clientX - g.startX) * dw / g.box.width, y = g.y + (e.clientY - g.startY) * dh / g.box.height;
    const item = current.elements[g.i];
    const rounded = { x: Math.round(x / 5) * 5, y: Math.round(y / 5) * 5 };
    const position = e.shiftKey || e.altKey
      ? (fitsFree(current, g.i, { ...rounded, width: Number(item.width), height: Number(item.height) }) ? rounded : null)
      : snapBlock(numericBoxes(current.elements), g.i, x, y, dw, dh);
    if (!position) return;
    edit(d => { Object.assign(d.elements[g.i], position); }, true);
    setGuideFor(g.i);
  };

  const onPointerUp = () => {
    const target = resize.current?.i ?? drag.current?.i;
    resize.current = null;
    drag.current = null;
    setGuideFor(null);
    if (target !== undefined) selectElement(target);
  };
  const onPointerCancel = () => {
    if (!resize.current && !drag.current) return;
    resize.current = null;
    drag.current = null;
    setGuideFor(null);
    update(prev => prev);
  };

  return (
    <div className={dropTarget === 'canvas' ? 'template-canvas field-drop' : 'template-canvas'} id="tpl-canvas" ref={canvasRef}
      onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel}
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
        const selected = freeSelection === i;
        const classes = ['template-element', selected && 'selected', conflicts.has(i) && 'conflict', overflow(i) && 'overflow'].filter(Boolean).join(' ');
        const style: CSSProperties = {
          left: `${Number(item.x) / w * 100}%`, top: `${Number(item.y) / h * 100}%`,
          width: `${Number(item.width) / w * 100}%`, height: `${Number(item.height) / h * 100}%`, textAlign: item.align,
        };
        return (
          <button key={i} type="button" className={classes} data-drag-element={i} aria-pressed={selected}
            aria-label={`${fieldName(item.key)} 블록, 왼쪽 ${item.x} 위 ${item.y} mm`} title="끌어서 이동, 방향키로 1mm씩 이동" style={style}
            onPointerDown={e => onBlockPointerDown(e, i)} onClick={e => { if (e.detail === 0) selectElement(i); }}>
            <span className="el-text">{item.label + slotSampleValue(item, sample)}</span>
            {selected && (['e', 's', 'se'] as const).map(dir => (
              <span key={dir} className={`resize-handle ${dir}`} data-resize={dir} aria-hidden="true" onPointerDown={e => onHandlePointerDown(e, i, dir)} />
            ))}
          </button>
        );
      })}
      <span className="snap-guide x" hidden={guides?.x === undefined} style={guides?.x !== undefined ? { left: `${guides.x / w * 100}%` } : undefined} />
      <span className="snap-guide y" hidden={guides?.y === undefined} style={guides?.y !== undefined ? { top: `${guides.y / h * 100}%` } : undefined} />
    </div>
  );
}
