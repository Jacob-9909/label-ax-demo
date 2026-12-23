import { IconBox, IconFileImport } from '@tabler/icons-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useDialog } from '@/app/dialog';
import { useLeaveGuard, useWorkspace } from '@/features/workspace/WorkspaceProvider';
import { isInteger } from '@/features/workspace/products';
import { ImportSources, SourcePreview } from './ImportSources';
import { ProductTable } from './ProductTable';
import { useImportOpen, usePreview, usePublishDrafts, useQuantityDrafts, useShowSource, useTableState } from './stepState';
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

  const upload = !ws.rows.length || importOpen || !!table.result;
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
        <div className="step-head">
          <h2 tabIndex={-1} id="products-title" className="section-title">
            <IconBox size={20} stroke={1.75} aria-hidden="true" />상품 준비
          </h2>
          {ws.rows.length > 0 && (
            <button type="button" className="btn" id="toggle-import" aria-expanded={upload} disabled={table.loading} onClick={toggleImport}>
              <IconFileImport size={18} stroke={1.75} aria-hidden="true" />{upload ? '가져오기 닫기' : '파일 가져오기'}
            </button>
          )}
        </div>
        {upload && (
          <div className="import-area">
            <ImportSources onPdf={files => void imports.importPDF(files)} onTable={file => void imports.readTable(file)} />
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
            onGoPrint={() => navigate('/labels')}
          />
        )}
      </section>
    </fieldset>
  );
}
