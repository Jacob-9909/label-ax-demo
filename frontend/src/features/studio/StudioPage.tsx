import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import { CanvasArea } from './CanvasArea';
import { DesignImport } from './DesignImport';
import { Inspector } from './Inspector';
import { Library } from './Library';
import { Layers, Palette } from './Palette';
import { PreviewDock } from './PreviewDock';
import { ShareBox } from './ShareBox';
import { StudioBar } from './StudioBar';
import { StudioProvider, useStudio } from './StudioContext';
import { ARROWS, fitsFree, neighbourCell, round1, type ArrowKey } from './model';
import { useShares } from './useShares';
import { useTemplateActions } from './useTemplateActions';
import './studio.css';

export function StudioPage() {
  return <StudioProvider><StudioEditor /></StudioProvider>;
}

function StudioEditor() {
  const { rootRef, s, ws, dialog, busy, update, edit, get, focusLater, undo, redo,
    selectCell, selectElement, removeFreeElement, assignField, dismissTip } = useStudio();
  const { setDraftPart } = ws;
  const { draft, editing, dirty, mode, history } = s;
  const shares = useShares();
  const { save, openTemplate } = useTemplateActions();
  const { key, state } = useLocation();
  const openedFrom = useRef<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const [importOpen, setImportOpen] = useState<boolean | null>(null);

  useEffect(() => {
    setDraftPart('template', dirty ? { id: editing?.id, draft, mode, history } : null);
  }, [setDraftPart, dirty, editing?.id, draft, mode, history]);

  useEffect(() => {
    const id: unknown = state?.editTemplate;
    if (openedFrom.current === key || typeof id !== 'number') return;
    openedFrom.current = key;
    void openTemplate(id, false, '#tpl-vendor');
  }, [key, state, openTemplate]);

  useEffect(() => {
    function shortcuts(e: KeyboardEvent) {
      const target = e.target;
      if (importOpen || dialog.isOpen() || !(target instanceof HTMLElement)) return;
      if (target !== document.body && !rootRef.current?.contains(target)) return;
      const typing = target.matches('input:not([type=radio],[type=checkbox]), select, textarea, [contenteditable]');
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (e.key === 'Enter' && target instanceof HTMLInputElement && typing && !['tpl-vendor', 'tpl-name'].includes(target.id)) {
        e.preventDefault();
        target.blur();
        return;
      }
      if (mod && key === 's') {
        e.preventDefault();
        if (!busy) form.current?.requestSubmit();
        return;
      }
      if (busy || typing || e.altKey) return;
      if (mod && (key === 'z' || key === 'y')) {
        e.preventDefault();
        if (key === 'y' || e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && !e.shiftKey && (key === 'c' || key === 'v') && !window.getSelection()?.toString()) {
        const button = rootRef.current?.querySelector<HTMLButtonElement>(key === 'c' ? '#copy-item' : '#paste-item');
        if (button && !button.disabled) {
          e.preventDefault();
          button.click();
        }
        return;
      }
      if (mod) return;
      const current = get();
      const remove = key === 'delete' || key === 'backspace';
      if (current.mode === 'grid') {
        const cell = target.closest<HTMLButtonElement>('[data-grid-cell]');
        if (!cell) return;
        if (ARROWS.includes(e.key)) {
          e.preventDefault();
          const next = neighbourCell(current.draft.grid, Number(cell.dataset.gridCell), e.key as ArrowKey);
          if (next >= 0) selectCell(next);
        } else if (remove) {
          e.preventDefault();
          assignField('empty');
        }
        return;
      }
      const index = current.freeSelection;
      if (index === null || !(target.closest('#studio-pasteboard') || target === document.body)) return;
      if (key === 'escape') {
        update(prev => ({ ...prev, freeSelection: null }));
      } else if (remove) {
        e.preventDefault();
        removeFreeElement(index);
      } else if (ARROWS.includes(e.key)) {
        e.preventDefault();
        const block = current.draft.elements[index];
        const step = e.shiftKey ? 0.1 : 1;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        const box = { x: round1(Number(block.x) + dx), y: round1(Number(block.y) + dy),
          width: Number(block.width), height: Number(block.height) };
        if (!fitsFree(current.draft, index, box)) return;
        dismissTip();
        edit(d => { Object.assign(d.elements[index], box); });
        selectElement(index);
      }
    }
    document.addEventListener('keydown', shortcuts);
    return () => document.removeEventListener('keydown', shortcuts);
  }, [importOpen, rootRef, dialog, busy, get, undo, redo, update, edit, selectCell, selectElement, removeFreeElement, assignField, dismissTip]);

  return (
    <div className="studio" ref={rootRef} data-mode={mode}>
      {importOpen !== null && <div hidden={!importOpen}>
        <DesignImport open={importOpen} onClose={(focus = '#open-import') => { setImportOpen(false); focusLater(focus); }} />
      </div>}
      {!importOpen && (
        <>
          <ShareBox shares={shares} />
          <form id="template-form" ref={form} autoComplete="off" onSubmit={e => { e.preventDefault(); void save(); }}>
            <fieldset className="studio-form" disabled={busy}>
              <StudioBar />
              <div className="studio-body">
                <aside className="studio-left" aria-label="템플릿과 항목">
                  <Library onShare={shares.shareTemplate} onOpenImport={() => setImportOpen(true)} />
                  <Palette />
                  {mode === 'free' && <Layers />}
                </aside>
                <CanvasArea />
                <aside className="studio-right" aria-label="속성 및 PDF 미리보기">
                  <Inspector />
                  <PreviewDock />
                </aside>
              </div>
            </fieldset>
          </form>
        </>
      )}
    </div>
  );
}
