import { IconAlertTriangle, IconArrowDown, IconArrowUp, IconCheck, IconCircleCheck, IconEraser, IconGripVertical, IconListDetails } from '@tabler/icons-react';
import { useRef, useState } from 'react';
import type { CellKey, FieldKey } from '@/lib/types';
import { TEMPLATE_FIELD_NAMES } from '@/features/workspace/products';
import { FIELD_ENTRIES, fieldName, freeConflicts, MAX_BLOCKS, slotSampleValue } from './model';
import { useStudio } from './StudioContext';

/** 항목: fields to click into the selected cell (grid) or add as a block (free), or drag onto the canvas. */
export function Palette() {
  const { s, assignField, draggedField, setDropTarget } = useStudio();
  const grid = s.mode === 'grid';
  const used = new Set<CellKey>((grid ? s.draft.grid.cells : s.draft.elements).map(slot => slot.key));
  const missing = (Object.keys(TEMPLATE_FIELD_NAMES) as FieldKey[]).filter(k => k !== 'static' && k !== 'kc' && k !== 'label_copy' && !used.has(k));
  const entries: [CellKey, string][] = [...FIELD_ENTRIES, ...(grid ? [['empty', '셀 비우기'] as [CellKey, string]] : [])];
  const full = !grid && s.draft.elements.length >= MAX_BLOCKS;

  return (
    <section className="studio-section">
      <div className="studio-section-head"><h3><IconListDetails size={15} stroke={1.75} aria-hidden="true" />항목</h3></div>
      <p className="studio-hint">{grid ? '셀을 선택하고 항목을 누르거나 셀로 끌어 놓으세요.' : '항목을 눌러 추가하거나 원하는 위치로 끌어 놓으세요.'}</p>
      <div className="field-palette">
        {entries.map(([key, name]) => {
          const isUsed = used.has(key) && key !== 'empty';
          return (
            <button key={key} type="button" className={`field-chip${isUsed ? ' used' : ''}${key === 'empty' ? ' empty' : ''}`} data-palette={key} draggable disabled={full}
              title={grid ? (key === 'empty' ? '선택한 셀 비우기' : `선택한 셀을 ${name}(으)로 지정`) : `${name} 블록 추가`}
              onClick={() => assignField(key)}
              onDragStart={e => { draggedField.current = key; e.dataTransfer.effectAllowed = 'copy'; e.dataTransfer.setData('text/plain', key); }}
              onDragEnd={() => { draggedField.current = null; setDropTarget(null); }}>
              <span>{name}</span>
              {key === 'empty' ? <IconEraser size={14} stroke={1.75} aria-hidden="true" />
                : isUsed && <><span className="sr-only">배치됨</span><IconCheck size={14} stroke={2.25} aria-hidden="true" /></>}
            </button>
          );
        })}
      </div>
      {missing.length
        ? <p className="palette-note palette-missing"><IconAlertTriangle size={15} stroke={1.75} aria-hidden="true" /><span>라벨에 없는 항목: {missing.map(k => TEMPLATE_FIELD_NAMES[k]).join(', ')}</span></p>
        : <p className="palette-note palette-complete"><IconCircleCheck size={15} stroke={1.75} aria-hidden="true" /><span>모든 상품 항목이 들어 있습니다.</span></p>}
      {!used.has('kc') && <p className="studio-hint palette-kc">KC 대상 상품에 쓰려면 KC 번호 항목이 필요합니다.</p>}
    </section>
  );
}

/** 블록 순서: reading order of free blocks; drag a row or use the arrows to reorder. */
export function Layers() {
  const { s, sample, selectElement, moveBlock } = useStudio();
  const list = s.draft.elements, conflicts = freeConflicts(s.draft);
  const dragged = useRef<number | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const end = () => { dragged.current = null; setDragging(null); setOver(null); };

  return (
    <section className="studio-section">
      <div className="studio-section-head"><h3>블록 순서 <span className="section-count tabular">{list.length}/{MAX_BLOCKS}</span></h3></div>
      <ol className="layer-list">
        {list.map((el, i) => {
          const classes = ['layer', s.freeSelection === i && 'selected', conflicts.has(i) && 'conflict', over === i && 'block-drop-target', dragging === i && 'dragging-block'].filter(Boolean).join(' ');
          return (
            <li key={i} data-block-row={i} className={classes}
              onDragOver={e => { if (dragged.current === null) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOver(i); }}
              onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(o => (o === i ? null : o)); }}
              onDrop={e => { if (dragged.current === null) return; e.preventDefault(); const from = dragged.current; end(); moveBlock(from, i); }}>
              <button type="button" className="block-handle" draggable data-drag-block={i} aria-label={`${i + 1}번째 항목 끌어서 순서 변경`} title="끌어서 순서 변경"
                onDragStart={e => { dragged.current = i; setDragging(i); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(i)); }}
                onDragEnd={end}>
                <IconGripVertical size={16} stroke={1.75} aria-hidden="true" />
              </button>
              <button type="button" className="layer-name" data-select-element={i} aria-pressed={s.freeSelection === i} onClick={() => selectElement(i, 'layer')}>
                <b>{fieldName(el.key)}</b><small>{el.label + slotSampleValue(el, sample)}</small>
              </button>
              <span className="layer-order">
                <button type="button" className="btn btn-quiet btn-sm btn-icon" data-move-block={i} data-direction="-1" aria-label={`${i + 1}번째 항목 위로 이동`} disabled={i === 0}
                  onClick={() => moveBlock(i, i - 1)}><IconArrowUp size={15} stroke={1.75} aria-hidden="true" /></button>
                <button type="button" className="btn btn-quiet btn-sm btn-icon" data-move-block={i} data-direction="1" aria-label={`${i + 1}번째 항목 아래로 이동`} disabled={i === list.length - 1}
                  onClick={() => moveBlock(i, i + 1)}><IconArrowDown size={15} stroke={1.75} aria-hidden="true" /></button>
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
