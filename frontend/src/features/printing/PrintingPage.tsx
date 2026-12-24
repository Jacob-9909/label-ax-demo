import { IconArrowRight, IconBook, IconDownload, IconFileDownload, IconFileExport, IconListCheck, IconPencil, IconPrinter, IconTemplate, IconX } from '@tabler/icons-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useDialog } from '@/app/dialog';
import { AnimatedCheckmark } from '@/components/AnimatedCheckmark';
import { ProductEditor } from '@/features/products/ProductEditor';
import { useLabelDrafts, usePdfNames, usePdfPicks, usePreview, usePublishDrafts, useSortBy } from '@/features/products/stepState';
import { useFocusAfterRender } from '@/features/products/useFocusAfterRender';
import { useProductEditing } from '@/features/products/useProductEditing';
import { useWorkspace } from '@/features/workspace/WorkspaceProvider';
import { errorMessage, sendJson } from '@/lib/api';
import { download, prefersReducedMotion, revealResult, sleep } from '@/lib/browser';
import type { Product } from '@/lib/types';
import { GroupPanel } from './GroupPanel';
import { pdfFileBase, pdfName, printPlan, uniqueFileNames, warningLines } from './printPlan';
import { PrintStatus, PrintSummary } from './PrintStatus';
import { PrintTargets } from './PrintTargets';
import '@/features/products/products.css';
import './printing.css';

