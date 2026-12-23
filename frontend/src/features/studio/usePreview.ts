/** Live PDF preview of the draft (POST /api/template-preview), debounced, with stale responses dropped. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useDialog } from '@/app/dialog';
import { download } from '@/lib/browser';
import { errorMessage, sendJson } from '@/lib/api';
import { usePersistentState, useWorkspace } from '@/features/workspace/WorkspaceProvider';
import { cleanError, previewProblem, previewRequest, sampleRow, type Mode, type StudioState } from './model';

export interface PreviewWarning {
  kind: 'cell' | 'element' | 'layout';
  index: number | null;
  message: string;
}

export interface PreviewState {
  open: boolean;
  view: 'label' | 'sheet';
  /** Index of the product drawn in the preview and on the canvas. */
  sample: number;
  image: string;
  warnings: PreviewWarning[];
  /** Layout mode the warnings belong to. */
  mode: Mode | '';
  columns: number;
  lines: number;
  loading: boolean;
  error: string;
  /** Request body of the image on screen, to skip identical requests. */
  key: string;
}

const KEY = 'studio:preview';
const initialPreview = (): PreviewState => ({ open: false, view: 'label', sample: 0, image: '', warnings: [], mode: '', columns: 0, lines: 0, loading: false, error: '', key: '' });

// Shared by every mount so a response that arrives after leaving and returning is still recognised as stale.
let previewSeq = 0;

export function previewStateText(p: PreviewState) {
  if (p.loading) return '갱신 중';
  if (p.error) return '확인 필요';
  if (p.warnings.length) return `확인할 항목 ${p.warnings.length}건`;
  return p.image ? '글자 넘침 없음' : '';
}

export function usePreview(getStudio: () => StudioState) {
  const { store, latest } = useWorkspace();
  const dialog = useDialog();
  const [preview, setPreview] = usePersistentState<PreviewState>(KEY, initialPreview);
  const [openingPdf, setOpeningPdf] = useState(false);
  const timer = useRef(0);
  const mounted = useRef(false);

  const request = useCallback((format: 'png' | 'pdf') => {
    const s = getStudio(), p = store.get<PreviewState>(KEY);
    return { body: previewRequest(s.draft, s.mode, sampleRow(latest().rows, p.sample), p.view, format), s };
  }, [getStudio, store, latest]);

  const refresh = useCallback(async (force = false) => {
    if (!mounted.current) return;
    const { body, s } = request('png'), key = JSON.stringify(body);
    if (!force && key === store.get<PreviewState>(KEY).key) return;
    const seq = ++previewSeq;
    const problem = previewProblem(body.layout, s.mode, s.draft);
    if (problem) {
      setPreview(p => ({ ...p, key, error: problem, warnings: [], loading: false }));
      return;
    }
    setPreview(p => ({ ...p, loading: true, key }));
    try {
      const result = await (await sendJson('/api/template-preview', 'POST', body)).json() as { image: string; warnings: PreviewWarning[]; columns: number; lines: number };
      if (seq !== previewSeq) return;
      setPreview(p => ({ ...p, image: result.image, warnings: result.warnings, columns: result.columns, lines: result.lines, mode: body.layout.grid ? 'grid' : 'free', error: '' }));
    } catch (err) {
      if (seq !== previewSeq) return;
      setPreview(p => ({ ...p, error: cleanError(errorMessage(err)), warnings: [] }));
    } finally {
      if (seq === previewSeq) setPreview(p => ({ ...p, loading: false }));
    }
  }, [request, setPreview, store]);

  const schedule = useCallback((delay = 650) => {
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { void refresh(); }, delay);
  }, [refresh]);

  useEffect(() => {
    mounted.current = true;
    // A request cut off by leaving the step must not leave the dock saying 갱신 중.
    setPreview(p => (p.loading ? { ...p, loading: false, key: '' } : p));
    return () => { mounted.current = false; ++previewSeq; clearTimeout(timer.current); };
  }, [setPreview]);

  /** Forget warnings of the previous template. */
  const reset = useCallback(() => {
    ++previewSeq;
    setPreview(p => ({ ...p, image: '', warnings: [], key: '', error: '', loading: false }));
  }, [setPreview]);

  const openPdf = useCallback(async () => {
    if (openingPdf) return;
    setOpeningPdf(true);
    // Open the window inside the click so popup blockers allow it, then load the PDF into it.
    const win = window.open('', '_blank');
    try {
      if (win) {
        win.opener = null;
        win.document.title = '라벨 PDF 미리보기';
        win.document.body.textContent = 'PDF를 생성하고 있습니다.';
      }
      const response = await sendJson('/api/template-preview', 'POST', request('pdf').body);
      const blob = await response.blob();
      if (blob.type !== 'application/pdf' || !blob.size) throw Error('PDF 응답을 받지 못했습니다.');
      if (win && !win.closed) {
        const url = URL.createObjectURL(blob);
        win.location.replace(url);
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      } else {
        download('template-preview.pdf', blob, 'application/pdf');
        await dialog.notice('새 창을 열 수 없어 PDF를 다운로드했습니다.');
      }
    } catch (err) {
      win?.close();
      await dialog.notice(cleanError(errorMessage(err)));
    } finally {
      setOpeningPdf(false);
    }
  }, [openingPdf, request, dialog]);

  return { preview, setPreview, refresh, schedule, reset, openPdf, openingPdf };
}

export type PreviewApi = ReturnType<typeof usePreview>;
