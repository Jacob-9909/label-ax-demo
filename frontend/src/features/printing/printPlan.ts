/** What 라벨 인쇄 would print: the picked products, what blocks printing, and the PDF file names. */
import { fieldErrors, missingFields, productIssues, quantityIssue, sortedRows, TEMPLATE_FIELD_NAMES, type SortKey } from '@/features/workspace/products';
import type { Drafts } from '@/features/products/stepState';
import type { Layout, Product } from '@/lib/types';

export type IssueGroup = [reason: string, indices: number[]];

/** A file name stem without characters file systems reject, a trailing .pdf, or leading dots. */
export const pdfFileBase = (value: unknown) => String(value ?? '')
  .replace(/[\u0000-\u001f\u007f/\\:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim()
  .replace(/\.pdf$/i, '').replace(/^\.+/, '').slice(0, 100).trim();

export const isPicked = (picks: Record<number, boolean>, i: number) => picks[i] !== false;
export const pdfName = (names: Record<number, string>, rows: Product[], i: number) => names[i] ?? rows[i].name;

export interface PrintPlan {
  selected: { r: Product; i: number }[];
  count: number;
  errors: IssueGroup[];
  warnings: IssueGroup[];
  /** Selection-wide problem: nothing picked, or too many labels. */
  limit: string;
  blocked: boolean;
}

export function printPlan(rows: Product[], sortBy: SortKey, picks: Record<number, boolean>, drafts: Drafts, settings: Layout): PrintPlan {
  const selected = sortedRows(rows, sortBy).filter(({ i }) => isPicked(picks, i));
  const count = selected.reduce((sum, { r }) => sum + Number(r.label_qty || 0), 0);
  const errors = new Map<string, number[]>(), warnings = new Map<string, number[]>();
  const add = (map: Map<string, number[]>, reason: string, index: number) => {
    if (!map.has(reason)) map.set(reason, []);
    map.get(reason)!.push(index);
  };
  const scope = selected.map(({ r }) => r);
  selected.forEach(({ r, i }, n) => {
    const missing = missingFields(r, settings);
    if (drafts[i]) add(errors, '수정한 텍스트를 저장하세요.', i);
    if (Object.keys(fieldErrors(r, n, scope)).length || quantityIssue(r)) add(errors, '상품 정보와 수량을 확인하세요.', i);
    if (missing.includes('kc')) add(errors, '템플릿에 KC 번호를 추가하세요.', i);
    else if (missing.length) add(warnings, '미표시 항목: ' + missing.map(k => TEMPLATE_FIELD_NAMES[k]).join(', '), i);
  });
  const limit = !selected.length ? '생성할 상품을 선택하세요.' : count > 1000 ? '한 번에 1,000장까지 출력할 수 있습니다.' : '';
  return { selected, count, errors: [...errors], warnings: [...warnings], limit, blocked: !!limit || errors.size > 0 };
}

/** Warning lines for the confirmation before printing, e.g. "2개 상품 미표시 항목: KC 번호". */
export const warningLines = (plan: PrintPlan) => plan.warnings.map(([reason, indices]) => `${indices.length}개 상품 ${reason}`);

/** One file name per picked product; duplicates get " (2)", " (3)" … (case-insensitive). */
export function uniqueFileNames(picked: { i: number; base: string }[]) {
  const used = new Set<string>();
  return picked.map(item => {
    let name = item.base, suffix = 2;
    while (used.has(name.toLowerCase())) name = `${item.base} (${suffix++})`;
    used.add(name.toLowerCase());
    return { i: item.i, file: name + '.pdf' };
  });
}

/** Products that could share one label template: same KC status, age, origin and filled fields. */
export function labelGroups(rows: Product[]) {
  const groups = new Map<string, number[]>();
  const fields = ['name', 'sku', 'spec', 'origin', 'age', 'price_krw', 'caution', 'kc', 'label_copy'];
  for (const [i, row] of rows.entries()) {
    if (productIssues(row, rows).length || !['예', '아니요'].includes(String(row.kc_required))) continue;
    const key = JSON.stringify([row.kc_required, row.age, row.origin, fields.filter(k => String(row[k] ?? '').trim())]);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(i);
  }
  return [...groups.values()].filter(group => group.length > 1);
}

/** A starting text for 추가 문구, built from the product's fields. */
export function labelCopyDraft(row: Product) {
  return ([['상품명', row.name], ['규격 / 재질', row.spec], ['원산지', row.origin], ['주의사항', row.caution]] as const)
    .filter(([, value]) => value?.trim()).map(([label, value]) => label + ': ' + value.trim()).join('\n');
}
