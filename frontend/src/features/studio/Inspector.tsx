import { IconCopy, IconEraser, IconClipboard, IconPaint, IconTextSize } from '@tabler/icons-react';
import { cellColumnNumber, GRID_MIN_MM } from '@/lib/grid';
import type { Align, CellKey, FieldKey, GridCell } from '@/lib/types';
import type { ReactNode } from 'react';
import { AlignControl, DraftInput, NumField } from './inputs';
import { applyFieldKey, FIELD_ENTRIES, freeConflicts, num, round1, sheetCapacity } from './model';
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
        onClick={() => assignField('empty')}><IconEraser size={16} stroke={1.75} aria-hidden="true" /></button>}
      <button type="button" className="icon-btn" id="copy-item" aria-label="복사" title="복사" aria-keyshortcuts="Control+c Meta+c"
        disabled={grid ? gridSelection.length !== 1 : freeSelection.length !== 1} onClick={copyItem}><IconCopy size={16} stroke={1.75} aria-hidden="true" /></button>
      <button type="button" className="icon-btn" id="paste-item" aria-label="붙여넣기" title="붙여넣기" aria-keyshortcuts="Control+v Meta+v"
        disabled={clipboard?.mode !== mode} onClick={pasteItem}><IconClipboard size={16} stroke={1.75} aria-hidden="true" /></button>
      {grid && <>
        <button type="button" className="icon-btn" aria-label="서식 복사" title="글자 크기와 정렬 복사"
          disabled={!hasContent || (grid && gridSelection.length !== 1)} onClick={copyFormat}><IconTextSize size={16} stroke={1.75} aria-hidden="true" /></button>
        <button type="button" className="icon-btn" aria-label="서식 붙여넣기" title="글자 크기와 정렬 적용"
          disabled={!format || !hasContent} onClick={pasteFormat}><IconPaint size={16} stroke={1.75} aria-hidden="true" /></button>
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
  const { setCellHeight, setCellKey, setCellWidth } = useTemplateActions();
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
  const cellHeight = grid.rows.slice(cell.row, cell.row + cell.row_span).reduce((total, size) => total + size, 0);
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
        <NumField id={`rows${cell.row}`} label="행 높이" unit="mm" min={GRID_MIN_MM}
          value={multi ? '' : cellHeight.toFixed(1)} disabled={multi || cell.row_span === grid.rows.length}
          onCommit={value => setCellHeight(gridSelection[0], value)} />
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
  const { s, edit, checkpoint, fitElements } = useStudio();
  const { draft, freeSelection } = s;
  const conflicts = freeConflicts(draft);
  const selected = freeSelection.map(i => draft.elements[i]).filter(Boolean);
  const count = selected.length;
  const fitButton = conflicts.size > 0 ? (
    <button type="button" className="ribbon-warning" onClick={fitElements} title="클릭하여 모든 블록을 라벨 안에 자동 맞춤">
      초과 자동 맞춤
    </button>
  ) : null;
  if (!count) return <>
    <div className="inspector-title"><h3>블록 속성</h3>{fitButton}</div>
    <div className="ribbon-row"><p className="inspector-note">편집할 블록을 선택하세요.</p>{actions}</div>
  </>;
  const multi = count > 1;
  const block = selected[0];
  const index = freeSelection[0];
  const commonNum = (key: 'x' | 'y' | 'width' | 'height') => {
    const first = Number(block[key]);
    return selected.every(item => Number(item[key]) === first) ? String(first) : '';
  };
  const commonAlign = selected.every(item => item.align === block.align) ? block.align : null;
  const hasConflict = multi ? conflicts.size > 0 : conflicts.has(index);
  const write = (key: 'x' | 'y' | 'width' | 'height' | 'label' | 'text' | 'align', value: string, live = true) => edit(d => {
    if (key === 'align') {
      for (const i of freeSelection) if (d.elements[i]) d.elements[i].align = value as Align;
    } else if (d.elements[index]) {
      d.elements[index][key] = value;
    }
  }, live);
  const commitMultiNum = (key: 'x' | 'y' | 'width' | 'height', value: string) => {
    const n = Number(value);
    const min = key === 'x' || key === 'y' ? 0 : 1;
    if (value === '' || !Number.isFinite(n) || n < min || n > 190) return;
    edit(d => {
      for (const i of freeSelection) if (d.elements[i]) d.elements[i][key] = round1(n);
    });
  };
  return (
    <>
      <div className="inspector-title">
        <h3>블록 속성</h3>
        {multi && <span>{count}개 선택</span>}
        {hasConflict && fitButton}
      </div>
      <div className="ribbon-row" key={freeSelection.join(',')}>
        {([['x', '왼쪽'], ['y', '위쪽'], ['width', '너비'], ['height', '높이']] as const).map(([key, label]) => {
          const val = multi ? commonNum(key) : block[key];
          return (
            <NumField key={key} id={'el-' + key} label={label} unit="mm" value={val}
              placeholder={multi && val === '' ? '혼합' : undefined}
              min={key === 'x' || key === 'y' ? 0 : 1} max={190} required={!multi}
              onLive={multi ? undefined : value => write(key, value)}
              onCommit={multi ? value => commitMultiNum(key, value) : checkpoint} />
          );
        })}
        {actions}
      </div>
      <div className="ribbon-row">
        <div className="ins-field">
          <select aria-label="표시 항목" title="표시 항목" value={multi ? '' : block.key} disabled={multi} onChange={e => {
            const key = e.target.value as FieldKey;
            edit(d => { applyFieldKey(d.elements[index], key); });
          }}>
            <option value="" hidden>여러 블록</option>
            {FIELD_ENTRIES.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </select>
        </div>
        <div className="ins-field">
          <DraftInput key={freeSelection.join(',')} aria-label="앞 문구" placeholder="앞 문구" title="앞 문구"
            value={multi ? '' : block.label} disabled={multi} maxLength={80} onLive={value => write('label', value)} onCommit={checkpoint} />
        </div>
        <div className="ins-field">
          <DraftInput key={freeSelection.join(',')} aria-label="고정 문구" placeholder="고정 문구" title="고정 문구"
            value={!multi && block.key === 'static' ? block.text : ''} disabled={multi || block.key !== 'static'} maxLength={200}
            onLive={value => write('text', value)} onCommit={checkpoint} />
        </div>
        <AlignControl name="block-align" value={commonAlign} onChange={align => write('align', align, false)} />
      </div>
    </>
  );
}
