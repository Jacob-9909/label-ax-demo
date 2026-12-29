import { IconCopy, IconEraser, IconClipboard, IconPaint, IconTextSize } from '@tabler/icons-react';
import { cellColumnNumber, GRID_MIN_MM } from '@/lib/grid';
import type { Align, CellKey, FieldKey, GridCell } from '@/lib/types';
import type { ReactNode } from 'react';
import { AlignControl, DraftInput, NumField } from './inputs';
import { applyFieldKey, FIELD_ENTRIES, freeConflicts, num, sheetCapacity } from './model';
import { useStudio } from './StudioContext';
import { useTemplateActions } from './useTemplateActions';

export function Inspector() {
  const { s, edit, checkpoint, clipboard, copyItem, pasteItem, assignField, format, copyFormat, pasteFormat } = useStudio();
  const { setGridSize, setFontSize } = useTemplateActions();
  const { draft, mode, gridSelection, freeSelection } = s;
  const grid = mode === 'grid';
  const capacity = sheetCapacity(num(draft.width, 90), num(draft.height, 52));
  const hasContent = gridSelection.some(index => draft.grid.cells[index] && draft.grid.cells[index].key !== 'empty');
  const actions = (
    <div className="ins-actions">
      {grid && <button type="button" className="icon-btn" aria-label="셀 비우기" title="셀 비우기"
        disabled={!hasContent}
        onClick={() => assignField('empty')}><IconEraser size={16} aria-hidden="true" /></button>}
      <button type="button" className="icon-btn" id="copy-item" aria-label="복사" title="복사" aria-keyshortcuts="Control+c Meta+c"
        disabled={grid ? gridSelection.length !== 1 : freeSelection === null} onClick={copyItem}><IconCopy size={16} aria-hidden="true" /></button>
      <button type="button" className="icon-btn" id="paste-item" aria-label="붙여넣기" title="붙여넣기" aria-keyshortcuts="Control+v Meta+v"
        disabled={clipboard?.mode !== mode} onClick={pasteItem}><IconClipboard size={16} aria-hidden="true" /></button>
      {grid && <>
        <button type="button" className="icon-btn" aria-label="서식 복사" title="글자 크기와 정렬 복사"
          disabled={!hasContent || (grid && gridSelection.length !== 1)} onClick={copyFormat}><IconTextSize size={16} aria-hidden="true" /></button>
        <button type="button" className="icon-btn" aria-label="서식 붙여넣기" title="글자 크기와 정렬 적용"
          disabled={!format || !hasContent} onClick={pasteFormat}><IconPaint size={16} aria-hidden="true" /></button>
      </>}
    </div>
  );
  return (
    <>
      <section className="ribbon-group" aria-labelledby="ribbon-size">
        <h3 id="ribbon-size">라벨 규격</h3>
        <div className="ribbon-row">
          {(['width', 'height'] as const).map(key => (
            <NumField key={key} id={'tpl-' + key} label={key === 'width' ? '가로' : '세로'} unit="mm"
              value={draft[key]} min={0.1} max={key === 'width' ? 190 : 130} required
              onLive={grid ? undefined : value => edit(d => { d[key] = value; }, true)}
              onCommit={grid ? value => setGridSize(key, value) : checkpoint} />
          ))}
        </div>
        <div className="ribbon-row">
          <NumField id="tpl-font_size" label="전체 글자" unit="pt" value={draft.font_size} min={1} max={18} required
            onLive={(value, input) => setFontSize(value, input.validity.valid)} onCommit={checkpoint} />
          <p className="inspector-note">A4당 {capacity.columns * capacity.lines}장</p>
        </div>
      </section>
      <section className="ribbon-group" id="inspector-selection" aria-label={grid ? '셀 속성' : '블록 속성'}>
        {grid ? <GridProperties actions={actions} /> : <FreeProperties actions={actions} />}
      </section>
    </>
  );
}

