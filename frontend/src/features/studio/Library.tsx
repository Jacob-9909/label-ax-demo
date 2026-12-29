import { IconCopy, IconPlus, IconSearch, IconTemplate, IconTrash, IconUpload } from '@tabler/icons-react';
import { useState } from 'react';
import type { Layout } from '@/lib/types';
import { TEMPLATE_FIELD_NAMES } from '@/features/workspace/products';
import { usePersistentState } from '@/features/workspace/WorkspaceProvider';
import { matchesSearch } from './model';
import { useStudio } from './StudioContext';
import { useTemplateActions } from './useTemplateActions';

const ICON = { size: 16, stroke: 1.75, 'aria-hidden': true } as const;

function TemplateThumbnail({ layout }: { layout: Layout }) {
  const { grid, elements, width, height } = layout;
  const fieldText = (item: NonNullable<Layout['elements']>[number] | NonNullable<Layout['grid']>['cells'][number]) =>
    item.key === 'empty' ? '' : item.key === 'static' ? item.label + item.text : item.label || TEMPLATE_FIELD_NAMES[item.key];
  return (
    <div className="template-thumbnail" aria-hidden="true">
      {grid ? (
        <div className="template-mini-label template-mini-grid" style={{
          aspectRatio: width / height,
          gridTemplateColumns: grid.cols.map(size => `minmax(0, ${size}fr)`).join(' '),
          gridTemplateRows: grid.rows.map(size => `minmax(0, ${size}fr)`).join(' '),
        }}>
          {grid.cells.map(cell => <span key={`${cell.row}:${cell.col}`} style={{
            gridColumn: `${cell.col + 1} / span ${cell.col_span}`, gridRow: `${cell.row + 1} / span ${cell.row_span}`, textAlign: cell.align,
          }}>{fieldText(cell)}</span>)}
        </div>
      ) : elements ? (
        <div className="template-mini-label" style={{ aspectRatio: width / height }}>
          {elements.map((item, index) => <span key={index} style={{
            position: 'absolute', left: item.x / width * 100 + '%', top: item.y / height * 100 + '%',
            width: item.width / width * 100 + '%', height: item.height / height * 100 + '%', textAlign: item.align,
          }}>{fieldText(item)}</span>)}
        </div>
      ) : <span>기본 라벨</span>}
    </div>
  );
}

export function Library({ onEdit, onShare, onOpenImport }: {
  onEdit: () => void;
  onShare: (id: number) => Promise<void>;
  onOpenImport: () => void;
}) {
  const { s, ws } = useStudio();
  const { openTemplate, deleteTemplate, newTemplate } = useTemplateActions();
  const [search, setSearch] = usePersistentState('studio:search', '');
  const [sharing, setSharing] = useState<number | null>(null);
  const visible = ws.templates.filter(template => matchesSearch(template, search));

  async function share(id: number) {
    setSharing(id);
    try { await onShare(id); } finally { setSharing(null); }
  }

  return (
    <section aria-labelledby="template-library-title">
      <div className="template-catalog-head">
        <h2 id="template-library-title" className="page-title section-title" tabIndex={-1}>
          <IconTemplate size={20} stroke={1.75} aria-hidden="true" />템플릿 관리
        </h2>
        <div className="button-row">
          {s.dirty && <button type="button" className="btn" onClick={onEdit}>작성 중인 템플릿 열기</button>}
          <button type="button" className="btn" id="open-import" onClick={onOpenImport}><IconUpload {...ICON} />디자인 가져오기</button>
          <button type="button" className="btn btn-primary" id="new-template"
            onClick={async () => { if (await newTemplate()) onEdit(); }}><IconPlus {...ICON} />새 템플릿 만들기</button>
        </div>
      </div>
      <label className="studio-search">
        <IconSearch {...ICON} />
        <span className="sr-only">업체 또는 템플릿 검색</span>
        <input id="template-search" type="search" placeholder="업체 또는 템플릿 검색" value={search} onChange={e => setSearch(e.target.value)} />
      </label>
      <div className="template-cards">
        {visible.map(template => {
          const title = `${template.vendor} / ${template.name}`;
          return (
            <article key={template.id} className="template-card panel">
              <button type="button" className="template-card-open" data-edit-template={template.id} aria-label={`${title} 편집`}
                onClick={async () => { if (await openTemplate(template.id, false)) onEdit(); }}>
                <TemplateThumbnail layout={template.layout} />
                <span className="template-card-name"><small>{template.vendor}</small><strong>{template.name}</strong></span>
              </button>
              <div className="template-card-footer">
                <small>{template.layout.width} × {template.layout.height} mm / {template.layout.grid ? '격자형' : template.layout.elements ? '자유 배치형' : '기본 라벨'}</small>
                <div className="button-row">
                  <button type="button" className="btn btn-quiet btn-sm btn-icon" aria-label={`${title} 복제`} title="복제"
                    onClick={async () => { if (await openTemplate(template.id, true)) onEdit(); }}><IconCopy {...ICON} /></button>
                  <button type="button" className="btn btn-quiet btn-sm" disabled={sharing === template.id} onClick={() => void share(template.id)}>공유</button>
                  <button type="button" className="btn btn-quiet btn-sm btn-icon" aria-label={`${title} 삭제`} title="삭제"
                    onClick={() => void deleteTemplate(template.id)}><IconTrash {...ICON} /></button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
      {!visible.length && <p className="empty-state">{ws.templates.length ? '검색 결과가 없습니다.' : '저장된 템플릿이 없습니다.'}</p>}
    </section>
  );
}
