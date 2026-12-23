/** Excel / CSV import: the server suggests a column mapping, the user confirms it, and the rows become products. */
import type { Product } from '@/lib/types';
import { PRODUCT_FIELDS, PRODUCT_KEYS } from '@/features/workspace/products';

export type TableField = (typeof PRODUCT_KEYS)[number] | 'kc_required';

export interface TableColumn {
  index: number;
  letter: string;
  header: string;
  field: TableField | null;
  reason?: string;
  samples: string[];
}

/** Response of POST /api/import-table. */
export interface TableResult {
  file: string;
  sheet: string;
  sheets: string[];
  header_row: number;
  skipped: number;
  columns: TableColumn[];
  rows: unknown[][];
}

export interface TableState {
  result: TableResult | null;
  file: File | null;
  mapping: (TableField | null)[];
  error: string;
  loading: boolean;
  remember: boolean;
}

export const EMPTY_TABLE: TableState = { result: null, file: null, mapping: [], error: '', loading: false, remember: false };

export const TABLE_FIELD_NAMES: Record<TableField, string> = {
  ...(Object.fromEntries(PRODUCT_FIELDS) as Record<(typeof PRODUCT_KEYS)[number], string>),
  kc_required: 'KC 대상 여부',
};
export const TABLE_FIELD_ORDER: TableField[] = [...PRODUCT_KEYS, 'kc_required'];

/** "12,000원" → "12000"; anything that is not a whole number is kept as typed. */
export function normNumber(value: string) {
  const t = String(value).replace(/[,\s원₩]/g, '');
  return /^\d+(\.0+)?$/.test(t) ? String(Math.round(Number(t))) : String(value);
}

export function normKc(value: string) {
  const t = String(value).trim().toLowerCase();
  if (/^(y|yes|o|예|네|대상|필요|해당|true|1)$/.test(t)) return '예';
  if (/^(n|no|x|아니요|아니오|비대상|불필요|해당없음|미대상|false|0|-)$/.test(t)) return '아니요';
  return '';
}

/** Products the current mapping would import. Rows without SKU and name (totals etc.) are dropped. */
export function tableProducts(result: TableResult, mapping: (TableField | null)[]): Product[] {
  const has = new Set(mapping.filter(Boolean));
  return result.rows.map(cells => {
    const row = Object.fromEntries(TABLE_FIELD_ORDER.map(k => [k, ''])) as Record<TableField, string>;
    mapping.forEach((field, i) => { if (field) row[field] = String(cells[i] ?? '').trim(); });
    if (row.price_krw) row.price_krw = normNumber(row.price_krw);
    for (const k of ['invoice_qty', 'label_qty'] as const) {
      if (row[k]) row[k] = normNumber(row[k].replace(/\s*(개|EA|매|장)$/i, ''));
    }
    row.kc_required = normKc(row.kc_required);
    if (!has.has('label_qty')) row.label_qty = row.invoice_qty;
    return { ...row, image: '' } as Product;
  }).filter(row => row.sku || row.name);
}

export function tableProblems(result: TableResult, mapping: (TableField | null)[]) {
  const counts: Partial<Record<TableField, number>> = {};
  mapping.forEach(f => { if (f) counts[f] = (counts[f] || 0) + 1; });
  const errors: string[] = [], notes: string[] = [];
  const twice = (Object.keys(counts) as TableField[]).filter(f => counts[f]! > 1);
  if (twice.length) errors.push(`${twice.map(f => TABLE_FIELD_NAMES[f]).join(', ')} 항목이 두 열에 지정되어 있습니다. 한 열만 남겨 주세요.`);
  if (!counts.sku || !counts.name) errors.push('SKU와 상품명 열은 꼭 지정해야 합니다.');
  if (!counts.kc_required) notes.push('KC 대상 여부 열이 없어 모든 상품이 미확인으로 들어갑니다. 정보 검토에서 선택하세요.');
  if (!counts.label_qty && counts.invoice_qty) notes.push('라벨 수량 열이 없어 인보이스 수량을 라벨 수량으로 씁니다.');
  const missing = TABLE_FIELD_ORDER.filter(f => !counts[f] && !['kc_required', 'label_qty', 'kc'].includes(f));
  if (missing.length) notes.push(`파일에 없는 항목: ${missing.map(f => TABLE_FIELD_NAMES[f]).join(', ')}. 정보 검토에서 입력할 수 있습니다.`);
  if (result.skipped) notes.push(`상품은 200개까지 가져옵니다. 나머지 ${result.skipped}줄은 제외했습니다.`);
  const dropped = result.rows.length - (errors.length ? result.rows.length : tableProducts(result, mapping).length);
  if (!errors.length && dropped) notes.push(`SKU와 상품명이 모두 빈 ${dropped}줄(합계 줄 등)은 제외합니다.`);
  return { errors, notes };
}

// ---- Column mappings remembered in this browser, per user and per sheet layout ----
type SavedEntry = [string, (TableField | null)[]];
const storageKey = (userId: number) => 'label-column-mappings:' + userId;

export const mappingSignature = (result: TableResult) => JSON.stringify([result.sheet, result.columns.map(c => c.header)]);

function savedMappings(userId: number): unknown[] {
  try {
    const entries: unknown = JSON.parse(localStorage.getItem(storageKey(userId)) ?? '[]');
    return Array.isArray(entries) ? entries : [];
  } catch { return []; }
}

export function savedMapping(userId: number, result: TableResult): (TableField | null)[] | null {
  const signature = mappingSignature(result);
  const entry = savedMappings(userId).find(e => Array.isArray(e) && e[0] === signature) as SavedEntry | undefined;
  const mapping: unknown = entry?.[1];
  return Array.isArray(mapping) && mapping.length === result.columns.length
    && mapping.every(f => f === null || TABLE_FIELD_ORDER.includes(f as TableField)) ? mapping as (TableField | null)[] : null;
}

/** Remember a mapping (newest first, 20 at most). Returns false when storage is unavailable. */
export function rememberMapping(userId: number, result: TableResult, mapping: (TableField | null)[]) {
  const signature = mappingSignature(result);
  const entries = [[signature, mapping], ...savedMappings(userId).filter(e => Array.isArray(e) && e[0] !== signature)].slice(0, 20);
  try {
    localStorage.setItem(storageKey(userId), JSON.stringify(entries));
    return true;
  } catch { return false; }
}
