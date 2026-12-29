import { IconArrowLeft, IconArrowBackUp, IconArrowForwardUp, IconArrowRight, IconDeviceFloppy, IconLayoutBoardSplit, IconTable, IconTemplate } from '@tabler/icons-react';
import { useNavigate } from 'react-router';
import type { Mode } from './model';
import { useStudio } from './StudioContext';
import { useTemplateActions } from './useTemplateActions';

const ICON = { size: 16, stroke: 1.75, 'aria-hidden': true } as const;

export function StudioBar({ onBack }: { onBack: () => void }) {
  const { s, edit, checkpoint, busy, undo, redo, ws } = useStudio();
  const { switchMode } = useTemplateActions();
  const navigate = useNavigate();
  const { draft, editing, dirty, mode, history } = s;
  const state = editing ? (dirty ? '저장하지 않은 변경' : '저장됨') : '새 템플릿';

  return (
    <header className="studio-bar">
      <div className="studio-heading">
        <button type="button" className="btn btn-sm btn-quiet btn-icon" onClick={onBack} title="템플릿 목록" aria-label="템플릿 목록">
          <IconArrowLeft {...ICON} />
        </button>
        <h2 tabIndex={-1} className="studio-title"><IconTemplate size={18} stroke={1.75} aria-hidden="true" />템플릿 디자인</h2>
        <span className={dirty ? 'badge badge-warning studio-state' : 'badge studio-state'} id="studio-state">{state}</span>
      </div>
      <div className="studio-identity">
        <label className="sr-only" htmlFor="tpl-vendor">업체명</label>
        <input id="tpl-vendor" name="vendor" maxLength={100} required onBlur={checkpoint} placeholder="업체명" value={draft.vendor}
          onChange={e => { const value = e.target.value; edit(d => { d.vendor = value; }, true); }} />
        <span aria-hidden="true">/</span>
        <label className="sr-only" htmlFor="tpl-name">템플릿 이름</label>
        <input id="tpl-name" name="name" maxLength={100} required onBlur={checkpoint} placeholder="템플릿 이름" value={draft.name}
          onChange={e => { const value = e.target.value; edit(d => { d.name = value; }, true); }} />
      </div>
      <div className="segmented" role="radiogroup" aria-label="구성 방식">
        {([['grid', IconTable, '격자형'], ['free', IconLayoutBoardSplit, '자유 배치형']] as const).map(([value, Icon, text]) => (
          <label key={value}>
            <input type="radio" name="template_mode" value={value} checked={mode === value} onChange={() => { void switchMode(value as Mode); }} />
            <Icon {...ICON} />{text}
          </label>
        ))}
      </div>
      <div className="studio-bar-actions">
        <div className="icon-group" role="group" aria-label="편집 기록">
          <button type="button" className="btn btn-quiet btn-sm" id="studio-undo" aria-label="되돌리기" title="되돌리기 (Ctrl+Z)"
            disabled={busy || history.past.length < 2} onClick={undo}>
            <IconArrowBackUp {...ICON} /><span>되돌리기</span>
          </button>
          <button type="button" className="btn btn-quiet btn-sm btn-icon" id="studio-redo" aria-label="다시 실행" title="다시 실행 (Ctrl+Shift+Z)"
            disabled={busy || !history.future.length} onClick={redo}>
            <IconArrowForwardUp {...ICON} />
          </button>
        </div>
        <div className="template-save">
          <button type="submit" className="btn btn-primary" title="저장 (Ctrl+S)" aria-busy={busy || undefined}>
            <IconDeviceFloppy {...ICON} />{editing ? '구성 저장' : '템플릿 저장'}
          </button>
        </div>
        <button type="button" className="btn btn-tonal" disabled={!ws.rows.length} onClick={() => navigate('/labels')}>
          라벨 인쇄<IconArrowRight {...ICON} />
        </button>
      </div>
    </header>
  );
}
