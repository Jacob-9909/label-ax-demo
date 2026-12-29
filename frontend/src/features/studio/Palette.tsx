import { IconArrowDown, IconArrowUp, IconGripVertical, IconListDetails } from '@tabler/icons-react';
import { useRef, useState } from 'react';
import type { CellKey } from '@/lib/types';
import { FIELD_ENTRIES, fieldName, freeConflicts, MAX_BLOCKS, slotSampleValue } from './model';
import { useStudio } from './StudioContext';

/** 항목: fields to click into the selected cell (grid) or add as a block (free), or drag onto the canvas. */
export function Palette() {
  const { s, assignField, draggedField, setDropTarget } = useStudio();
  const grid = s.mode === 'grid';
  const used = new Set<CellKey>((grid ? s.draft.grid.cells : s.draft.elements).map(slot => slot.key));
  const full = !grid && s.draft.elements.length >= MAX_BLOCKS;

  return (
    <section className="ribbon-group studio-palette" aria-labelledby="ribbon-fields">
      <div className="field-palette">
        {FIELD_ENTRIES.map(([key, name]) => {
          const isUsed = used.has(key);
          const required = key !== 'static' && key !== 'label_copy';
          const missing = required && !isUsed;
          return (
            <button key={key} type="button" className={`field-chip${isUsed ? ' used' : missing ? ' missing' : ''}`} data-palette={key} draggable disabled={full}
              title={missing && key === 'kc' ? 'KC 대상 상품에 필요한 항목' : grid ? `선택한 셀에 ${name} 배치` : `${name} 블록 추가`}
              onClick={() => assignField(key)}
              onDragStart={e => { draggedField.current = key; e.dataTransfer.effectAllowed = 'copy'; e.dataTransfer.setData('text/plain', key); }}
              onDragEnd={() => { draggedField.current = null; setDropTarget(null); }}>
              <span>{name}</span>
              {isUsed && <span className="sr-only">배치됨</span>}
              {missing && <span className="sr-only">{key === 'kc' ? '미배치, KC 대상 상품에 필요' : '미배치'}</span>}
            </button>
          );
        })}
      </div>
      <div className="palette-caption">
        <h3 id="ribbon-fields">항목</h3>
        {!grid && <button type="button" className="palette-status" popoverTarget="studio-block-order" title="블록 순서" aria-label="블록 순서">
          <IconListDetails size={14} stroke={1.75} aria-hidden="true" />
        </button>}
      </div>
      {!grid && <div className="ribbon-popover" id="studio-block-order" popover="auto"><Layers /></div>}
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
          const selected = s.freeSelection.includes(i);
          const classes = ['layer', selected && 'selected', conflicts.has(i) && 'conflict', over === i && 'block-drop-target', dragging === i && 'dragging-block'].filter(Boolean).join(' ');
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
              <button type="button" className="layer-name" data-select-element={i} aria-pressed={selected}
                onClick={e => selectElement(i, 'layer', e.shiftKey || e.ctrlKey || e.metaKey ? 'toggle' : 'replace')}>
                <b>{fieldName(el.key)}</b><small>{el.label + slotSampleValue(el, sample)}</small>
              </button>
              <span className="layer-order">
                <button type="button" className="btn btn-quiet btn-sm btn-icon" data-move-block={i} data-direction="-1" aria-label={`${i + 1}번째 항목 위로 이동`} disabled={i === 0}
                  onClick={() => moveBlock(i, i - 1)}><IconArrowUp size={14} stroke={1.75} aria-hidden="true" /></button>
                <button type="button" className="btn btn-quiet btn-sm btn-icon" data-move-block={i} data-direction="1" aria-label={`${i + 1}번째 항목 아래로 이동`} disabled={i === list.length - 1}
                  onClick={() => moveBlock(i, i + 1)}><IconArrowDown size={14} stroke={1.75} aria-hidden="true" /></button>
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
