import {
  IconArrowBackUp, IconArrowsJoin2, IconArrowsSplit2, IconBraces, IconColumnInsertRight, IconColumnRemove, IconLayoutRows, IconMaximize,
  IconMinus, IconPlus, IconRowInsertBottom, IconRowRemove, IconSquarePlus, IconTrash, IconFileSearch, type Icon,
} from '@tabler/icons-react';
import type { MouseEvent } from 'react';
import { MAX_BLOCKS, MM_PX } from './model';
import { useStudio, type GridOp } from './StudioContext';
import type { ZoomApi } from './useZoom';

function Tool({ icon: ToolIcon, title, disabled = false, onClick, ...attrs }: {
  icon: Icon; title: string; disabled?: boolean; onClick: (e: MouseEvent<HTMLButtonElement>) => void; [data: `data-${string}`]: string; id?: string;
}) {
  return (
    <button type="button" className="tool" aria-label={title} title={title} disabled={disabled} onClick={onClick} {...attrs}>
      <ToolIcon size={17} stroke={1.75} aria-hidden="true" />
    </button>
  );
}

export function LayoutTools() {
  const { s, gridOp, addFreeElement, stack, undoArrange, removeFreeElement } = useStudio();
  const { draft, gridSelection, freeSelection, previousBlocks } = s;
  const cell = gridSelection.length === 1 ? draft.grid.cells[gridSelection[0]] : null;
  const n = draft.elements.length;
  const run = (op: GridOp) => (e: MouseEvent<HTMLButtonElement>) => { void gridOp(op, e.currentTarget); };

  return (
    <section className="ribbon-group" aria-labelledby="ribbon-layout">
      <h3 id="ribbon-layout">{s.mode === 'grid' ? '행과 열' : '블록 배치'}</h3>
      {s.mode === 'grid' ? (
        <div className="grid-toolbar" role="toolbar" aria-label="격자 편집">
          <Tool data-grid-add="rows" icon={IconRowInsertBottom} title="아래에 행 추가" onClick={run({ kind: 'add', axis: 'rows' })} />
          <Tool data-grid-add="cols" icon={IconColumnInsertRight} title="오른쪽에 열 추가" onClick={run({ kind: 'add', axis: 'cols' })} />
          <Tool id="grid-merge" icon={IconArrowsJoin2} title="선택 셀 병합" disabled={gridSelection.length < 2} onClick={run({ kind: 'merge' })} />
          <Tool data-grid-remove="rows" icon={IconRowRemove} title="마지막 행 삭제" onClick={run({ kind: 'remove', axis: 'rows' })} />
          <Tool data-grid-remove="cols" icon={IconColumnRemove} title="마지막 열 삭제" onClick={run({ kind: 'remove', axis: 'cols' })} />
          <Tool id="grid-split" icon={IconArrowsSplit2} title="셀 분할" disabled={!cell || (cell.row_span === 1 && cell.col_span === 1)} onClick={run({ kind: 'split' })} />
        </div>
      ) : (
        <div className="free-toolbar" role="toolbar" aria-label="블록 편집">
          <Tool id="add-element" icon={IconSquarePlus} title="고정 문구 블록 추가" disabled={n >= MAX_BLOCKS} onClick={() => addFreeElement('static')} />
          <Tool id="stack-elements" icon={IconLayoutRows} title="블록을 위에서부터 빈틈없이 정렬" onClick={stack} />
          <Tool id="undo-arrange" icon={IconArrowBackUp} title="정렬 되돌리기" disabled={!previousBlocks} onClick={undoArrange} />
          <Tool data-remove-element={String(freeSelection ?? -1)} icon={IconTrash} title="선택한 블록 삭제" disabled={freeSelection === null || n <= 1}
            onClick={() => { if (freeSelection !== null) removeFreeElement(freeSelection); }} />
        </div>
      )}
    </section>
  );
}

export function ViewTools({ zoom }: { zoom: ZoomApi }) {
  const { fieldNames, setFieldNames, preview } = useStudio();
  return (
    <section className="ribbon-group ribbon-view-tools" aria-labelledby="ribbon-view">
      <h3 id="ribbon-view">보기</h3>
      <div className="ribbon-row">
        <Tool icon={IconFileSearch} title="PDF 미리보기" onClick={() => preview.setPreview(p => ({ ...p, open: true }))} />
        <button type="button" className={fieldNames ? 'tool active' : 'tool'} id="toggle-field-names" aria-pressed={fieldNames} aria-label="항목 이름 표시"
          title="예시 값 대신 항목 이름 표시" onClick={() => setFieldNames(!fieldNames)}>
          <IconBraces size={17} stroke={1.75} aria-hidden="true" />
        </button>
        <button type="button" className={zoom.zoom === 'fit' ? 'tool active' : 'tool'} data-zoom="fit" aria-pressed={zoom.zoom === 'fit'} aria-label="화면에 맞춤"
          title="화면에 맞춤" onClick={() => zoom.setZoom('fit')}>
          <IconMaximize size={17} stroke={1.75} aria-hidden="true" />
        </button>
        <div className="ribbon-view-row" role="group" aria-label="확대 및 축소">
          <button type="button" className="tool tool-icon" data-zoom="out" aria-label="축소" title="축소 (Ctrl+휠)" onClick={() => zoom.stepZoom(-1)}>
            <IconMinus size={17} stroke={1.75} aria-hidden="true" />
          </button>
          <output id="zoom-value" aria-live="polite">{Math.round(zoom.mmPx / MM_PX * 100)}%</output>
          <button type="button" className="tool tool-icon" data-zoom="in" aria-label="확대" title="확대 (Ctrl+휠)" onClick={() => zoom.stepZoom(1)}>
            <IconPlus size={17} stroke={1.75} aria-hidden="true" />
          </button>
        </div>
      </div>
    </section>
  );
}
