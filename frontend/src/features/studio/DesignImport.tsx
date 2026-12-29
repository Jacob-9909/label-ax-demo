import { IconArrowBackUp, IconUpload } from '@tabler/icons-react';
import { useEffect, useRef, useState } from 'react';
import { api, errorMessage, getJson } from '@/lib/api';
import type { CellKey, Layout } from '@/lib/types';
import { defaultElements, draftFromTemplate, FIELD_ENTRIES, FIELD_PREFIXES } from './model';
import { useStudio } from './StudioContext';
import { useTemplateActions } from './useTemplateActions';

interface DesignItem {
  id: number;
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  field: CellKey;
  label: string;
  score: number;
  confidence: number | null;
  reason: string;
}

interface DesignResult {
  file: { name: string; text_source: string; page: number; pages: number };
  label: { width: number; height: number };
  items: DesignItem[];
  slot_items: (number | null)[];
  steps: { title: string; detail: string; status: 'warn' | 'ok' | 'info' }[];
  template: { vendor: string; name: string; layout: Layout };
  source_image: string;
  preview: string;
}

const stages = ['파일 확인', '라벨 영역 찾기', '글자 추출', '격자 감지', '항목 자동 분류', '템플릿 초안 만들기', '인쇄 검사'];

export function DesignImport({ open, onClose }: { open: boolean; onClose: (focus?: string) => void }) {
  const { ws, dialog, get, setMessage } = useStudio();
  const { load } = useTemplateActions();
  const [result, setResult] = useState<DesignResult | null>(null);
  const [items, setItems] = useState<DesignItem[]>([]);
  const [error, setError] = useState('');
  const [fileName, setFileName] = useState('');
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [initialPage, setInitialPage] = useState(1);
  const [vendor, setVendor] = useState('');
  const [name, setName] = useState('');
  const [active, setActive] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const [loading, setLoading] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const selects = useRef(new Map<number, HTMLSelectElement>());

  useEffect(() => { if (open) heading.current?.focus(); }, [open, result]);

  async function analyze(file: File, page = 1) {
    if (ws.latest().busy) return;
    if (!/\.(pdf|ai)$/i.test(file.name)) return setError('PDF 또는 AI 파일만 템플릿으로 만들 수 있습니다.');
    if (file.size > 20 * 1024 * 1024) return setError('디자인 파일은 20MB 이하여야 합니다.');
    setError('');
    setFileName(file.name);
    setLoading(true);
    ws.setBusy(true);
    const data = new FormData();
    data.append('file', file);
    try {
      const analyzed = await getJson<DesignResult>(`/api/template-import?page=${page}`, { method: 'POST', body: data });
      setSourceFile(file);
      setResult(analyzed);
      setItems(analyzed.items);
      setVendor(analyzed.template.vendor);
      setName(analyzed.template.name);
      setActive(null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
      ws.setBusy(false);
    }
  }

  function pick(files: FileList | null) {
    if (!files?.length) return;
    if (files.length > 1) return setError('템플릿으로 만들 파일을 하나만 올려 주세요.');
    if (!Number.isInteger(initialPage) || initialPage < 1) return setError('1 이상의 페이지 번호를 입력해 주세요.');
    void analyze(files[0], initialPage);
  }

  async function sample() {
    try {
      setLoading(true);
      const response = await api('/api/sample-design.pdf?kind=grid');
      const file = new File([await response.blob()], 'sample-label.pdf', { type: 'application/pdf' });
      await analyze(file);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  async function changePage(page: number) {
    if (!result || !sourceFile || page === result.file.page) return;
    if ((JSON.stringify(items) !== JSON.stringify(result.items) || vendor !== result.template.vendor || name !== result.template.name)
      && !await dialog.confirm('다른 페이지를 분석하면 이 화면에서 수정한 내용이 사라집니다. 계속할까요?')) return;
    await analyze(sourceFile, page);
  }

  function remap(id: number, field: CellKey, label?: string) {
    setItems(list => list.map(item => item.id !== id ? item : {
      ...item, field, label: field === 'static' || field === 'empty' ? '' : label ?? (item.label || FIELD_PREFIXES[field] || ''),
    }));
  }

  async function apply() {
    if (!result) return;
    if (get().dirty && !await dialog.confirm('작성 중인 템플릿을 가져온 초안으로 바꿀까요?')) return;
    try {
      const layout = structuredClone(result.template.layout);
      const itemFor = (slot: number) => items.find(item => item.id === result.slot_items[slot]);
      if (layout.grid) {
        layout.grid.cells.forEach((cell, slot) => {
          const item = itemFor(slot);
          if (!item) return;
          Object.assign(cell, { key: item.field, label: item.label, text: item.field === 'static' ? item.text : '' });
          if (item.field === 'empty') cell.font_size = null;
        });
      } else if (layout.elements) {
        layout.elements = layout.elements.flatMap((element, slot) => {
          const item = itemFor(slot);
          if (!item) return [element];
          if (item.field === 'empty') return [];
          return [{ ...element, key: item.field, label: item.label, text: item.field === 'static' ? item.text : '' }];
        });
        if (!layout.elements.length) layout.elements = defaultElements(layout.width, layout.height);
      }
      const imported = draftFromTemplate({ vendor: vendor.trim(), name: name.trim(), layout });
      load({ ...imported, editing: null, dirty: true });
      setMessage(result.file.name + '에서 템플릿 초안을 만들었습니다. 업체명과 이름을 확인하고 저장하세요.');
      setError('');
      onClose(imported.draft.vendor ? '#tpl-name' : '#tpl-vendor');
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  const phase = result ? 2 : loading ? 1 : 0;
  return (
    <div className="import-mode">
      <header className="studio-bar">
        <button type="button" className="btn btn-sm" disabled={loading} onClick={() => onClose()}>
          <IconArrowBackUp size={16} stroke={1.75} aria-hidden="true" />템플릿 목록으로 돌아가기
        </button>
        <div className="studio-heading"><h2 className="studio-title" ref={heading} tabIndex={-1}>파일로 템플릿 만들기</h2></div>
        <ol className="import-stepper" aria-label="진행 단계">
          {['파일 첨부', '분석', '검토와 수정', '캔버스로 가져오기'].map((step, i) => (
            <li key={step} className={i === phase ? 'current' : i < phase ? 'done' : ''} aria-current={i === phase ? 'step' : undefined}>
              <span aria-hidden="true">{i + 1}</span>{step}
            </li>
          ))}
        </ol>
      </header>
      <div className="import-body">
        {result ? (
          <div className="import-review">
            <section className="import-col import-source">
              <div className="studio-section-head">
                <h3>원본 <span>{result.file.name}</span></h3>
                <span className="import-meta">{result.label.width} × {result.label.height} mm / {result.file.text_source}</span>
              </div>
              {result.file.pages > 1 && <label className="ins-field">분석할 페이지
                <select value={result.file.page} disabled={loading} onChange={e => void changePage(Number(e.target.value))}>
                  {Array.from({ length: result.file.pages }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}쪽 / {result.file.pages}쪽</option>)}
                </select>
              </label>}
              {result.file.pages > 1 && <p className="inspector-note">페이지마다 분석해 캔버스로 가져온 뒤 각각 저장하세요.</p>}
              <div className="source-frame" style={{ aspectRatio: result.label.width / result.label.height }}>
                <img src={result.source_image} alt="원본 라벨 디자인" />
                {items.map(item => (
                  <button key={item.id} type="button"
                    className={['source-box', item.field === 'empty' ? 'excluded' : item.field, item.id === active && 'active'].filter(Boolean).join(' ')}
                    style={{ left: item.x / result.label.width * 100 + '%', top: item.y / result.label.height * 100 + '%',
                      width: item.w / result.label.width * 100 + '%', height: item.h / result.label.height * 100 + '%' }}
                    aria-label={(item.id + 1) + '번 ' + item.text}
                    onClick={() => { setActive(item.id); selects.current.get(item.id)?.focus(); }}><span>{item.id + 1}</span></button>
                ))}
              </div>
              <p className="inspector-note">번호로 원본의 글자와 매핑 표를 대조할 수 있습니다.</p>
              <details className="analysis-details" open={result.file.name === 'sample-label.pdf' || undefined}>
                <summary>분석 과정 <span>{result.steps.length}단계</span></summary>
                <ol className="analysis-steps">
                  {result.steps.map(step => (
                    <li key={step.title} className={'is-' + step.status}>
                      <span className="step-mark" aria-hidden="true">{step.status === 'warn' ? '!' : '✓'}</span>
                      <div><b>{step.title}</b><p>{step.detail}</p></div>
                    </li>
                  ))}
                </ol>
              </details>
            </section>
            <section className="import-col import-mapping">
              <h3>항목 매핑 <span>{items.length}개</span></h3>
              <p className="studio-hint">상품마다 달라지는 값은 상품 항목으로, 모든 상품에 같은 문구는 고정 문구로 지정하세요.</p>
              <div className="mapping-wrap">
                <table className="mapping-table">
                  <colgroup><col className="col-no" /><col /><col className="col-field" /><col className="col-label" /></colgroup>
                  <thead><tr><th>#</th><th>원본 글자</th><th>항목</th><th>앞 문구</th></tr></thead>
                  <tbody>
                    {items.map(item => (
                      <tr key={item.id} className={[item.id === active && 'active', item.score < 0.6 && 'low'].filter(Boolean).join(' ')}
                        onFocus={() => setActive(item.id)}>
                        <td className="item-no">{item.id + 1}</td>
                        <td className="item-text"><span>{item.text}</span>
                          <small>{item.reason} / <b className="item-score">신뢰도 {Math.round(item.score * 100)}%</b>
                            {item.confidence !== null && ' / OCR ' + Math.round(item.confidence) + '%'}</small>
                        </td>
                        <td><select ref={node => { if (node) selects.current.set(item.id, node); else selects.current.delete(item.id); }}
                          aria-label={(item.id + 1) + '번 항목'} value={item.field} onChange={e => remap(item.id, e.target.value as CellKey)}>
                          {FIELD_ENTRIES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                          <option value="empty">제외</option>
                        </select></td>
                        <td><input aria-label={(item.id + 1) + '번 앞 문구'} value={item.label} maxLength={80}
                          disabled={item.field === 'empty' || item.field === 'static'}
                          onChange={e => remap(item.id, item.field, e.target.value)} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            <section className="import-col import-result">
              <h3>템플릿 초안</h3>
              <label className="ins-field">업체명<input value={vendor} maxLength={100} onChange={e => setVendor(e.target.value)} /></label>
              <label className="ins-field">템플릿 이름<input value={name} maxLength={100} onChange={e => setName(e.target.value)} /></label>
              <p className="import-meta">{result.template.layout.width} × {result.template.layout.height} mm / {result.template.layout.font_size}pt /
                {result.template.layout.grid ? ' 격자형' : ' 자유 배치형'}</p>
              <figure className="import-preview">
                <img src={result.preview} alt="분석한 초안의 PDF 미리보기" />
                <figcaption>처음 분석한 초안입니다. 매핑을 수정했다면 캔버스의 PDF 미리보기에서 결과를 확인하세요.</figcaption>
              </figure>
              {error && <p className="import-error" role="alert">{error}</p>}
              <div className="import-apply">
                <button type="button" className="btn" disabled={loading} onClick={async () => {
                  if ((JSON.stringify(items) !== JSON.stringify(result.items) || vendor !== result.template.vendor || name !== result.template.name)
                    && !await dialog.confirm('다른 파일을 선택하면 이 화면에서 수정한 내용이 사라집니다. 계속할까요?')) return;
                  setResult(null); setError('');
                }}>다른 파일</button>
                <button type="button" className="btn btn-primary" disabled={loading} onClick={() => void apply()}>캔버스로 가져오기</button>
              </div>
            </section>
          </div>
        ) : (
          <div className="import-pick">
            <section className={dragging ? 'import-drop drag-active' : 'import-drop'} aria-busy={loading}
              onDragOver={e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragging(!loading); } }}
              onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false); }}
              onDrop={e => { e.preventDefault(); setDragging(false); pick(e.dataTransfer.files); }}>
              <IconUpload size={32} stroke={1.75} aria-hidden="true" />
              <h3>{loading ? fileName + ' 분석 중' : '라벨 디자인 업로드'}</h3>
              <p>{loading ? '글자와 선을 읽고 있습니다. 스캔본은 OCR로 처리합니다.' : '20MB 이하의 PDF 또는 PDF 호환 AI 파일을 선택하세요. 여러 페이지는 각각 분석할 수 있습니다.'}</p>
              <label className="ins-field">먼저 분석할 페이지<input type="number" min="1" step="1" value={initialPage} disabled={loading}
                onChange={e => setInitialPage(Number(e.target.value))} /></label>
              {error && <p className="import-error" role="alert">{error}</p>}
              <div className="import-actions">
                <button type="button" className="btn btn-primary" disabled={loading} onClick={() => fileInput.current?.click()}>파일 선택</button>
                <input id="design-file" ref={fileInput} type="file" accept=".pdf,.ai" hidden disabled={loading}
                  onChange={e => { pick(e.currentTarget.files); e.currentTarget.value = ''; }} />
              </div>
            </section>
            <section className="import-process" aria-label="처리 과정">
              <h3>처리 단계</h3>
              <ol className={loading ? 'process-list running' : 'process-list'}>
                {stages.map((stage, i) => <li key={stage}><span className="process-no" aria-hidden="true">{i + 1}</span><b>{stage}</b></li>)}
              </ol>
              <p className="inspector-note">Illustrator에서는 PDF 호환 파일 만들기를 켜고 저장하거나 PDF로 내보내 주세요.</p>
              <p>샘플 라벨을 분석하면 원본의 번호와 항목 매핑을 비교하고 인쇄 검사 결과까지 확인할 수 있습니다.</p>
              <button type="button" className="btn" disabled={loading} onClick={() => void sample()}>샘플 라벨로 인식 과정 보기</button>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
