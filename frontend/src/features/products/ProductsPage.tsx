import { IconBox, IconFileImport, IconTrash } from '@tabler/icons-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useDialog } from '@/app/dialog';
import { CountBadge } from '@/components/Badge';
import { useLeaveGuard, useWorkspace } from '@/features/workspace/WorkspaceProvider';
import { isInteger, needsReview } from '@/features/workspace/products';
import { ImportSources, SourcePreview } from './ImportSources';
import { ProductTable } from './ProductTable';
import { SortControl } from './SortControl';
import {
  resetImportedProducts,
  useImportOpen,
  useIssuesOnly,
  usePreview,
  usePublishDrafts,
  useQuantityDrafts,
  useShowSource,
  useSortBy,
  useTableState,
} from './stepState';
import { TablePanel } from './TablePanel';
import { useFocusAfterRender } from './useFocusAfterRender';
import { useImports } from './useImports';
import { useProductEditing } from './useProductEditing';
import './products.css';

/** Keep files dropped outside the upload card from opening in the browser tab. */
function useBlockStrayDrops() {
  useEffect(() => {
    const block = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      if ((event.target as Element | null)?.closest?.('.import-source')) return;
      event.preventDefault();
      if (event.type === 'dragover') event.dataTransfer.dropEffect = 'none';
    };
    document.addEventListener('dragover', block);
    document.addEventListener('drop', block);
    return () => {
      document.removeEventListener('dragover', block);
      document.removeEventListener('drop', block);
    };
  }, []);
}

