import { IconExternalLink, IconEye, IconEyeOff, IconDeviceFloppy, IconPencil, IconTemplate, IconWand } from '@tabler/icons-react';
import type { CSSProperties, ReactNode } from 'react';
import { useDialog } from '@/app/dialog';
import { useLabelDrafts, usePreview } from '@/features/products/stepState';
import { useWorkspace } from '@/features/workspace/WorkspaceProvider';
import { missingFields, TEMPLATE_FIELD_NAMES, templateSummary } from '@/features/workspace/products';
import { errorMessage, sendJson } from '@/lib/api';
import { resetCellFontSizes, scaleGridAxis } from '@/lib/grid';
import type { FieldKey, GridCell, LabelElement, Layout, Product } from '@/lib/types';
import { LayoutInput } from './LayoutInput';
import { labelCopyDraft } from './printPlan';

type LayoutKey = 'width' | 'height' | 'font_size';
const LAYOUT_FIELDS: [LayoutKey, string, string, number, number, number][] = [
  ['width', '가로', 'mm', 0.1, 190, 0.1],
  ['height', '세로', 'mm', 0.1, 130, 0.1],
  ['font_size', '전체 글자', 'pt', 1, 18, 0.1],
];

interface Props {
  row: Product;
  index: number;
  onEdit: (index: number) => void;
  onOpenTemplate: (id: number) => void;
}

