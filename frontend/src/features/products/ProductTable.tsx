import { IconChartLine, IconPencil } from '@tabler/icons-react';
import { Fragment } from 'react';
import { StatusBadge } from '@/components/Badge';
import { Origin } from '@/features/workspace/Origin';
import { useWorkspace } from '@/features/workspace/WorkspaceProvider';
import { needsReview, productIssues, quantityIssue, sortedRows } from '@/features/workspace/products';
import type { Product } from '@/lib/types';
import { ForecastPanel } from './ForecastPanel';
import { ProductEditor, SourceProvenance } from './ProductEditor';
import { useIssuesOnly, useQuantityDrafts, useSortBy } from './stepState';
import type { ProductEditing } from './useProductEditing';

const COLUMNS = ['상품명', 'SKU', '원산지', '인보이스 수량', '라벨 수량', '확인 사항', '작업'];
type QtyKey = 'invoice_qty' | 'label_qty';

function quantityStatus(row: Product, draft: Record<string, string> | undefined) {
  const bad = quantityIssue({ ...row, ...draft });
  return { text: bad ? '수량 확인' : draft ? '수량 일치 (저장 전)' : '', bad };
}

interface Props {
  editing: ProductEditing;
  forecasting: number | null;
  onForecast: (index: number) => void;
  onSaveQuantities: () => void;
  onDiscardQuantities: () => void;
  onGoTemplates: () => void;
}

export function ProductTable({ editing, forecasting, onForecast, onSaveQuantities, onDiscardQuantities, onGoTemplates }: Props) {
  const { rows, sources } = useWorkspace();
  const [sortBy] = useSortBy();
  const [issuesOnly] = useIssuesOnly();
  const [quantities, setQuantities] = useQuantityDrafts();
  const list = sortedRows(rows, sortBy)
    .filter(({ r, i }) => !issuesOnly || i === editing.editing || i === forecasting || needsReview(r, rows));
  const hasQuantityDrafts = Object.keys(quantities).length > 0;

  const setQuantity = (i: number, key: QtyKey, value: string) =>
    setQuantities(current => ({ ...current, [i]: { ...current[i], [key]: value.trim() } }));

  const qtyInput = (r: Product, i: number, key: QtyKey) => (
    <input
      className="input qty-input" data-qty={key} data-index={i} inputMode="numeric" maxLength={10}
      aria-label={`${r.sku} ${key === 'label_qty' ? '라벨' : '인보이스'} 수량`}
      value={quantities[i]?.[key] ?? r[key]}
      onChange={e => setQuantity(i, key, e.target.value)}
    />
  );

  return (
    <>
      <div className="table-wrap preparation-table">
        {list.length ? (
          <table className="data-table">
            <thead><tr>{COLUMNS.map(c => <th scope="col" key={c} className={c.endsWith('수량') ? 'num' : c === '작업' ? 'actions-col' : undefined}>{c}</th>)}</tr></thead>
            <tbody>
              {list.map(({ r, i }) => {
                const problems = productIssues(r, rows);
                const status = quantityStatus(r, quantities[i]);
                const name = r.name || r.sku || '상품';
                const open = i === editing.editing || i === forecasting;
                return (
                  <Fragment key={i}>
                    <tr className={open ? 'preparation-row is-open' : 'preparation-row'} data-product-index={i}>
                      <td className="prep-name" data-label={COLUMNS[0]}>
                        <div className="product-name">
                          {r.image && <img className="thumb" src={r.image} alt={`${r.name} 상품 이미지`} />}
                          <b className="truncate-2" title={r.name || '상품명 미입력'}>{r.name || '상품명 미입력'}</b>
                        </div>
                      </td>
                      <td className="sku" data-label={COLUMNS[1]}>
                        <span className="truncate-1" title={r.sku || '미입력'}>{r.sku || '미입력'}</span>
                        <SourceProvenance row={r} sources={sources} />
                      </td>
                      <td data-label={COLUMNS[2]}><Origin value={r.origin} /></td>
                      <td className="num" data-label={COLUMNS[3]}>{qtyInput(r, i, 'invoice_qty')}</td>
                      <td className="num" data-label={COLUMNS[4]}>{qtyInput(r, i, 'label_qty')}</td>
                      <td data-label={COLUMNS[5]}>
                        <div className="prep-check">
                          {problems.length > 0 && <StatusBadge tone="warning">{problems.join(', ')}</StatusBadge>}
                          {(status.text || !problems.length) ? (
                            <StatusBadge
                              tone={status.bad ? 'danger' : status.text ? 'info' : 'success'}
                              className={status.bad ? 'issue-text' : 'checked-text'}
                            >
                              <span data-qty-status>{status.text || '확인 완료'}</span>
                            </StatusBadge>
                          ) : (
                            <span data-qty-status hidden />
                          )}
                        </div>
                      </td>
                      <td className="prep-actions" data-label={COLUMNS[6]}>
                        <button type="button" className="link-button" data-edit={i} aria-label={`${name} 정보 수정`} aria-expanded={i === editing.editing}
                          onClick={() => void editing.toggle(i)}>
                          <IconPencil size={16} stroke={1.75} aria-hidden="true" />정보 수정
                        </button>
                        <button type="button" className="link-button" data-forecast={i} aria-label={`${name} 발주량 예측`} aria-expanded={i === forecasting}
                          disabled={!String(r.sku ?? '').trim()} onClick={() => onForecast(i)}>
                          <IconChartLine size={16} stroke={1.75} aria-hidden="true" />발주량 예측
                        </button>
                      </td>
                    </tr>
                    {open && (
                      <tr className="preparation-detail">
                        <td colSpan={7}>
                          {i === editing.editing ? <ProductEditor editing={editing} inline /> : <ForecastPanel index={i} onClose={() => onForecast(i)} />}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        ) : <div className="empty-state empty">확인이 필요한 상품이 없습니다.</div>}
      </div>
      <div className="button-row prep-footer">
        <button type="button" className="btn btn-outlined" id="discard-qty" disabled={!hasQuantityDrafts} onClick={onDiscardQuantities}>수량 변경 취소</button>
        <button type="button" className="btn btn-tonal" id="save-qty" disabled={!hasQuantityDrafts} onClick={onSaveQuantities}>수량 저장</button>
        <button type="button" className="btn btn-primary prep-next" onClick={onGoTemplates}>템플릿 관리로 이동</button>
      </div>
    </>
  );
}