/** Step 2, 라벨 인쇄: choose products and templates, fix label text, check and download the PDFs. */
export function PrintingPage() {
  const ws = useWorkspace();
  const dialog = useDialog();
  const navigate = useNavigate();
  const focusLater = useFocusAfterRender();
  const editing = useProductEditing(focusLater);
  const [sortBy] = useSortBy();
  const [picks] = usePdfPicks();
  const [names] = usePdfNames();
  const [drafts] = useLabelDrafts();
  const [, , clearPreview] = usePreview();
  const [located, setLocated] = useState<number | null>(null);
  const [batchResult, setBatchResult] = useState('');
  const [completedCount, setCompletedCount] = useState<number | null>(null);
  const resultTimer = useRef(0);
  usePublishDrafts();
  useEffect(() => () => clearTimeout(resultTimer.current), []);

  const { rows, templates, settings } = ws;
  const plan = printPlan(rows, sortBy, picks, drafts, settings);

  const applyTemplate = useCallback(async (indices: number[], id: string) => {
    const template = id === 'default' ? { vendor: '기본', name: '기본 라벨' } : templates.find(t => t.id === Number(id));
    if (!template || !indices.length || ws.latest().busy) return false;
    if (indices.some(i => drafts[i])) { await dialog.notice('선택한 상품의 라벨 텍스트를 먼저 저장하세요.'); return false; }
    const current = ws.latest().rows;
    if ((indices.length > 1 || indices.some(i => current[i].layout))
      && !await dialog.confirm(`${indices.length}개 상품의 라벨 구성을 ${template.vendor} / ${template.name} 양식으로 바꿀까요?`, { title: '템플릿 변경' })) return false;
    const next = current.map((row, i): Product => {
      if (!indices.includes(i)) return row;
      if (!('id' in template)) {
        const { template_id: _id, template_revision: _revision, layout: _layout, ...product } = row;
        return product as Product;
      }
      return { ...row, layout: structuredClone(template.layout), template_id: template.id, template_revision: template.revision };
    });
    if (!await ws.persist(next)) return false;
    clearPreview();
    clearTimeout(resultTimer.current);
    setBatchResult(`${indices.length}개 상품에 ${id === 'default' ? '기본 라벨 복원' : '템플릿 적용'} 완료`);
    resultTimer.current = window.setTimeout(() => setBatchResult(''), 3500);
    return true;
  }, [templates, drafts, dialog, ws, clearPreview]);

  const jump = (i: number) => {
    setLocated(i);
    const target = document.querySelector<HTMLElement>(`#stage [data-detail="${i}"]`);
    target?.focus({ preventScroll: true });
    target?.closest('.pdf-target')?.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'instant' : 'smooth' });
  };

  const openTemplate = async (id: number) => {
    if (Object.keys(drafts).length && !await dialog.confirm('저장하지 않은 라벨 텍스트가 있습니다. 템플릿 편집으로 이동할까요?')) return;
    navigate('/templates', { state: { editTemplate: id } });
  };

  const runPrint = async (checkOnly: boolean) => {
    if (ws.latest().busy || plan.blocked) return;
    const warnings = warningLines(plan);
    if (!checkOnly && warnings.length && !await dialog.confirm(warnings.join('\n') + '\n이 항목을 제외하고 출력할까요?')) return;
    const picked = uniqueFileNames(plan.selected.map(({ r, i }) => ({ i, base: pdfFileBase(pdfName(names, rows, i)) || pdfFileBase(r.sku) || 'label' })));
    if (!picked.length) { ws.setMessage('PDF로 만들 상품을 선택하세요.'); return; }
    const { revision } = ws.latest();
    ws.setBusy(true);
    ws.setMessage('선택한 라벨의 인쇄 영역을 검사하고 있습니다.');
    let done = 0;
    try {
      const result = await (await sendJson('/api/preflight', 'POST', { revision, indices: picked.map(p => p.i) })).json() as { errors: string[]; count: number };
      if (result.errors.length) throw Error(result.errors.join('\n'));
      if (checkOnly) {
        const message = [`${picked.length}개 상품, ${result.count}장 검수 완료. 글자 넘침이 없습니다.`, ...warnings].join('\n');
        ws.setMessage(message);
        const shown = dialog.notice(message, { title: '사전 검수 완료', celebrate: true });
        requestAnimationFrame(() => revealResult(document.getElementById('dialog-message')));
        await shown;
        return;
      }
      setCompletedCount(null);
      for (const item of picked) {
        ws.setMessage(`PDF를 생성하고 있습니다. (${done + 1}/${picked.length}) ${rows[item.i].name}`);
        const response = await sendJson('/api/render', 'POST', { revision, index: item.i, filename: item.file });
        download(item.file, await response.blob(), 'application/pdf');
        done++;
        if (done < picked.length) await sleep(400);
      }
      ws.markPrinted(done);
      setCompletedCount(done);
      ws.showSnackbar(`인쇄용 PDF ${done}개를 생성했습니다.`, { tone: 'success', celebrate: true });
    } catch (err) {
      const message = (done ? `PDF ${done}개를 생성한 뒤 중단했습니다: ` : '') + errorMessage(err);
      ws.setMessage(message);
      await dialog.notice(message);
    } finally {
      ws.setBusy(false);
    }
  };

  let content;
  if (editing.editing !== null) {
    content = (
      <>
        <div className="step-head">
          <div>
            <h2 tabIndex={-1} className="section-title"><IconPencil size={20} stroke={1.75} aria-hidden="true" />상품 정보 수정</h2>
            <p className="page-lede">원본 페이지와 대조해 상품 정보를 확인하세요.</p>
          </div>
        </div>
        <ProductEditor editing={editing} inline={false} />
      </>
    );
  } else if (!rows.length) {
    content = (
      <div className="print-empty">
        <h2 tabIndex={-1} className="section-title"><IconPrinter size={20} stroke={1.75} aria-hidden="true" />라벨 인쇄</h2>
        <div className="print-empty-flow" aria-label="작업 순서">
          <span>1. 상품 준비 (엑셀, CSV, PDF 올리기)</span>
          <IconArrowRight size={14} stroke={1.75} aria-hidden="true" />
          <span>2. 템플릿 관리 (양식 만들기)</span>
          <IconArrowRight size={14} stroke={1.75} aria-hidden="true" />
          <strong>3. 라벨 인쇄 (현재)</strong>
          <IconArrowRight size={14} stroke={1.75} aria-hidden="true" />
          <span>상품별 A4 PDF 다운로드</span>
        </div>
        <p className="page-lede">
          이 화면은 파일을 직접 올리는 곳이 아닙니다. 상품 준비에서 상품을 가져오면 템플릿 적용, 사전 검수,
          A4 배치 인쇄용 PDF 다운로드(최대 1,000장)를 진행할 수 있습니다.
        </p>
        <div className="button-row">
          <button type="button" className="btn btn-primary" onClick={() => navigate('/products')}>
            상품 준비로 이동<IconArrowRight size={16} stroke={1.75} aria-hidden="true" />
          </button>
          <a className="btn" href="/api/sample.xlsx" download="sample_products.xlsx">
            <IconDownload size={16} stroke={1.75} aria-hidden="true" />샘플 엑셀 받기
          </a>
          <a className="btn" href="/api/sample.pdf" download="sample_master.pdf">
            <IconDownload size={16} stroke={1.75} aria-hidden="true" />샘플 PDF 받기
          </a>
          <button type="button" className="btn btn-quiet" onClick={() => navigate('/guide')}>
            <IconBook size={16} stroke={1.75} aria-hidden="true" />이용 가이드
          </button>
        </div>
      </div>
    );
  } else {
    content = (
      <>
        <div className="output-heading">
          <h2 tabIndex={-1} className="section-title"><IconPrinter size={20} stroke={1.75} aria-hidden="true" />라벨 인쇄</h2>
          <PrintSummary plan={plan} />
          <div className="button-row print-actions" role="group" aria-label="인쇄 작업">
            <button type="button" className="btn btn-tonal" id="preflight" disabled={plan.blocked} onClick={() => void runPrint(true)}>
              <IconListCheck size={18} stroke={1.75} aria-hidden="true" />사전 검수
            </button>
            <button type="button" className="btn btn-primary" id="print" disabled={plan.blocked} onClick={() => void runPrint(false)}>
              <IconFileDownload size={18} stroke={1.75} aria-hidden="true" />PDF 생성 및 다운로드
            </button>
          </div>
        </div>
        {completedCount !== null && (
          <div className="print-complete-banner" role="status">
            <AnimatedCheckmark size={44} tone="success" label="PDF 생성 완료" />
            <div>
              <strong>인쇄용 PDF {completedCount}개 생성이 완료되었어요</strong>
              <p>브라우저 다운로드 폴더에서 파일을 확인해 주세요.</p>
            </div>
            <button type="button" className="btn btn-quiet btn-sm btn-icon" aria-label="완료 안내 닫기" onClick={() => setCompletedCount(null)}>
              <IconX size={16} stroke={1.75} aria-hidden="true" />
            </button>
          </div>
        )}
        <PrintStatus plan={plan} onJump={jump} />
        <GroupPanel applyTemplate={applyTemplate} />
        <PrintTargets plan={plan} located={located} batchResult={batchResult} applyTemplate={applyTemplate}
          onEdit={i => void editing.toggle(i)} onOpenTemplate={id => void openTemplate(id)} onOpenStudio={() => navigate('/templates')} />
        <div className="button-row print-footer">
          <button type="button" className="btn" onClick={() => navigate('/templates')}>
            <IconTemplate size={18} stroke={1.75} aria-hidden="true" />템플릿 관리
          </button>
          <button type="button" className="btn" id="export" onClick={() => download('extracted_labels.json', JSON.stringify(rows, null, 2), 'application/json')}>
            <IconFileExport size={18} stroke={1.75} aria-hidden="true" />JSON 내보내기
          </button>
        </div>
      </>
    );
  }

  return (
    <fieldset className="step-fieldset printing-step" disabled={ws.busy}>
      <section className="panel step-panel">{content}</section>
    </fieldset>
  );
}
