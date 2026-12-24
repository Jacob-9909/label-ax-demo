import { IconExternalLink } from '@tabler/icons-react';
import type { FormEvent } from 'react';
import { MiddleTruncate } from '@/components/Truncate';
import { useWorkspace } from '@/features/workspace/WorkspaceProvider';
import { fieldErrors, isInteger, needsReview, PRODUCT_FIELDS, quantityIssue } from '@/features/workspace/products';
import type { Product, SourceFile } from '@/lib/types';
import type { ProductEditing, ProductValues } from './useProductEditing';

const NUMERIC = ['price_krw', 'invoice_qty', 'label_qty'];
const WIDE = ['name', 'spec', 'caution'];

function initialValues(row: Product, keys: string[]): ProductValues {
  const values = Object.fromEntries(keys.map(key => [key, String(row[key] ?? '')]));
  values.kc_required = ['예', '아니요'].includes(String(row.kc_required)) ? String(row.kc_required) : '';
  return values;
}

/** Errors for the values in the form, including the quantity rules when the quantities are part of it. */
function formErrors(values: ProductValues, index: number, rows: Product[]) {
  const errors = fieldErrors(values as Partial<Product>, index, rows);
  for (const key of ['invoice_qty', 'label_qty']) {
    if (!isInteger(values[key]) || Number(values[key]) < 1) errors[key] = '1 이상의 정수를 입력하세요';
  }
  if (!errors.invoice_qty && !errors.label_qty && quantityIssue(values)) errors.label_qty = '인보이스 수량과 다릅니다';
  return errors;
}

export function SourceProvenance({ row, sources }: { row: Product; sources: SourceFile[] }) {
  const file = sources.find(s => s.index === row.source_index);
  return file ? <small className="source-provenance"><MiddleTruncate text={file.name} maxLength={24} /> / {row.source_page}쪽</small> : null;
}

/** The product's page of the imported PDF, next to the form. */
function SourcePane({ row, sources }: { row: Product; sources: SourceFile[] }) {
  if (!sources.some(file => file.index === row.source_index)) return null;
  const url = `/api/source.pdf?index=${Number(row.source_index)}#page=${Number(row.source_page)}`;
  return (
    <aside className="original-document" aria-label="상품 원본">
      <div className="original-document-head">
        <SourceProvenance row={row} sources={sources} />
        <a href={url} target="_blank" rel="noopener">원본 새 창에서 열기<IconExternalLink size={14} stroke={1.75} aria-hidden="true" /></a>
      </div>
      <iframe src={url} title={`상품 원본 ${Number(row.source_page)}쪽`} />
    </aside>
  );
}

/**
 * 정보 수정 form. `inline` is the row editor in 상품 준비 (quantities are edited in the table there);
 * the 라벨 인쇄 step shows the full form including quantities.
 */
export function ProductEditor({ editing, inline }: { editing: ProductEditing; inline: boolean }) {
  const { rows, sources } = useWorkspace();
  const index = editing.editing!;
  const row = rows[index];
  const fields = inline ? PRODUCT_FIELDS.slice(0, -2) : PRODUCT_FIELDS;
  const values = editing.draft ?? initialValues(row, fields.map(([key]) => key));
  const errors = formErrors(values, index, rows);
  const others = rows.some((r, i) => i !== index && needsReview(r, rows));

  const update = (name: string, value: string) => editing.setDraft({ ...values, [name]: value });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    void editing.save(values, submitter?.id === 'next-error');
  };
  const described = (key: string) => (errors[key] ? { 'aria-invalid': true, 'aria-describedby': `f-${key}-error` } : { 'aria-invalid': false });
  const hint = (key: string) => errors[key] && <small className="field-error" id={`f-${key}-error`}>{errors[key]}</small>;
  const pane = <SourcePane row={row} sources={sources} />;
  const hasPane = sources.some(file => file.index === row.source_index);

  return (
    <div className={hasPane ? 'product-editor compare-edit' : 'product-editor'}>
      {pane}
      <form id="edit-form" aria-label="상품 정보 수정" onSubmit={submit} noValidate>
        <div className="edit-grid">
          {fields.map(([key, label]) => (
            <div key={key} className={WIDE.includes(key) ? 'field wide' : 'field'}>
              <label htmlFor={`f-${key}`}>{label}</label>
              <input
                id={`f-${key}`} name={key} value={values[key] ?? ''}
                inputMode={NUMERIC.includes(key) ? 'numeric' : undefined}
                className={NUMERIC.includes(key) ? 'tabular' : undefined}
                onChange={e => update(key, e.target.value)}
                {...described(key)}
              />
              {hint(key)}
            </div>
          ))}
          <div className="field">
            <label htmlFor="f-kc-required">KC 인증 대상 여부</label>
            <select id="f-kc-required" name="kc_required" value={values.kc_required ?? ''} onChange={e => update('kc_required', e.target.value)} {...described('kc_required')}>
              <option value="아니요">아니요</option>
              <option value="예">예</option>
              <option value="">미확인</option>
            </select>
            {hint('kc_required')}
          </div>
        </div>
        <div className="button-row editor-actions">
          <button type="button" className="btn" id="cancel-edit" onClick={() => void editing.cancel()}>취소</button>
          <button type="submit" className="btn btn-primary" id="save-edit">변경 사항 저장</button>
          {others && <button type="submit" className="btn btn-tonal" id="next-error">저장 후 다음 오류</button>}
        </div>
      </form>
    </div>
  );
}
