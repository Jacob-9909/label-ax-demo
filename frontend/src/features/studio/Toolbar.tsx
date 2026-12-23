import {
  IconArrowBackUp, IconArrowsJoin2, IconArrowsSplit2, IconBraces, IconColumnInsertRight, IconColumnRemove, IconLayoutRows, IconMaximize,
  IconMinus, IconPlus, IconRowInsertBottom, IconRowRemove, IconSquarePlus, IconTrash, type Icon,
} from '@tabler/icons-react';
import type { MouseEvent } from 'react';
import { MAX_BLOCKS, MM_PX } from './model';
import { useStudio, type GridOp } from './StudioContext';
import type { ZoomApi } from './useZoom';

function Tool({ icon: ToolIcon, text, title = text, disabled = false, onClick, ...attrs }: {
  icon: Icon; text: string; title?: string; disabled?: boolean; onClick: (e: MouseEvent<HTMLButtonElement>) => void; [data: `data-${string}`]: string; id?: string;
}) {
  return (
    <button type="button" className="tool" aria-label={title} title={title} disabled={disabled} onClick={onClick} {...attrs}>
      <ToolIcon size={17} stroke={1.75} aria-hidden="true" /><span>{text}</span>
    </button>
  );
}

const Sep = () => <span className="tool-sep" aria-hidden="true" />;

export function Toolbar({ zoom }: { zoom: ZoomApi }) {
  const { s, gridOp, addFreeElement, stack, undoArrange, removeFreeElement, fieldNames, setFieldNames } = useStudio();
  const { draft, gridSelection, freeSelection, previousBlocks } = s;
  const cell = gridSelection.length === 1 ? draft.grid.cells[gridSelection[0]] : null;
  const n = draft.elements.length;
  const run = (op: GridOp) => (e: MouseEvent<HTMLButtonElement>) => { void gridOp(op, e.currentTarget); };

  return (
    <div className="studio-toolbar">
      {s.mode === 'grid' ? (
        <div className="grid-toolbar" role="toolbar" aria-label="격자 편집">
          <Tool data-grid-add="rows" icon={IconRowInsertBottom} text="행 추가" title="아래에 행 추가" onClick={run({ kind: 'add', axis: 'rows' })} />
          <Tool data-grid-add="cols" icon={IconColumnInsertRight} text="열 추가" title="오른쪽에 열 추가" onClick={run({ kind: 'add', axis: 'cols' })} />
          <Tool data-grid-remove="rows" icon={IconRowRemove} text="행 삭제" title="마지막 행 삭제" onClick={run({ kind: 'remove', axis: 'rows' })} />
          <Tool data-grid-remove="cols" icon={IconColumnRemove} text="열 삭제" title="마지막 열 삭제" onClick={run({ kind: 'remove', axis: 'cols' })} />
          <Sep />
          <Tool id="grid-merge" icon={IconArrowsJoin2} text="병합" title="선택 셀 병합" disabled={gridSelection.length < 2} onClick={run({ kind: 'merge' })} />
          <Tool id="grid-split" icon={IconArrowsSplit2} text="분할" title="셀 분할" disabled={!cell || (cell.row_span === 1 && cell.col_span === 1)} onClick={run({ kind: 'split' })} />
        </div>
      ) : (
        <div className="free-toolbar" role="toolbar" aria-label="블록 편집">
          <Tool id="add-element" icon={IconSquarePlus} text="문구 추가" title="고정 문구 블록 추가" disabled={n >= MAX_BLOCKS} onClick={() => addFreeElement('static')} />
          <Tool id="stack-elements" icon={IconLayoutRows} text="세로 정렬" title="블록을 위에서부터 빈틈없이 정렬" onClick={stack} />
          {previousBlocks && <Tool id="undo-arrange" icon={IconArrowBackUp} text="정렬 되돌리기" onClick={undoArrange} />}
          <Sep />
          <Tool data-remove-element={String(freeSelection ?? -1)} icon={IconTrash} text="삭제" title="선택한 블록 삭제" disabled={freeSelection === null || n <= 1}
            onClick={() => { if (freeSelection !== null) removeFreeElement(freeSelection); }} />
        </div>
      )}
      <div className="view-tools" role="group" aria-label="보기">
        <button type="button" className={fieldNames ? 'tool active' : 'tool'} id="toggle-field-names" aria-pressed={fieldNames} aria-label="항목 이름 표시"
          title="예시 값 대신 항목 이름 표시" onClick={() => setFieldNames(!fieldNames)}>
          <IconBraces size={17} stroke={1.75} aria-hidden="true" /><span>항목 이름</span>
        </button>
        <Sep />
        <button type="button" className="tool tool-icon" data-zoom="out" aria-label="축소" title="축소 (Ctrl+휠)" onClick={() => zoom.stepZoom(-1)}>
          <IconMinus size={17} stroke={1.75} aria-hidden="true" />
        </button>
        <output id="zoom-value" aria-live="polite">{Math.round(zoom.mmPx / MM_PX * 100)}%</output>
        <button type="button" className="tool tool-icon" data-zoom="in" aria-label="확대" title="확대 (Ctrl+휠)" onClick={() => zoom.stepZoom(1)}>
          <IconPlus size={17} stroke={1.75} aria-hidden="true" />
        </button>
        <button type="button" className={zoom.zoom === 'fit' ? 'tool active' : 'tool'} data-zoom="fit" aria-pressed={zoom.zoom === 'fit'} aria-label="화면에 맞춤"
          title="화면에 맞춤" onClick={() => zoom.setZoom('fit')}>
          <IconMaximize size={17} stroke={1.75} aria-hidden="true" /><span>맞춤</span>
        </button>
      </div>
    </div>
  );
}
