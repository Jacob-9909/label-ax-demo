import { IconExternalLink, IconFileTypePdf, IconTable, IconUpload } from '@tabler/icons-react';
import { useState, type DragEvent } from 'react';
import { useWorkspace } from '@/features/workspace/WorkspaceProvider';
import { useShowSource, useTableState } from './stepState';

const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes('Files');

/** The upload card: drop product files here or pick an Excel / CSV file or PDFs. */
export function ImportSources({ onPdf, onTable }: { onPdf: (files: File[]) => void; onTable: (file: File) => void }) {
  const { busy, sources, sourceName } = useWorkspace();
  const [{ loading, error }] = useTableState();
  const [showSource, setShowSource] = useShowSource();
  const [dragging, setDragging] = useState(false);
  const disabled = busy || loading;
  const files = sources.length > 1 ? sources.length + '개' : sourceName;

  const onDragOver = (event: DragEvent<HTMLElement>) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = busy ? 'none' : 'copy';
    if (!busy) setDragging(true);
  };
  const onDragLeave = (event: DragEvent<HTMLElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
  };
  const onDrop = (event: DragEvent<HTMLElement>) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    setDragging(false);
    const dropped = Array.from(event.dataTransfer.files);
    if (busy) return;
    if (dropped.length === 1 && /\.(xlsx|xlsm|xls|csv)$/i.test(dropped[0].name)) onTable(dropped[0]);
    else onPdf(dropped);
  };

  return (
    <section className={dragging ? 'import-source source-card drag-active' : 'import-source source-card'} aria-label="상품 파일 업로드"
      onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
      <div className="file-prompt">
        <span className="file-prompt-icon" aria-hidden="true"><IconUpload size={20} stroke={1.75} /></span>
        <div>
          <strong>상품 파일을 여기에 놓거나 선택하세요</strong>
          <p>엑셀 / CSV 10MB, 최대 200개 상품 <span>PDF 최대 10개, 파일당 20MB, 합계 40MB</span></p>
        </div>
      </div>
      <div className="file-buttons">
        <label className={disabled ? 'btn upload-label is-disabled' : 'btn upload-label'} htmlFor="table-file">
          <IconTable size={18} stroke={1.75} aria-hidden="true" />엑셀 / CSV 선택
        </label>
        <input id="table-file" className="sr-only" type="file" disabled={disabled}
          accept=".xlsx,.xlsm,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) onTable(file); }} />
        <label className={disabled ? 'btn upload-label is-disabled' : 'btn upload-label'} htmlFor="pdf-file">
          <IconFileTypePdf size={18} stroke={1.75} aria-hidden="true" />PDF 선택
        </label>
        <input id="pdf-file" className="sr-only" type="file" accept="application/pdf,.pdf" multiple disabled={disabled}
          onChange={e => { const list = Array.from(e.target.files ?? []); e.target.value = ''; if (list.length) onPdf(list); }} />
      </div>
      {loading && <p className="import-status" role="status"><span className="spinner" aria-hidden="true" />열 제목과 데이터를 읽고 있습니다.</p>}
      {error && <p className="table-error" role="alert">{error}</p>}
      {sourceName && (
        <p className="file-origin">불러온 파일: {files}{' '}
          {sources.length > 0 && (
            <button type="button" className="link-button" id="show-source" aria-expanded={showSource !== null}
              onClick={() => setShowSource(showSource === null ? 0 : null)}>
              {showSource !== null ? '원본 닫기' : '원본 미리보기'}
            </button>
          )}
        </p>
      )}
    </section>
  );
}

/** The stored source PDF, picked from the imported files. */
export function SourcePreview() {
  const { sources } = useWorkspace();
  const [showSource, setShowSource] = useShowSource();
  if (showSource === null || !sources.length) return null;
  const url = `/api/source.pdf?index=${showSource}`;
  return (
    <div className="source-preview">
      <div className="source-preview-head">
        <div className="sort-control">
          <label htmlFor="source-index">원본 PDF</label>
          <select id="source-index" className="select" value={showSource} onChange={e => setShowSource(Number(e.target.value))}>
            {sources.map(item => <option key={item.index} value={item.index}>{item.name}</option>)}
          </select>
        </div>
        <a href={url} target="_blank" rel="noopener">새 창으로 열기<IconExternalLink size={14} stroke={1.75} aria-hidden="true" /></a>
      </div>
      <iframe src={url} title="저장된 원본 PDF 미리보기" />
    </div>
  );
}
