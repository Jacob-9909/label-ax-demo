/** Importing products: a batch of product PDFs, or an Excel / CSV file through the column mapping. */
import { useCallback, useRef } from 'react';
import { useDialog } from '@/app/dialog';
import { useWorkspace } from '@/features/workspace/WorkspaceProvider';
import { api, errorMessage } from '@/lib/api';
import type { Product, SourceFile } from '@/lib/types';
import { resetImportedProducts, useTableState } from './stepState';
import { rememberMapping, tableProblems, tableProducts, type TableResult } from './tableImport';

const MB = 1024 * 1024;

export function pdfImportSummary(modes: string[], fileCount = 1) {
  const counts = modes.reduce<Record<string, number>>((acc, mode) => ((acc[mode] = (acc[mode] || 0) + 1), acc), {});
  return `PDF 분석 완료: ${fileCount > 1 ? fileCount + '개 파일, ' : ''}${modes.length}쪽 중 ${Object.entries(counts).map(([mode, count]) => `${mode} ${count}쪽`).join(', ')}. 추출 결과를 확인해 주세요.`;
}

export function useImports() {
  const ws = useWorkspace();
  const dialog = useDialog();
  const [table, setTable] = useTableState();
  const tableRef = useRef(table);
  tableRef.current = table;
  const { store } = ws;

  const importPDF = useCallback(async (files: File[]) => {
    if (!files.length || ws.latest().busy) return;
    if (files.some(file => !file.name.toLowerCase().endsWith('.pdf'))) {
      await dialog.notice('PDF 파일만 함께 올릴 수 있습니다. 다른 형식의 파일을 제외해 주세요.');
      return;
    }
    if (files.length > 10 || files.some(file => file.size > 20 * MB) || files.reduce((n, file) => n + file.size, 0) > 40 * MB) {
      ws.setMessage('PDF는 최대 10개, 파일당 20MB, 전체 40MB까지 선택할 수 있습니다.');
      return;
    }
    if (ws.latest().rows.length && !await dialog.confirm('현재 작업을 PDF에서 추출한 데이터로 교체할까요?')) return;
    ws.setBusy(true);
    ws.setMessage('PDF를 분석하고 있습니다. OCR이 필요한 경우 시간이 걸릴 수 있습니다.');
    try {
      const form = new FormData();
      for (const file of files) form.append('files', file);
      const result = await (await api('/api/import-batch?revision=' + ws.latest().revision, { method: 'POST', body: form }))
        .json() as { rows: Product[]; revision: number; sources: SourceFile[]; modes: string[] };
      ws.replace({ rows: result.rows, revision: result.revision, sources: result.sources });
      resetImportedProducts(store);
      ws.setMessage(pdfImportSummary(result.modes, result.sources.length));
    } catch (err) {
      ws.setMessage(errorMessage(err));
      return;
    } finally {
      ws.setBusy(false);
    }
  }, [ws, dialog, store]);

  const readTable = useCallback(async (file: File | null, sheet: string | null = null) => {
    if (!file) return;
    if (!/\.(xlsx|xlsm|csv)$/i.test(file.name)) {
      const error = /\.xls$/i.test(file.name) ? '.xls 파일은 엑셀에서 .xlsx로 다시 저장해 주세요.' : '.xlsx 또는 .csv 파일만 가져올 수 있습니다.';
      setTable(t => ({ ...t, error }));
      return;
    }
    if (file.size > 10 * MB) { setTable(t => ({ ...t, error: '파일은 10MB 이하여야 합니다.' })); return; }
    setTable(t => ({ ...t, loading: true, error: '' }));
    try {
      const form = new FormData();
      form.append('file', file);
      const result = await (await api('/api/import-table' + (sheet ? '?sheet=' + encodeURIComponent(sheet) : ''), { method: 'POST', body: form })).json() as TableResult;
      setTable(t => ({ ...t, result, file, mapping: result.columns.map(c => c.field), remember: false, loading: false }));
    } catch (err) {
      setTable(t => ({ ...t, error: errorMessage(err), result: sheet ? t.result : null, loading: false }));
    }
    requestAnimationFrame(() => document.querySelector('.table-review')?.scrollIntoView({ block: 'nearest' }));
  }, [setTable]);

  const importTable = useCallback(async () => {
    const table = tableRef.current;
    const { result, mapping } = table;
    if (!result) return;
    const products = tableProducts(result, mapping);
    if (!products.length || tableProblems(result, mapping).errors.length) return;
    if (ws.latest().rows.length && !await dialog.confirm(`현재 작업을 ${result.file}의 상품 ${products.length}개로 교체할까요? 이전 상품과 원본 PDF는 이력에 보관됩니다.`)) return;
    if (!await ws.persist(products, ws.latest().settings, true)) return;
    resetImportedProducts(store);
    const saveFailed = table.remember && !rememberMapping(ws.user.id, result, mapping);
    setTable(t => ({ ...t, result: null, file: null, mapping: [], error: '' }));
    ws.setMessage(`${result.file}에서 상품 ${products.length}개를 불러왔습니다. 상품 목록에서 비어 있는 항목과 수량을 확인하세요.`
      + (saveFailed ? ' 이 브라우저에 열 매핑을 저장하지 못했습니다.' : ''));
  }, [ws, dialog, store, setTable]);

  const cancelTable = useCallback(() => setTable(t => ({ ...t, result: null, file: null, mapping: [], error: '' })), [setTable]);

  const loadSample = useCallback(async (kind: 'xlsx' | 'pdf') => {
    if (ws.latest().busy) return;
    const url = kind === 'xlsx' ? '/api/sample.xlsx' : '/api/sample.pdf';
    const name = kind === 'xlsx' ? 'sample_products.xlsx' : 'sample_master.pdf';
    try {
      const blob = await (await api(url)).blob();
      const file = new File([blob], name, { type: blob.type || (kind === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'application/pdf') });
      if (kind === 'xlsx') await readTable(file);
      else await importPDF([file]);
    } catch (err) {
      const message = errorMessage(err);
      if (kind === 'xlsx') setTable(t => ({ ...t, error: message }));
      else ws.setMessage(message);
    }
  }, [ws, readTable, importPDF, setTable]);

  return { importPDF, readTable, importTable, cancelTable, loadSample };
}