/** Step 1, 상품 준비: import products, review their fields and quantities, forecast orders. */
export function ProductsPage() {
  const ws = useWorkspace();
  const dialog = useDialog();
  const navigate = useNavigate();
  const focusLater = useFocusAfterRender();
  const [quantities, setQuantities] = useQuantityDrafts();
  const [importOpen, setImportOpen] = useImportOpen();
  const [, setShowSource] = useShowSource();
  const [table, setTable] = useTableState();
  const [sortBy, setSortBy] = useSortBy();
  const [issuesOnly, setIssuesOnly] = useIssuesOnly();
  const [, , clearPreview] = usePreview();
  const [forecasting, setForecasting] = useState<number | null>(null);
  const imports = useImports();
  const closeForecast = useCallback(() => setForecasting(null), []);
  const editing = useProductEditing(focusLater, { onOpen: closeForecast });
  usePublishDrafts();
  useBlockStrayDrops();

  const quantitiesRef = useRef(quantities);
  quantitiesRef.current = quantities;

  /** Save the quantity drafts. When leaving the step, ask first; returning false keeps the user here. */
  const saveQuantities = useCallback(async (leaving = false) => {
    const drafts = quantitiesRef.current;
    if (!Object.keys(drafts).length) return true;
    if (leaving && !await dialog.confirm('변경한 수량을 저장하고 이동할까요?')) return false;
    if (Object.values(drafts).some(draft => Object.values(draft).some(n => !isInteger(n) || Number(n) < 1))) {
      await dialog.notice('수량은 1 이상의 정수로 입력하세요.');
      return false;
    }
    if (!await ws.persist(ws.latest().rows.map((r, i) => ({ ...r, ...drafts[i] })))) return false;
    setQuantities({});
    clearPreview();
    return true;
  }, [dialog, ws, setQuantities, clearPreview]);

  useLeaveGuard(() => saveQuantities(true));

  const discardQuantities = async () => {
    if (ws.latest().busy) return;
    if (!Object.keys(quantitiesRef.current).length || await dialog.confirm('저장하지 않은 수량 변경을 취소할까요?')) setQuantities({});
  };

  const toggleForecast = async (index: number) => {
    if (ws.latest().busy) return;
    if (editing.editing !== null && !await editing.leave()) return;
    const opening = forecasting !== index;
    setForecasting(opening ? index : null);
    focusLater(opening ? ['#forecast-form input[type=file]'] : [`[data-forecast="${index}"]`]);
  };

  const clearProducts = async () => {
    if (ws.latest().busy || !ws.latest().rows.length) return;
    if (editing.editing !== null && !await editing.leave()) return;
    const prevRows = structuredClone(ws.latest().rows);
    const prevSettings = structuredClone(ws.latest().settings);
    const total = prevRows.length;
    if (!await dialog.confirm(`불러온 상품 ${total}건과 연결된 원본 파일을 모두 삭제할까요? 이전 작업은 이력에 보관됩니다.`, {
      title: '상품 목록 비우기',
      confirmLabel: '영구 비우기',
      danger: true,
      impact: [
        `현재 작업 목록의 상품 ${total}건이 비워집니다.`,
        '삭제 후 5초 동안 하단 알림에서 되돌릴 수 있습니다.',
      ],
    })) return;
    if (!await ws.persist([], prevSettings, true)) return;
    setForecasting(null);
    setTable(t => ({ ...t, result: null, file: null, mapping: [], error: '' }));
    resetImportedProducts(ws.store);
    ws.showSnackbar('항목을 삭제했어요', {
      tone: 'info',
      action: {
        label: '되돌리기',
        onClick: async () => {
          if (await ws.persist(prevRows, prevSettings)) {
            ws.showSnackbar('삭제를 취소하고 상품 목록을 복원했어요.', { tone: 'success', celebrate: true });
          }
        },
      },
    });
  };

  const upload = !ws.rows.length || importOpen || !!table.result;
  const showTable = !table.result && ws.rows.length > 0;
  const reviewCount = ws.rows.filter(r => needsReview(r, ws.rows)).length;
  const visibleCount = showTable
    ? ws.rows.filter((r, i) => !issuesOnly || i === editing.editing || i === forecasting || needsReview(r, ws.rows)).length
    : 0;
  const toggleImport = () => {
    if (ws.latest().busy) return;
    if (upload) {
      setTable(t => ({ ...t, result: null, file: null, mapping: [], error: '' }));
      setShowSource(null);
      setImportOpen(false);
    } else setImportOpen(true);
  };

  return (
    <fieldset className="step-fieldset products-step" disabled={ws.busy}>
      <section className="panel step-panel" aria-labelledby="products-title">
        <div className="step-head products-head">
          <div className="products-head-title">
            <h2 tabIndex={-1} id="products-title" className="section-title">
              <CountBadge count={reviewCount} label={`확인 필요 상품 ${reviewCount}건`}>
                <IconBox size={20} stroke={1.75} aria-hidden="true" />
              </CountBadge>
              상품 준비
            </h2>
            {ws.rows.length > 0 && (
              <span className="products-count tabular">
                {showTable && issuesOnly ? `${visibleCount} / ${ws.rows.length}건` : `${ws.rows.length}건`}
              </span>
            )}
          </div>
          {ws.rows.length > 0 && (
            <div className="products-head-tools">
              {showTable && (
                <>
                  <label className="check">
                    <input type="checkbox" id="issues-only" checked={issuesOnly} onChange={e => setIssuesOnly(e.target.checked)} />
                    확인 필요만 보기
                  </label>
                  <SortControl value={sortBy} onChange={setSortBy} />
                </>
              )}
              <button type="button" className="btn btn-sm products-clear" disabled={table.loading} onClick={() => void clearProducts()}>
                <IconTrash size={15} stroke={1.75} aria-hidden="true" />목록 비우기
              </button>
              <button type="button" className="btn btn-sm" id="toggle-import" aria-expanded={upload} disabled={table.loading} onClick={toggleImport}>
                <IconFileImport size={16} stroke={1.75} aria-hidden="true" />{upload ? '가져오기 닫기' : '파일 가져오기'}
              </button>
            </div>
          )}
        </div>
        {upload && (
          <div className="import-area">
            <ImportSources
              onPdf={files => void imports.importPDF(files)}
              onTable={file => void imports.readTable(file)}
              onSample={kind => void imports.loadSample(kind)}
              showGuide={!ws.rows.length && !table.result}
            />
            <SourcePreview />
          </div>
        )}
        {table.result ? (
          <TablePanel onSheet={sheet => void imports.readTable(table.file, sheet)} onImport={() => void imports.importTable()} onCancel={imports.cancelTable} />
        ) : ws.rows.length > 0 && (
          <ProductTable
            editing={editing}
            forecasting={forecasting}
            onForecast={i => void toggleForecast(i)}
            onSaveQuantities={() => { if (!ws.latest().busy) void saveQuantities(); }}
            onDiscardQuantities={() => void discardQuantities()}
            onGoTemplates={() => navigate('/templates')}
          />
        )}
      </section>
    </fieldset>
  );
}
