import { GRID_MIN_MM, type Axis } from '@/lib/grid';
import type { Align, CellKey, FieldKey, GridCell } from '@/lib/types';
import { AlignControl, DraftInput, NumField } from './inputs';
import { applyFieldKey, FIELD_ENTRIES, freeConflicts, num, sheetCapacity } from './model';
import { useStudio } from './StudioContext';
import { useTemplateActions } from './useTemplateActions';

export function Inspector() {
  const { s, edit, checkpoint, clipboard, copyItem, pasteItem, assignField } = useStudio();
  const { setGridSize, setFontSize } = useTemplateActions();
  const { draft, mode, gridSelection, freeSelection } = s;
  const grid = mode === 'grid';
  const capacity = sheetCapacity(num(draft.width, 90), num(draft.height, 52));
  return (
    <>
      <section className="inspector-section">
        <h3>라벨 규격</h3>
        <div className="inspector-grid three">
          {(['width', 'height'] as const).map(key => (
            <NumField key={key} id={'tpl-' + key} label={key === 'width' ? '가로' : '세로'} unit="mm"
              value={draft[key]} min={0.1} max={key === 'width' ? 190 : 130} required
              onLive={grid ? undefined : value => edit(d => { d[key] = value; }, true)}
              onCommit={grid ? value => setGridSize(key, value) : checkpoint} />
          ))}
          <NumField id="tpl-font_size" label="전체 글자" unit="pt" value={draft.font_size} min={1} max={18} required
            onLive={(value, input) => setFontSize(value, input.validity.valid)} onCommit={checkpoint} />
        </div>
        <p className="inspector-note">A4 한 장에 {capacity.columns * capacity.lines}장</p>
      </section>
      <section className="inspector-section" id="inspector-selection">
        {grid ? <GridProperties /> : <FreeProperties />}
        <div className="ins-actions">
          {grid && <button type="button" className="btn btn-sm" disabled={!gridSelection.some(i => draft.grid.cells[i] && draft.grid.cells[i].key !== 'empty')}
            onClick={() => assignField('empty')}>비우기</button>}
          <button type="button" className="btn btn-sm" id="copy-item" aria-keyshortcuts="Control+c Meta+c"
            disabled={grid ? gridSelection.length !== 1 : freeSelection === null} onClick={copyItem}>복사</button>
          <button type="button" className="btn btn-sm" id="paste-item" aria-keyshortcuts="Control+v Meta+v"
            disabled={clipboard?.mode !== mode} onClick={pasteItem}>붙여넣기</button>
        </div>
      </section>
    </>
  );
}