/** 상세 편집: edit this product's label text, label size and 추가 문구, and preview one label as PDF. */
export function LabelCard({ row, index: i, onEdit, onOpenTemplate }: Props) {
  const ws = useWorkspace();
  const dialog = useDialog();
  const [drafts, setDrafts] = useLabelDrafts();
  const [preview, setPreview, clearPreview] = usePreview();
  const layout: Layout = row.layout || ws.settings;
  const draft = drafts[i] || {};
  const hasDraft = !!drafts[i];
  const previewing = preview?.index === i && preview.revision === ws.revision;
  const value = (key: string) => String((Object.hasOwn(draft, key) ? draft[key] : row[key]) ?? '');
  const missing = missingFields(row, ws.settings);
  const applied = ws.templates.find(t => t.id === row.template_id);

  const setText = (key: string, text: string) => {
    if (preview?.index === i) clearPreview();
    setDrafts(current => ({ ...current, [i]: { ...current[i], [key]: text } }));
  };

  const textField = (key: string, title: string) => (
    <label className="label-edit-field">
      <span>{title}</span>
      <input className="input" data-text={key} data-index={i} value={value(key)} aria-label={`${row.name} ${title}`} onChange={e => setText(key, e.target.value)} />
    </label>
  );
  const entry = (item: GridCell | LabelElement): ReactNode => {
    if (item.key === 'label_copy') return <span className="label-slot-note">아래 추가 문구에서 편집</span>;
    if (item.key === 'empty') return <span className="label-empty">빈 셀</span>;
    if (item.key === 'static') return <div className="label-static"><span>고정 문구</span><strong>{(item.label || '') + (item.text || '')}</strong></div>;
    const name = TEMPLATE_FIELD_NAMES[item.key as FieldKey];
    return textField(item.key, item.label ? `${name} / ${item.label}` : name);
  };

  let fields: ReactNode;
  if (layout.grid) {
    const grid = layout.grid;
    const style: CSSProperties = {
      gridTemplateColumns: grid.cols.map(n => `minmax(0,${n}fr)`).join(' '),
      gridTemplateRows: grid.rows.map(n => `minmax(51px,${n}fr)`).join(' '),
    };
    fields = (
      <div className="label-edit label-edit-template-grid" style={style}>
        {grid.cells.map((c, n) => (
          <div key={n} className="label-template-cell" style={{ gridRow: `${c.row + 1} / span ${c.row_span}`, gridColumn: `${c.col + 1} / span ${c.col_span}` }}>{entry(c)}</div>
        ))}
      </div>
    );
  } else if (layout.elements) {
    const list = [...layout.elements].sort((a, b) => a.y - b.y || a.x - b.x);
    fields = <div className="label-edit label-edit-template-free">{list.map((item, n) => <div key={n}>{entry(item)}</div>)}</div>;
  } else {
    fields = (
      <div className="label-edit">
        {textField('name', '상품명')}{textField('spec', '규격 / 재질')}{textField('origin', '원산지')}{textField('age', '사용 연령')}
        {row.kc_required === '예' && textField('kc', 'KC 번호')}
        {textField('caution', '주의')}{textField('price_krw', '가격 (원)')}{textField('sku', 'SKU')}
      </div>
    );
  }
  const slots = layout.grid?.cells ?? layout.elements;
  const copyVisible = !slots || slots.some(slot => slot.key === 'label_copy');
  const copyDraft = labelCopyDraft(row);

  const commitLayout = async (key: LayoutKey, title: string, raw: string) => {
    const n = Math.round(Number(raw) * 10) / 10;
    const [, , , min, max] = LAYOUT_FIELDS.find(f => f[0] === key)!;
    if (!Number.isFinite(n) || n < min || n > max) {
      ws.setMessage(`${row.name}의 ${title} 범위를 확인하세요.`);
      return false;
    }
    try {
      const { rows, settings } = ws.latest();
      const next: Layout = { ...(rows[i].layout || settings), [key]: n };
      if (next.grid) next.grid = key === 'font_size' ? resetCellFontSizes(next.grid) : scaleGridAxis(next.grid, key === 'width' ? 'cols' : 'rows', n);
      if (!await ws.persist(rows.map((r, index) => (index === i ? { ...r, layout: next } : r)))) return false;
      clearPreview();
      return true;
    } catch (err) {
      ws.setMessage(errorMessage(err));
      return false;
    }
  };

  const draftCopy = async () => {
    if (copyDraft.length > 500) { await dialog.notice('원본 내용이 500자를 넘습니다. 추가 문구 칸에 필요한 내용만 입력하세요.'); return; }
    if ((drafts[i]?.label_copy ?? row.label_copy) && !await dialog.confirm('작성한 추가 문구를 새 초안으로 바꿀까요?')) return;
    if (preview?.index === i) clearPreview();
    setDrafts(current => ({ ...current, [i]: { ...current[i], label_copy: copyDraft } }));
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`#label-detail-${i} [data-text="label_copy"]`)?.focus());
  };

  const saveText = async () => {
    const { rows } = ws.latest();
    const pending = drafts[i];
    if (!pending) return;
    if (await ws.persist(rows.map((r, index) => (index === i ? { ...r, ...pending } : r)))) {
      setDrafts(current => { const next = { ...current }; delete next[i]; return next; });
      clearPreview();
    }
  };

  const togglePreview = async () => {
    if (previewing) { clearPreview(); return; }
    clearPreview();
    ws.setBusy(true);
    ws.setMessage('PDF 미리보기를 만들고 있습니다.');
    const revision = ws.latest().revision;
    try {
      const response = await sendJson('/api/preview', 'POST', { revision, index: i });
      setPreview({ index: i, url: URL.createObjectURL(await response.blob()), revision });
      ws.setMessage('');
    } catch (err) {
      ws.setMessage(errorMessage(err));
      return;
    } finally {
      ws.setBusy(false);
    }
  };

  return (
    <article className="label-card" aria-label={`${row.name} 상세 편집`}>
      <div className="label-card-side">
        {missing.length > 0 && <p className="notice notice-warning needs-check">라벨에 표시되지 않는 항목: {missing.map(k => TEMPLATE_FIELD_NAMES[k]).join(', ')}</p>}
        <button type="button" className="link-button" data-edit={i} onClick={() => onEdit(i)}>
          <IconPencil size={16} stroke={1.75} aria-hidden="true" />상품 정보 수정
        </button>
        <div className="applied-template">
          <span>적용 중인 양식</span>
          <strong>{templateSummary(row, ws.templates)}</strong>
          {applied && (
            <span className="applied-template-edit">
              <button type="button" className="link-button" data-open-applied={applied.id} onClick={() => onOpenTemplate(applied.id)}>
                <IconTemplate size={16} stroke={1.75} aria-hidden="true" />템플릿 수정
              </button>
              <small>저장 후 다시 적용하세요.</small>
            </span>
          )}
        </div>
        <div className="label-controls">
          {LAYOUT_FIELDS.map(([key, title, unit, min, max, step]) => (
            <LayoutInput key={key} id={`layout-${i}-${key}`} label={title} unit={unit} value={layout[key]} min={min} max={max} step={step}
              onCommit={raw => commitLayout(key, `${title} (${unit})`, raw)} />
          ))}
        </div>
      </div>
      <div className="label-preview-wrap">
        <span className="label-preview-title">라벨 텍스트 수정{layout.grid ? ' / 격자 구성' : layout.elements ? ' / 자유 배치 구성' : ''}</span>
        {fields}
        <div className="label-copy">
          <label className="label-edit-field" htmlFor={`label-copy-${i}`}><span>추가 문구</span></label>
          <textarea id={`label-copy-${i}`} className="textarea" data-text="label_copy" data-index={i} rows={4} maxLength={500}
            value={value('label_copy')} onChange={e => setText('label_copy', e.target.value)} />
          <div className="button-row">
            <button type="button" className="btn btn-sm" data-draft-copy={i} disabled={!copyDraft} onClick={() => void draftCopy()}>
              <IconWand size={16} stroke={1.75} aria-hidden="true" />상품 정보로 문구 초안 만들기
            </button>
            {!copyVisible && <p className="field-hint">이 템플릿에 추가 문구 항목을 배치하면 인쇄에 표시됩니다.</p>}
          </div>
        </div>
        <div className="button-row label-actions">
          <button type="button" className="btn btn-primary" data-save-text={i} disabled={!hasDraft} onClick={() => void saveText()}>
            <IconDeviceFloppy size={16} stroke={1.75} aria-hidden="true" />텍스트 저장
          </button>
          <button type="button" className="btn" data-pdf-preview={i} disabled={hasDraft} onClick={() => void togglePreview()}>
            {previewing ? <IconEyeOff size={16} stroke={1.75} aria-hidden="true" /> : <IconEye size={16} stroke={1.75} aria-hidden="true" />}
            {previewing ? 'PDF 미리보기 닫기' : 'PDF 미리보기'}
          </button>
          <span className="draft-status" data-draft-status={i} role="status">{hasDraft ? '저장하지 않은 변경 사항' : ''}</span>
        </div>
        {previewing && preview && (
          <dialog className="generated-preview preview-dialog" aria-label={`${row.name} 라벨 PDF 미리보기`}
            ref={node => { if (node && !node.open) node.showModal(); }} onClose={clearPreview}>
            <div className="generated-preview-head">
              <strong>생성된 PDF 미리보기</strong>
              <a href={preview.url} target="_blank" rel="noopener">새 창으로 열기<IconExternalLink size={14} stroke={1.75} aria-hidden="true" /></a>
              <button type="button" className="btn btn-sm" onClick={clearPreview}>닫기</button>
            </div>
            <iframe src={preview.url} title={`${row.name} 라벨 PDF 미리보기`} />
            <small>미리보기는 한 장입니다. 실제 PDF에는 지정된 수량이 들어갑니다.</small>
          </dialog>
        )}
      </div>
    </article>
  );
}
