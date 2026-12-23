/** Product fields and the validation rules shared by product preparation, printing and the template studio. */
import type { FieldKey, Layout, Product, Template } from '@/lib/types';

export const PRODUCT_KEYS = ['sku', 'name', 'price_krw', 'spec', 'origin', 'caution', 'age', 'kc', 'invoice_qty', 'label_qty'] as const;
export type ProductKey = (typeof PRODUCT_KEYS)[number];

/** Editable product fields in form order. The first seven are required for printing. */
export const PRODUCT_FIELDS: [ProductKey, string][] = [
  ['sku', 'SKU'], ['name', '상품명'], ['price_krw', '가격 (원)'], ['spec', '재질 / 규격'], ['origin', '원산지'],
  ['caution', '취급 주의'], ['age', '사용 연령'], ['kc', 'KC 번호'], ['invoice_qty', '인보이스 수량'], ['label_qty', '라벨 수량'],
];

/** Names of the fields a template block or cell can show. */
export const TEMPLATE_FIELD_NAMES: Record<FieldKey, string> = {
  name: '상품명', sku: 'SKU', price_krw: '가격', spec: '규격 / 재질', origin: '원산지', age: '사용 연령',
  kc: 'KC 번호', caution: '주의사항', label_copy: '추가 문구', static: '고정 문구',
};

export const DEFAULT_SETTINGS: Layout = { width: 90, height: 52, font_size: 9 };

export const isInteger = (value: unknown) => /^\d+$/.test(String(value)) && Number.isSafeInteger(Number(value));
const text = (value: unknown) => String(value ?? '');

/** Field errors keyed by field name. `scope` is the list checked for duplicate SKUs. */
export function fieldErrors(row: Partial<Product>, index: number | null, scope: Partial<Product>[]): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const [key, label] of PRODUCT_FIELDS.slice(0, 7)) {
    if (!text(row[key]).trim()) errors[key] = label + ' 입력 필요';
  }
  if (row.kc_required === '예' && !text(row.kc).trim()) errors.kc = 'KC 번호 입력 필요';
  if (!['예', '아니요'].includes(text(row.kc_required))) errors.kc_required = 'KC 인증 대상 여부 선택 필요';
  if (row.price_krw && !isInteger(row.price_krw)) errors.price_krw = '가격은 숫자로 입력하세요';
  if (row.sku && !/^[\x20-\x7e]+$/.test(row.sku)) errors.sku = 'SKU는 영문, 숫자, 기호로 입력하세요';
  if (row.sku && scope.some((r, i) => i !== index && text(r.sku).trim() === row.sku!.trim())) errors.sku = '다른 상품과 중복된 SKU입니다';
  return errors;
}

export const productIssues = (row: Product, rows: Product[]) => Object.values(fieldErrors(row, rows.indexOf(row), rows));

export function quantityIssue(row: Partial<Product>) {
  return !isInteger(row.invoice_qty) || !isInteger(row.label_qty) || Number(row.invoice_qty) < 1 || Number(row.label_qty) < 1
    || Number(row.invoice_qty) !== Number(row.label_qty);
}

export const needsReview = (row: Product, rows: Product[]) => productIssues(row, rows).length > 0 || quantityIssue(row);

export const totalLabels = (rows: Product[]) => rows.reduce((n, r) => n + (isInteger(r.label_qty) ? Number(r.label_qty) : 0), 0);

/** Template fields a product would need but its layout does not show. */
export function missingFields(row: Product, settings: Layout): FieldKey[] {
  const layout = row.layout ?? settings;
  const slots = layout.grid?.cells ?? layout.elements;
  if (!slots) return [];
  return (Object.keys(TEMPLATE_FIELD_NAMES) as FieldKey[]).filter(key => key !== 'static'
    && (key !== 'label_copy' || row.label_copy)
    && (key !== 'kc' || row.kc_required === '예')
    && !slots.some(slot => slot.key === key));
}

/** Plain-text description of the layout a product uses. */
export function templateSummary(row: Product, templates: Template[]) {
  const applied = templates.find(t => t.id === row.template_id);
  if (!applied) return row.template_id ? '저장된 양식 사본' : row.layout ? '개별 설정' : '기본 라벨';
  return `${applied.vendor} / ${applied.name}${applied.revision !== row.template_revision ? ' (이전 버전)' : ''}`;
}

export type SortKey = 'original' | 'sku' | 'name' | 'issues' | 'quantity';
export const SORT_OPTIONS: [SortKey, string][] = [
  ['original', '입력 순서'], ['sku', 'SKU 순'], ['name', '상품명 순'], ['issues', '확인 필요 순'], ['quantity', '라벨 수량 많은 순'],
];

/** Rows with their original index, in the chosen order. */
export function sortedRows(rows: Product[], sortBy: SortKey): { r: Product; i: number }[] {
  const list = rows.map((r, i) => ({ r, i }));
  if (sortBy === 'sku' || sortBy === 'name') list.sort((a, b) => text(a.r[sortBy]).localeCompare(text(b.r[sortBy]), 'ko', { numeric: true }));
  if (sortBy === 'issues') {
    const weight = (r: Product) => productIssues(r, rows).length + Number(quantityIssue(r));
    list.sort((a, b) => weight(b.r) - weight(a.r));
  }
  if (sortBy === 'quantity') list.sort((a, b) => (Number(b.r.label_qty) || 0) - (Number(a.r.label_qty) || 0));
  return list;
}
