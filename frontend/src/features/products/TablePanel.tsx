import { IconAlertCircle } from '@tabler/icons-react';
import { useRef } from 'react';
import { useWorkspace } from '@/features/workspace/WorkspaceProvider';
import { useTableState } from './stepState';
import { savedMapping, TABLE_FIELD_NAMES, TABLE_FIELD_ORDER, tableProblems, tableProducts, type TableField } from './tableImport';

const PREVIEW_FIELDS: TableField[] = ['sku', 'name', 'price_krw', 'origin', 'kc_required', 'invoice_qty', 'label_qty'];

/** 열 매핑: confirm which column of the uploaded sheet fills which product field. */
export function TablePanel({ onSheet, onImport, onCancel }: { onSheet: (sheet: string) => void; onImport: () => void; onCancel: () => void }) {
  const { busy, user } = useWorkspace();
  const [table, setTable] = useTableState();
  const root = useRef<HTMLElement>(null);
  const { result, mapping, loading } = table;
  if (!result) return null;
  const { errors, notes } = tableProblems(result, mapping);
  const products = errors.length ? [] : tableProducts(result, mapping);
  const saved = savedMapping(user.id, result);
  const locked = busy || loading;

  const setColumn = (index: number, value: string) =>
    setTable(t => ({ ...t, mapping: t.mapping.map((field, i) => (i === index ? (value || null) as TableField | null : field)) }));
  const reuse = () => {
    if (!saved || locked) return;
    setTable(t => ({ ...t, mapping: saved }));
    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>('#table-import:not(:disabled), [data-table-column]')?.focus());
  };

  return (
    <section className="table-review" aria-labelledby="table-review-title" ref={root}>
      <div className="table-review-head">
        <div>
          <h3 id="table-review-title">열 매핑</h3>
          <p>
            {result.file} / {result.sheet === 'CSV' ? 'CSV' : (
              <label className="sheet-pick">시트{' '}
                <select id="table-sheet" className="select" value={result.sheet} disabled={locked} onChange={e => onSheet(e.target.value)}>
                  {result.sheets.map(n => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
            )} / {result.header_row}번째 줄을 열 제목으로 읽었습니다 / 데이터 {result.rows.length}줄
          </p>
        </div>
        <div className="button-row">
          <button type="button" className="btn" id="table-cancel" disabled={locked} onClick={onCancel}>취소</button>
          <button type="button" className="btn btn-primary" id="table-import" disabled={errors.length > 0 || !products.length || locked} onClick={onImport}>
            상품 {products.length}개 가져오기
          </button>
        </div>
      </div>
      <div className="mapping-actions">
        <label className="check">
          <input type="checkbox" id="remember-mapping" checked={table.remember} disabled={locked}
            onChange={e => setTable(t => ({ ...t, remember: e.target.checked }))} />이 브라우저에 열 매핑 저장
        </label>
        {saved && <button type="button" className="link-button" id="reuse-mapping" disabled={locked} onClick={reuse}>저장한 매핑 적용</button>}
      </div>
      {errors.map(t => <p key={t} className="notice notice-error table-error" role="alert"><IconAlertCircle size={16} stroke={1.75} aria-hidden="true" />{t}</p>)}
      {notes.length > 0 && (
        <details className="disclosure table-notes">
          <summary>가져오기 참고사항 {notes.length}건</summary>
          <ul>{notes.map(t => <li key={t}>{t}</li>)}</ul>
        </details>
      )}
      <div className="table-columns">
        <div className="table-column mapping-labels" aria-hidden="true"><span>원본 열</span><span>예시 값</span><span>가져올 항목</span><span>선택 근거</span></div>
        {result.columns.map(c => (
          <div key={c.index} className={mapping[c.index] ? 'table-column mapped' : 'table-column'}>
            <label className="table-column-head" htmlFor={`map-column-${c.index}`}>
              <b>{c.letter}</b><span title={c.header}>{c.header || '(제목 없음)'}</span>
            </label>
            <small className="column-values" title={c.samples.join(' / ')}>{c.samples.length ? c.samples.join(' / ') : '값 없음'}</small>
            <select id={`map-column-${c.index}`} className="select" data-table-column={c.index} value={mapping[c.index] ?? ''} disabled={locked}
              onChange={e => setColumn(c.index, e.target.value)}>
              <option value="">가져오지 않음</option>
              {TABLE_FIELD_ORDER.map(f => <option key={f} value={f}>{TABLE_FIELD_NAMES[f]}</option>)}
            </select>
            <small className="column-reason">{!mapping[c.index] ? '제외' : mapping[c.index] === c.field ? (c.reason || '제목 일치') : '사용자 지정'}</small>
          </div>
        ))}
      </div>
      {products.length > 0 && (
        <details className="disclosure table-notes">
          <summary>가져올 상품 미리보기 ({Math.min(5, products.length)}개)</summary>
          <div className="table-wrap table-preview">
            <table className="data-table">
              <thead><tr>{PREVIEW_FIELDS.map(f => <th key={f} scope="col">{TABLE_FIELD_NAMES[f]}</th>)}</tr></thead>
              <tbody>
                {products.slice(0, 5).map((p, n) => (
                  <tr key={n}>{PREVIEW_FIELDS.map(f => <td key={f}>{p[f] ? String(p[f]) : <span className="table-empty">비어 있음</span>}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}
