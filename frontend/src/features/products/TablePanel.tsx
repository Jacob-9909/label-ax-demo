import { IconAlertCircle } from '@tabler/icons-react';
import { useRef } from 'react';
import { MiddleTruncate } from '@/components/Truncate';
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
  const counts: Partial<Record<TableField, number>> = {};
  mapping.forEach(f => { if (f) counts[f] = (counts[f] || 0) + 1; });
  const mappedCount = mapping.filter(Boolean).length;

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
          <div className="table-review-title">
            <h3 id="table-review-title">열 매핑</h3>
            <span className="badge badge-accent tabular">연결 {mappedCount} / {result.columns.length}열</span>
          </div>
          <p>
            <MiddleTruncate text={result.file} />
            {result.sheet === 'CSV' && ' / CSV'}
            {result.sheet !== 'CSV' && result.sheets.length <= 1 && ` / 시트 ${result.sheet}`}
            {' / '}
            {result.header_row}번째 줄을 열 제목으로 읽었습니다 / 데이터 {result.rows.length}줄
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
        {result.sheet !== 'CSV' && result.sheets.length > 1 && (
          <label className="sheet-pick is-multi">
            <span>시트 선택 ({result.sheets.length}개)</span>
            <select id="table-sheet" className="select" value={result.sheet} disabled={locked} onChange={e => onSheet(e.target.value)}>
              {result.sheets.map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        )}
        <label className="check">
          <input type="checkbox" id="remember-mapping" checked={table.remember} disabled={locked}
            onChange={e => setTable(t => ({ ...t, remember: e.target.checked }))} />이 브라우저에 열 매핑 저장
        </label>
        {saved && <button type="button" className="link-button" id="reuse-mapping" disabled={locked} onClick={reuse}>저장한 매핑 적용</button>}
        <div className="mapping-required" aria-label="필수 항목 연결 상태">
          {(['sku', 'name'] as const).map(f => (
            <span key={f} className={`badge ${counts[f] === 1 ? 'badge-success' : 'badge-danger'}`}>
              {TABLE_FIELD_NAMES[f]} {counts[f] === 1 ? '연결됨' : counts[f] ? '중복' : '필요'}
            </span>
          ))}
        </div>
      </div>
      {errors.map(t => <p key={t} className="notice notice-error table-error" role="alert"><IconAlertCircle size={16} stroke={1.75} aria-hidden="true" />{t}</p>)}
      <div className="table-wrap mapping-table-wrap">
        <table className="data-table mapping-table">
          <thead>
            <tr>
              <th scope="col">원본 열</th>
              <th scope="col">예시 값</th>
              <th scope="col">가져올 항목</th>
              <th scope="col">선택 근거</th>
            </tr>
          </thead>
          <tbody>
            {result.columns.map(c => {
              const field = mapping[c.index];
              const duplicate = !!field && (counts[field] || 0) > 1;
              const autoMatched = !!field && field === c.field;
              const rowClass = duplicate ? 'is-error' : field ? 'is-mapped' : 'is-unmapped';
              const badgeClass = duplicate ? 'badge-danger' : !field ? '' : autoMatched ? 'badge-success' : 'badge-accent';
              const reason = duplicate ? '중복 지정' : !field ? '제외' : autoMatched ? (c.reason || '제목 일치') : '사용자 지정';
              const samples = c.samples.filter(Boolean).join(' / ');
              return (
                <tr key={c.index} className={rowClass}>
                  <td className="mapping-col-source" data-label="원본 열">
                    <label className="table-column-head" htmlFor={`map-column-${c.index}`}>
                      <b>{c.letter}</b><span title={c.header}>{c.header || '(제목 없음)'}</span>
                    </label>
                  </td>
                  <td className="mapping-col-samples" data-label="예시 값">
                    <span className={samples ? 'column-values' : 'table-empty'} title={samples}>
                      {samples || '값 없음'}
                    </span>
                  </td>
                  <td className="mapping-col-target" data-label="가져올 항목">
                    <select id={`map-column-${c.index}`} className="select" data-table-column={c.index} value={field ?? ''} disabled={locked}
                      onChange={e => setColumn(c.index, e.target.value)}>
                      <option value="">가져오지 않음</option>
                      {TABLE_FIELD_ORDER.map(f => <option key={f} value={f}>{TABLE_FIELD_NAMES[f]}</option>)}
                    </select>
                  </td>
                  <td className="mapping-col-reason" data-label="선택 근거">
                    <span className={`badge ${badgeClass}`.trim()}>{reason}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {notes.length > 0 && (
        <details className="disclosure table-notes">
          <summary>가져오기 참고사항 {notes.length}건</summary>
          <ul>{notes.map(t => <li key={t}>{t}</li>)}</ul>
        </details>
      )}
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