function GridProperties({ actions }: { actions: ReactNode }) {
  const { s, edit, checkpoint } = useStudio();
  const { setRowHeight, setCellKey, setCellWidth } = useTemplateActions();
  const { draft, gridSelection } = s;
  const { grid } = draft;
  const cell = grid.cells[gridSelection[0]];
  if (!cell) return <p className="inspector-note">캔버스에서 셀을 선택하세요.</p>;
  const multi = gridSelection.length > 1;
  const selected = gridSelection.map(i => grid.cells[i]);
  const contentCells = selected.filter(c => c.key !== 'empty');
  const hasContent = contentCells.length > 0;
  const common = <K extends 'align' | 'font_size'>(key: K) => {
    const value = contentCells[0]?.[key] ?? null;
    return contentCells.every(c => c[key] === value) ? value : null;
  };
  const styleCells = (style: Partial<Pick<GridCell, 'align' | 'font_size'>>, live = false) => edit(d => {
    for (const i of gridSelection) {
      if (d.grid.cells[i].key !== 'empty') Object.assign(d.grid.cells[i], style);
    }
  }, live);
  const cellWidth = grid.cols.slice(cell.col, cell.col + cell.col_span).reduce((total, size) => total + size, 0);
  return (
    <>
      <div className="inspector-title">
        <h3>셀 속성</h3>
        <span>{multi ? `${gridSelection.length}개 선택` : `${cell.row + 1}행 ${cellColumnNumber(grid, cell)}열`}</span>
      </div>
      <div className="ribbon-row">
        <NumField id={`cols${cell.col}`} label="열 너비" unit="mm" min={GRID_MIN_MM}
          value={multi ? '' : cellWidth.toFixed(1)} disabled={multi || cell.col_span === grid.cols.length}
          onCommit={value => setCellWidth(gridSelection[0], value)} />
        {(() => {
          const start = cell.row, span = cell.row_span, label = '행 높이';
          const fields = grid.rows.slice(start, start + span).map((size, offset) => {
            const index = start + offset;
            return <NumField key={index} id={`rows${index}`} label={span > 1 ? `${index + 1}번 ${label}` : label} unit="mm"
              min={GRID_MIN_MM}
              value={multi ? '' : size.toFixed(1)} disabled={multi || grid.rows.length === 1}
              onCommit={value => setRowHeight(index, value)} />;
          });
          if (span === 1 || multi) return fields[0];
          const id = 'ribbon-rows-sizes';
          return (
            <div>
              <button type="button" className="ribbon-dimension" popoverTarget={id}>{label} {span}개 ▾</button>
              <div id={id} className="ribbon-menu-panel ribbon-dimensions" popover="auto" role="group" aria-label={label}>
                {fields}
              </div>
            </div>
          );
        })()}
        <div className="ins-field">
          <select aria-label="표시 항목" title="표시 항목" data-grid-field="key" value={multi ? '' : cell.key} disabled={multi}
            onChange={e => void setCellKey(e.target.value as CellKey)}>
            <option value="" hidden>여러 셀</option>
            <option value="empty">빈 셀</option>
            {FIELD_ENTRIES.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
        </div>
        {actions}
      </div>
      <div className="ribbon-row">
        {(['label', 'text'] as const).map(field => {
          const disabled = multi || cell.key === 'empty' || (field === 'text' && cell.key !== 'static');
          const label = field === 'label' ? '앞 문구' : '고정 문구';
          return (
            <div className="ins-field" key={field}>
              <DraftInput key={gridSelection[0]} aria-label={label} placeholder={label} title={label}
                value={disabled ? '' : cell[field]} disabled={disabled} maxLength={field === 'label' ? 80 : 200}
                onLive={value => edit(d => { d.grid.cells[gridSelection[0]][field] = value; }, true)} onCommit={checkpoint} />
            </div>
          );
        })}
        <AlignControl name="cell-align" value={hasContent ? common('align') : null} disabled={!hasContent} onChange={align => styleCells({ align })} />
        <NumField key={gridSelection.join(',')} id="cell-font" label="글자 크기" unit="pt" value={hasContent ? common('font_size') ?? '' : ''}
          disabled={!hasContent} placeholder={hasContent ? '기본 ' + draft.font_size : undefined} min={1} max={18}
          onCommit={value => {
            if (!value || (Number(value) >= 1 && Number(value) <= 18)) styleCells({ font_size: value ? Number(value) : null });
          }} />
      </div>
    </>
  );

}

function FreeProperties({ actions }: { actions: ReactNode }) {
  const { s, edit, checkpoint } = useStudio();
  const { draft, freeSelection: index } = s;
  if (index === null || !draft.elements[index]) return <>
    <h3>블록 속성</h3>
    <div className="ribbon-row"><p className="inspector-note">편집할 블록을 선택하세요.</p>{actions}</div>
  </>;
  const block = draft.elements[index];
  const write = (key: 'x' | 'y' | 'width' | 'height' | 'label' | 'text' | 'align', value: string, live = true) => edit(d => {
    if (key === 'align') d.elements[index].align = value as Align;
    else d.elements[index][key] = value;
  }, live);
  return (
    <>
      <div className="inspector-title">
        <h3>블록 속성</h3>
        {freeConflicts(draft).has(index) && <p className="ribbon-warning" title="다른 블록과 겹치거나 라벨 밖에 있어 저장할 수 없습니다.">겹침 또는 범위 초과</p>}
      </div>
      <div className="ribbon-row" key={index}>
        {([['x', '왼쪽'], ['y', '위쪽'], ['width', '너비'], ['height', '높이']] as const).map(([key, label]) => (
          <NumField key={key} id={'el-' + key} label={label} unit="mm" value={block[key]}
            min={key === 'x' || key === 'y' ? 0 : 0.1} max={190} required onLive={value => write(key, value)} onCommit={checkpoint} />
        ))}
        {actions}
      </div>
      <div className="ribbon-row">
        <div className="ins-field">
          <select aria-label="표시 항목" title="표시 항목" value={block.key} onChange={e => {
            const key = e.target.value as FieldKey;
            edit(d => { applyFieldKey(d.elements[index], key); });
          }}>
            {FIELD_ENTRIES.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
        </div>
        <div className="ins-field">
          <DraftInput key={index} aria-label="앞 문구" placeholder="앞 문구" title="앞 문구"
            value={block.label} maxLength={80} onLive={value => write('label', value)} onCommit={checkpoint} />
        </div>
        <div className="ins-field">
          <DraftInput key={index} aria-label="고정 문구" placeholder="고정 문구" title="고정 문구"
            value={block.key === 'static' ? block.text : ''} disabled={block.key !== 'static'} maxLength={200}
            onLive={value => write('text', value)} onCommit={checkpoint} />
        </div>
        <AlignControl name="block-align" value={block.align} onChange={align => write('align', align, false)} />
      </div>
    </>
  );
}
