import { IconChevronDown, IconCopy, IconPlus, IconSearch, IconTrash, IconUpload } from '@tabler/icons-react';
import { useState } from 'react';
import { usePersistentState } from '@/features/workspace/WorkspaceProvider';
import { matchesSearch } from './model';
import { useStudio } from './StudioContext';
import { useTemplateActions } from './useTemplateActions';

const ICON = { size: 16, stroke: 1.75, 'aria-hidden': true } as const;

/** 템플릿: the saved template list with search, copy, share and delete. */
export function Library({ onShare, onOpenImport }: { onShare: (id: number) => Promise<void>; onOpenImport: () => void }) {
  const { s, ws } = useStudio();
  const { openTemplate, deleteTemplate, newTemplate } = useTemplateActions();
  const [open, setOpen] = usePersistentState('studio:libraryOpen', true);
  const [search, setSearch] = usePersistentState('studio:search', '');
  const [sharing, setSharing] = useState<number | null>(null);
  const templates = ws.templates;
  const visible = templates.filter(t => matchesSearch(t, search));
  const currentId = s.editing?.id;

  const share = async (id: number) => {
    setSharing(id);
    try { await onShare(id); } finally { setSharing(null); }
  };

  return (
    <section className="studio-section studio-library">
      <div className="studio-section-head">
        <h3>
          <button type="button" id="library-toggle" className="section-toggle" aria-controls="library-content" aria-expanded={open} onClick={() => setOpen(!open)}>
            <IconChevronDown size={14} stroke={2} aria-hidden="true" />템플릿
            <span className="section-count tabular">{templates.length}</span>
          </button>
        </h3>
        <button type="button" className="btn btn-sm" id="new-template" onClick={() => { void newTemplate(); }}><IconPlus {...ICON} />새 템플릿</button>
      </div>
      <div id="library-content" hidden={!open}>
        <button type="button" className="import-entry" id="open-import" onClick={onOpenImport}>
          <IconUpload size={18} stroke={1.75} aria-hidden="true" />
          <span><b>디자인 가져오기</b><small>PDF 또는 AI 파일에서 불러오기</small></span>
        </button>
        <label className="studio-search">
          <IconSearch {...ICON} />
          <span className="sr-only">업체 또는 템플릿 검색</span>
          <input id="template-search" type="search" placeholder="업체 또는 템플릿 검색" value={search} onChange={e => setSearch(e.target.value)} />
        </label>
        <div className="template-items">
          {visible.map(t => {
            const title = `${t.vendor} / ${t.name}`, current = currentId === t.id;
            return (
              <div key={t.id} className={current ? 'template-item current' : 'template-item'}>
                <button type="button" className="template-item-main" data-edit-template={t.id} aria-current={current} title={`${title} 편집`}
                  onClick={() => { void openTemplate(t.id, false, `[data-edit-template="${t.id}"]`); }}>
                  <span className="template-item-text">
                    <span className="template-vendor">{t.vendor}</span>
                    <strong className="template-name">{t.name}</strong>
                  </span>
                </button>
                <small className="template-size tabular">{t.layout.width} × {t.layout.height} mm / {t.layout.font_size}pt</small>
                <button type="button" className="btn btn-quiet btn-sm btn-icon" data-copy-template={t.id} aria-label={`${title} 복제`} title="복제"
                  onClick={() => { void openTemplate(t.id, true, `[data-copy-template="${t.id}"]`); }}><IconCopy {...ICON} /></button>
                <button type="button" className="btn btn-quiet btn-sm" data-share-template={t.id} disabled={sharing === t.id} onClick={() => { void share(t.id); }}>공유</button>
                <button type="button" className="btn btn-quiet btn-sm btn-icon template-delete" data-delete-template={t.id} aria-label={`${title} 삭제`} title="삭제"
                  onClick={() => { void deleteTemplate(t.id); }}><IconTrash {...ICON} /></button>
              </div>
            );
          })}
          <p id="no-template" className="template-empty" hidden={visible.length > 0}>
            {templates.length ? '검색 결과가 없습니다.' : '아직 저장된 템플릿이 없습니다. 상단에 업체명과 템플릿 이름을 입력해 저장하세요.'}
          </p>
        </div>
      </div>
    </section>
  );
}
