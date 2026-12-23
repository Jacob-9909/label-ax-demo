/**
 * State of 상품 준비 and 라벨 인쇄 that survives switching steps. Both steps read some of it
 * (label text drafts block the product editor, quantity drafts are saved before leaving),
 * so the keys live here in one place.
 */
import { useCallback } from 'react';
import { useDraftPart, usePersistentState } from '@/features/workspace/WorkspaceProvider';
import type { PersistentStore } from '@/features/workspace/persistentState';
import type { SortKey } from '@/features/workspace/products';
import { EMPTY_TABLE, type TableState } from './tableImport';

export type Drafts = Record<number, Record<string, string>>;

/** A generated one-label PDF preview. It belongs to the revision it was made from. */
export interface Preview { index: number; url: string; revision: number }

export interface ForecastPoint { week: string; quantity: number; method?: string }
const FORECAST_METHODS: Record<string, string> = {
  weekly: '릿지 회귀 (최근 4주 통계)',
  calendar: '릿지 회귀 (최근 4주 통계와 월초 여부)',
  annual: '릿지 회귀 (최근 4주 통계, 월초 여부, 연간 주기)',
  lightgbm: 'LightGBM 회귀 (직전 4주 실적)',
  mean: '최근 4주 평균', trend: '선형 추세', seasonal: '52주 전 실적', factors: '릿지 회귀 (행사와 재고)',
};
export function forecastMethodName(method: string) {
  return method.startsWith('lag-') ? `시차 릿지 회귀 (${method.slice(4)}주 전 실적)` : FORECAST_METHODS[method] ?? method;
}
export interface ForecastItem {
  sku: string;
  weeks: number;
  method: string | null;
  quantity: number | null;
  mae?: number | null;
  trials?: number;
  validation_weeks?: number;
  history?: ForecastPoint[];
  backtest?: ForecastPoint[];
  backtest_mae?: number | null;
  comparison?: { method: string; mae: number; setting?: number | null }[];
}
export interface ForecastData { week: string; results: ForecastItem[] }
export interface ForecastResult { revision: number; data: ForecastData; sampleSku?: string }

const KEYS = {
  sort: 'products:sort',
  quantities: 'products:quantities',
  issuesOnly: 'products:issues-only',
  importOpen: 'products:import-open',
  showSource: 'products:show-source',
  table: 'products:table',
  forecast: 'products:forecast',
  drafts: 'printing:drafts',
  picks: 'printing:picks',
  names: 'printing:names',
  open: 'printing:open',
  preview: 'printing:preview',
} as const;

export const useSortBy = () => usePersistentState<SortKey>(KEYS.sort, 'original');
export const useQuantityDrafts = () => usePersistentState<Drafts>(KEYS.quantities, {});
export const useIssuesOnly = () => usePersistentState(KEYS.issuesOnly, false);
export const useImportOpen = () => usePersistentState(KEYS.importOpen, false);
export const useShowSource = () => usePersistentState<number | null>(KEYS.showSource, null);
export const useTableState = () => usePersistentState<TableState>(KEYS.table, EMPTY_TABLE);
export const useForecastResult = () => usePersistentState<ForecastResult | null>(KEYS.forecast, null);
export const useLabelDrafts = () => usePersistentState<Drafts>(KEYS.drafts, {});
/** Products left out of PDF generation (`false`); everything else is picked. */
export const usePdfPicks = () => usePersistentState<Record<number, boolean>>(KEYS.picks, {});
export const usePdfNames = () => usePersistentState<Record<number, string>>(KEYS.names, {});
export const useOpenDetails = () => usePersistentState<number[]>(KEYS.open, []);

/** The PDF preview of one label card, or null. `clear` revokes the blob URL. */
export function usePreview() {
  const [preview, setPreview] = usePersistentState<Preview | null>(KEYS.preview, null);
  const clear = useCallback(() => {
    setPreview(current => {
      if (current) URL.revokeObjectURL(current.url);
      return null;
    });
  }, [setPreview]);
  return [preview, setPreview, clear] as const;
}

/** Publish the unsaved label texts and quantities to the draft archive. Both steps call this. */
export function usePublishDrafts() {
  const [quantities] = useQuantityDrafts();
  const [drafts] = useLabelDrafts();
  useDraftPart('quantities', quantities);
  useDraftPart('drafts', drafts);
}

/** After a new import every per-product draft, pick and panel refers to rows that no longer exist. */
export function resetImportedProducts(store: PersistentStore) {
  const preview = store.get<Preview | null>(KEYS.preview);
  if (preview) URL.revokeObjectURL(preview.url);
  store.set(KEYS.preview, null);
  store.set(KEYS.forecast, null);
  store.set(KEYS.quantities, {});
  store.set(KEYS.issuesOnly, false);
  store.set(KEYS.importOpen, false);
  store.set(KEYS.showSource, null);
  store.set(KEYS.drafts, {});
  store.set(KEYS.open, []);
  store.set(KEYS.picks, {});
  store.set(KEYS.names, {});
}