function GridProperties() {
  const { s, edit, checkpoint, gridOp } = useStudio();
  const { setAxisSize, setCellKey } = useTemplateActions();
  const { draft, gridSelection } = s;
  const { grid } = draft;
  const cell = grid.cells[gridSelection[0]];
  if (!cell) return <p className="inspector-note">캔버스에서 셀을 선택하세요.</p>;
  const multi = gridSelection.length > 1;
  const selected = gridSelection.map(i => grid.cells[i]);
  const common = <K extends 'align' | 'font_size'>(key: K) => selected.every(c => c[key] === cell[key]) ? cell[key] : null;
  const styleCells = (style: Partial<Pick<GridCell, 'align' | 'font_size'>>, live = false) => edit(d => {
    for (const i of gridSelection) {
      if (d.grid.cells[i].key !== 'empty') Object.assign(d.grid.cells[i], style);
    }
  }, live);
  const merged = cell.row_span > 1 || cell.col_span > 1;
  const dimensions: [Axis, number, number, string][] = [['cols', cell.col, cell.col_span, '열 너비'], ['rows', cell.row, cell.row_span, '행 높이']];
  return (
    <>
      <div className="inspector-title">
        <h3>{multi ? gridSelection.length + '개 셀 선택' : '셀 속성'}</h3>
        {!multi && <span>{cell.row + 1}행 {cell.col + 1}열{merged ? ' 병합됨' : ''}</span>}
      </div>
      {multi ? (
        <button type="button" className="btn btn-sm" onClick={e => void gridOp({ kind: 'merge' }, e.currentTarget)}>선택 셀 병합</button>
      ) : (
        <>
          <div className="inspector-grid two">
            {dimensions.flatMap(([axis, start, span, label]) => grid[axis].slice(start, start + span).map((size, offset) => {
              const index = start + offset;
              return <NumField key={axis + index} id={axis + index} label={span > 1 ? (index + 1) + ' ' + label : label} unit="mm"
                min={GRID_MIN_MM} value={size.toFixed(1)} disabled={grid[axis].length === 1} onCommit={value => setAxisSize(axis, index, value)} />;
            }))}
          </div>
          <label className="ins-field">표시 항목
            <select data-grid-field="key" value={cell.key} onChange={e => void setCellKey(e.target.value as CellKey)}>
              <option value="empty">빈 셀</option>
              {FIELD_ENTRIES.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
            </select>
          </label>
          {cell.key !== 'empty' && (['label', 'text'] as const).filter(field => field === 'label' || cell.key === 'static').map(field => (
            <label className="ins-field" key={gridSelection[0] + field}>{field === 'label' ? '앞 문구' : '고정 문구'}
              <DraftInput value={cell[field]} maxLength={field === 'label' ? 80 : 200}
                onLive={value => edit(d => { d.grid.cells[gridSelection[0]][field] = value; }, true)} onCommit={checkpoint} />
            </label>
          ))}
        </>
      )}
      {(multi || cell.key !== 'empty') && (
        <>
          <div className="ins-row"><span>정렬</span>
            <AlignControl name="cell-align" value={common('align')} onChange={align => styleCells({ align })} />
          </div>
          <NumField key={gridSelection.join(',')} id="cell-font" label="글자 크기" unit="pt" value={common('font_size') ?? ''}
            placeholder={'기본 ' + draft.font_size} min={1} max={18}
            onCommit={value => {
              if (!value || (Number(value) >= 1 && Number(value) <= 18)) styleCells({ font_size: value ? Number(value) : null });
            }} />
        </>
      )}
      {multi && <p className="inspector-note">빈 셀의 서식은 바꾸지 않습니다. 병합하려면 빈틈없는 사각형을 선택하세요.</p>}
      {!multi && merged && <button type="button" className="btn btn-sm" onClick={e => void gridOp({ kind: 'split' }, e.currentTarget)}>병합 해제</button>}
    </>
  );

}

function FreeProperties() {
  const { s, edit, checkpoint, removeFreeElement } = useStudio();
  const { draft, freeSelection: index } = s;
  if (index === null || !draft.elements[index]) return <p className="inspector-note">캔버스나 블록 순서에서 블록을 선택하세요.</p>;
  const block = draft.elements[index];
  const write = (key: 'x' | 'y' | 'width' | 'height' | 'label' | 'text' | 'align', value: string, live = true) => edit(d => {
    if (key === 'align') d.elements[index].align = value as Align;
    else d.elements[index][key] = value;
  }, live);
  return (
    <>
      <h3>블록 속성</h3>
      {freeConflicts(draft).has(index) && <p className="ins-warning">다른 블록과 겹치거나 라벨 밖에 있어 저장할 수 없습니다.</p>}
      <div className="inspector-grid two" key={index}>
        {([['x', '왼쪽'], ['y', '위쪽'], ['width', '너비'], ['height', '높이']] as const).map(([key, label]) => (
          <NumField key={key} id={'el-' + key} label={label} unit="mm" value={block[key]}
            min={key === 'x' || key === 'y' ? 0 : 0.1} max={190} required onLive={value => write(key, value)} onCommit={checkpoint} />
        ))}
      </div>
      <label className="ins-field">표시 항목
        <select value={block.key} onChange={e => {
          const key = e.target.value as FieldKey;
          edit(d => { applyFieldKey(d.elements[index], key); });
        }}>
          {FIELD_ENTRIES.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select>
      </label>
      <label className="ins-field">앞 문구
        <DraftInput key={index} value={block.label} maxLength={80} onLive={value => write('label', value)} onCommit={checkpoint} />
      </label>
      {block.key === 'static' && <label className="ins-field">고정 문구
        <DraftInput key={index} value={block.text} maxLength={200} onLive={value => write('text', value)} onCommit={checkpoint} />
      </label>}
      <div className="ins-row"><span>정렬</span>
        <AlignControl name="block-align" value={block.align} onChange={align => write('align', align, false)} />
      </div>
      <button type="button" className="btn btn-danger btn-sm" disabled={draft.elements.length <= 1} onClick={() => removeFreeElement(index)}>블록 삭제</button>
    </>
  );
}
