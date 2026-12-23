import { IconChevronDown, IconTemplate } from '@tabler/icons-react';
import { Fragment, useState, type MouseEvent } from 'react';
import { SortControl } from '@/features/products/SortControl';
import { useLabelDrafts, useOpenDetails, usePdfNames, usePdfPicks, usePreview, useSortBy } from '@/features/products/stepState';
import { useWorkspace } from '@/features/workspace/WorkspaceProvider';
import { sortedRows, templateSummary } from '@/features/workspace/products';
import { LabelCard } from './LabelCard';
import { isPicked, pdfName, type PrintPlan } from './printPlan';

interface Props {
  plan: PrintPlan;
  located: number | null;
  batchResult: string;
  applyTemplate: (indices: number[], id: string) => Promise<boolean>;
  onEdit: (index: number) => void;
  onOpenTemplate: (id: number) => void;
  onOpenStudio: () => void;
}

/** The products to print: pick, template, file name and the 상세 편집 panel of each. */
export function PrintTargets({ plan, located, batchResult, applyTemplate, onEdit, onOpenTemplate, onOpenStudio }: Props) {
  const { rows, templates, busy } = useWorkspace();
  const [sortBy, setSortBy] = useSortBy();
  const [picks, setPicks] = usePdfPicks();
  const [names, setNames] = usePdfNames();
  const [drafts] = useLabelDrafts();
  const [open, setOpen] = useOpenDetails();
  const [preview, , clearPreview] = usePreview();
  const [batch, setBatch] = useState('');
  const allPicked = rows.length > 0 && rows.every((_, i) => isPicked(picks, i));
  const somePicked = plan.selected.length > 0 && plan.selected.length < rows.length;

  const pickAll = (checked: boolean) => setPicks(Object.fromEntries(rows.map((_, i) => [i, checked])));
  const toggleDetail = (i: number, event: MouseEvent<HTMLButtonElement>) => {
    if (busy) return;
    const opening = !open.includes(i);
    if (opening) {
      setOpen([...open, i]);
      if (event.currentTarget.getBoundingClientRect().bottom > innerHeight - 240) {
        event.currentTarget.closest('.pdf-target')?.scrollIntoView({ block: 'start', inline: 'nearest' });
      }
    } else {
      setOpen(open.filter(n => n !== i));
      if (preview?.index === i) clearPreview();
    }
  };
  const applyBatch = async () => {
    if (await applyTemplate(plan.selected.map(({ i }) => i), batch)) setBatch('');
  };

  return (
    <section className="pdf-targets" aria-label="PDF 생성 대상">
      <div className="batch-controls">
        <label className="check pick-all">
          <input type="checkbox" id="pdf-pick-all" checked={allPicked} ref={el => { if (el) el.indeterminate = somePicked; }}
            onChange={e => pickAll(e.target.checked)} />출력 상품 전체 선택
        </label>
        <div className="batch-apply">
          <select id="batch-template" className="select" aria-label="선택 상품에 적용할 템플릿" value={batch} onChange={e => setBatch(e.target.value)}>
            <option value="">일괄 변경할 템플릿</option>
            <option value="default">기본 라벨로 복원</option>
            {templates.map(t => <option key={t.id} value={t.id}>{t.vendor} / {t.name}</option>)}
          </select>
          <button type="button" className="btn" id="batch-apply" disabled={!plan.selected.length || !batch} onClick={() => void applyBatch()}>출력 선택 상품에 적용</button>
        </div>
        <button type="button" className="link-button" id="open-studio" onClick={onOpenStudio}>
          <IconTemplate size={16} stroke={1.75} aria-hidden="true" />템플릿 관리 ({templates.length})
        </button>
        <span id="batch-result" className="batch-result" role="status">{batchResult}</span>
        <SortControl value={sortBy} onChange={setSortBy} />
      </div>
      <div className="pdf-target-list" role="region" aria-label="출력 상품 목록" tabIndex={0}>
        <div className="target-columns" aria-hidden="true"><span>상품명</span><span>SKU</span><span>수량</span><span>템플릿</span><span>파일명</span><span>편집</span></div>
        {sortedRows(rows, sortBy).map(({ r, i }) => {
          const picked = isPicked(picks, i);
          const expanded = open.includes(i);
          const summary = templateSummary(r, templates);
          const classes = ['pdf-target', expanded && 'is-open', located === i && 'is-located', !picked && 'is-unpicked'].filter(Boolean).join(' ');
          return (
            <Fragment key={i}>
              <div className={classes}>
                <label className="pdf-target-pick">
                  <input type="checkbox" data-pdf-pick={i} checked={picked} onChange={e => setPicks(current => ({ ...current, [i]: e.target.checked }))} />
                  {r.image && <img className="thumb" src={r.image} alt={`${r.name} 상품 이미지`} />}
                  <b title={r.name}>{r.name}</b>
                </label>
                <span className="target-sku" title={r.sku}><span className="sr-only">SKU </span>{r.sku}</span>
                <strong className="target-qty tabular">{r.label_qty}장</strong>
                <div className="target-details">
                  <select className="select applied-template-select" data-apply-template={i} title={summary} aria-label={`${r.name || r.sku} 템플릿`}
                    value="" disabled={!templates.length && !r.layout}
                    onChange={async e => {
                      const id = e.target.value;
                      const select = e.target;
                      if (!id) return;
                      await applyTemplate([i], id);
                      requestAnimationFrame(() => select.focus({ preventScroll: true }));
                    }}>
                    <option value="" disabled>{summary}</option>
                    {r.layout && <option value="default">기본 라벨로 복원</option>}
                    {templates.filter(t => t.id !== r.template_id || t.revision !== r.template_revision)
                      .map(t => <option key={t.id} value={t.id}>{t.vendor} / {t.name}</option>)}
                  </select>
                </div>
                <label className="pdf-target-name">
                  <span className="sr-only">{r.name} 파일명</span>
                  <input className="input" data-pdf-name={i} value={pdfName(names, rows, i)} placeholder={r.sku} maxLength={100} disabled={!picked}
                    onChange={e => setNames(current => ({ ...current, [i]: e.target.value }))} />
                  <span className="pdf-ext">.pdf</span>
                  <small className="badge badge-warning" data-unsaved={i} hidden={!drafts[i]}>미저장</small>
                </label>
                <div className="target-footer">
                  <button type="button" className="link-button" data-detail={i} aria-label={`${r.name} 상세 편집`} aria-controls={`label-detail-${i}`} aria-expanded={expanded}
                    onClick={e => toggleDetail(i, e)}>
                    {expanded ? '접기' : '상세 편집'}<IconChevronDown className="chevron" size={16} stroke={1.75} aria-hidden="true" />
                  </button>
                </div>
              </div>
              <div className="label-detail" id={`label-detail-${i}`} hidden={!expanded}>
                {expanded && <LabelCard row={r} index={i} onEdit={onEdit} onOpenTemplate={onOpenTemplate} />}
              </div>
            </Fragment>
          );
        })}
      </div>
    </section>
  );
}
