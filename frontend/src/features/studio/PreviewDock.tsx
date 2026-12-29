import { useEffect, useRef } from 'react';
import { IconAlertTriangle, IconExternalLink, IconRefresh, IconX } from '@tabler/icons-react';
import { useStudio } from './StudioContext';
import { previewStateText } from './usePreview';

export function PreviewDock() {
  const { s, ws, selectCell, selectElement, preview } = useStudio();
  const { preview: p, setPreview, schedule, refresh, openPdf, openingPdf } = preview;
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (p.open && !node.open) node.showModal();
    if (!p.open && node.open) node.close();
  }, [p.open]);

  useEffect(() => {
    if (p.open) schedule();
  }, [schedule, p.open, p.view, p.sample, s.draft, s.mode, ws.rows]);

  return (
    <dialog ref={dialog} className="studio-preview" aria-labelledby="preview-title"
      onClose={() => setPreview(prev => ({ ...prev, open: false }))}>
      <div className="preview-title"><h3 id="preview-title">PDF 미리보기 <span className="preview-state" role="status">{previewStateText(p)}</span></h3>
        <button type="button" className="icon-btn" aria-label="미리보기 닫기" onClick={() => setPreview(prev => ({ ...prev, open: false }))}><IconX size={16} stroke={1.75} aria-hidden="true" /></button>
      </div>
      <div className="preview-head">
        <div className="segmented small" role="radiogroup" aria-label="미리보기 범위">
          {([['label', '라벨 1장'], ['sheet', 'A4 배치']] as const).map(([view, title]) => (
            <label key={view}><input type="radio" name="preview_view" checked={p.view === view}
              onChange={() => setPreview(prev => ({ ...prev, view }))} />{title}</label>
          ))}
        </div>
        <button type="button" className="icon-btn" aria-label="미리보기 새로 고침" onClick={() => void refresh(true)}>
          <IconRefresh size={16} stroke={1.75} aria-hidden="true" />
        </button>
        <button type="button" className="icon-btn" aria-label="PDF 새 창에서 열기" disabled={openingPdf} onClick={() => void openPdf()}>
          <IconExternalLink size={16} stroke={1.75} aria-hidden="true" />
        </button>
      </div>
      <label className="preview-sample">미리보기 상품
        <select value={Math.min(p.sample, Math.max(0, ws.rows.length - 1))}
          onChange={e => { const sample = Number(e.target.value); setPreview(prev => ({ ...prev, sample })); }}>
          {ws.rows.length ? ws.rows.map((row, i) => <option key={i} value={i}>{row.name || row.sku || '상품 ' + (i + 1)}</option>)
            : <option value={0}>항목 이름</option>}
        </select>
      </label>
      <div className={['preview-sheet', p.view, p.loading && 'loading', p.error && 'stale'].filter(Boolean).join(' ')} aria-busy={p.loading}>
        {p.image ? <img src={p.image} alt={p.view === 'label' ? '라벨 1장 PDF 미리보기' : 'A4 배치 PDF 미리보기'} />
          : <p className="preview-placeholder">{p.loading ? 'PDF를 그리고 있습니다.' : '라벨을 PDF로 그려 확인합니다.'}</p>}
      </div>
      {(p.error || p.warnings.length > 0) && <div className="preview-notes">
        {p.error ? <p className="preview-error">{p.error}</p> : (
          <ul className="preview-warnings">
            {p.warnings.map(({ kind, index, message }, i) => (
              <li key={i}>{index !== null && kind !== 'layout' && p.mode === s.mode ? (
                <button type="button" className="row-link" onClick={() => { dialog.current?.close(); kind === 'cell' ? selectCell(index) : selectElement(index); }}>
                  <IconAlertTriangle size={14} stroke={1.75} aria-hidden="true" />{message}
                </button>
              ) : <span className="preview-issue">{message}</span>}</li>
            ))}
          </ul>
        )}
      </div>}
    </dialog>
  );
}
