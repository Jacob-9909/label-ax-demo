/** Template-level actions: open, copy, delete, start new, save, and switch between grid and free layout. */
import { useCallback, useRef } from 'react';
import { revealResult } from '@/lib/browser';
import { api, errorMessage, getJson, sendJson } from '@/lib/api';
import { equalizeGridAxis, resetCellFontSizes, resizeGridAxis, resizeGridCellHeight, resizeGridCellWidth, resizeGridTrack, scaleGridAxis, type Axis } from '@/lib/grid';
import type { CellKey, Template } from '@/lib/types';
import { usePersistentState } from '@/features/workspace/WorkspaceProvider';
import { applyFieldKey, draftFromTemplate, draftLayout, emptyTemplate, resetHistory, sortTemplates, type Mode, type StudioState } from './model';
import { useStudio } from './StudioContext';

export function useTemplateActions() {
  const { ws, dialog, get, setState, edit, setMessage, focusLater, preview, artboardRef, rootRef } = useStudio();
  const { latest, setBusy, setTemplates } = ws;
  const [, setSearch] = usePersistentState('studio:search', '');
  const templatesRef = useRef(ws.templates);
  templatesRef.current = ws.templates;

  /** Replace the draft and start a fresh undo history. */
  const load = useCallback((next: Partial<StudioState>) => {
    setState(resetHistory({ ...get(), gridSelection: [0], freeSelection: null, previousBlocks: null, ...next }));
    preview.reset();
    setMessage('');
  }, [get, setState, preview, setMessage]);

  const openTemplate = useCallback(async (id: number, copy: boolean, focusSelector?: string) => {
    if (latest().busy) return;
    if (get().dirty && !await dialog.confirm('작성 중인 템플릿을 변경할까요?')) return;
    const template = templatesRef.current.find(t => t.id === id);
    if (!template) return;
    let opened;
    try { opened = draftFromTemplate(template); } catch (err) { setMessage(errorMessage(err)); return; }
    if (copy) opened.draft.name = opened.draft.name.slice(0, 96) + ' 복사본';
    load({ ...opened, editing: copy ? null : template, dirty: copy });
    requestAnimationFrame(() => revealResult(artboardRef.current));
    if (focusSelector) focusLater(focusSelector);
    return true;
  }, [latest, get, dialog, setMessage, load, artboardRef, focusLater]);

  const deleteTemplate = useCallback(async (id: number) => {
    if (latest().busy) return;
    const list = templatesRef.current, position = list.findIndex(t => t.id === id), template = list[position];
    if (!template || !await dialog.confirm(`「${template.name}」을(를) 목록에서 삭제할까요? 이미 적용한 상품의 라벨은 그대로 사용할 수 있습니다.`, {
      title: '템플릿 삭제',
      confirmLabel: '삭제',
      danger: true,
      impact: [
        '목록에서 숨겨지며 내 계정의 삭제한 템플릿에서 복원할 수 있습니다.',
        '이미 적용한 상품의 라벨은 그대로 유지됩니다.',
      ],
    })) return;
    setBusy(true);
    let deleted = false;
    try {
      await api(`/api/templates/${template.id}?revision=${template.revision}`, { method: 'DELETE' });
      deleted = true;
      setTemplates(items => items.filter(t => t.id !== template.id));
      if (get().editing?.id === template.id) setState({ ...get(), editing: null, dirty: true });
      ws.showSnackbar('항목을 삭제했어요', {
        tone: 'info',
        action: {
          label: '되돌리기',
          onClick: async () => {
            try {
              await sendJson(`/api/templates/${template.id}/restore?revision=${template.revision + 1}`, 'POST');
              const refreshed = await getJson<Template[]>('/api/templates');
              setTemplates(sortTemplates(refreshed));
              ws.showSnackbar('템플릿 삭제를 취소했어요.', { tone: 'success', celebrate: true });
            } catch (err) {
              setMessage(errorMessage(err));
            }
          },
        },
      });
    } catch (err) {
      setMessage(errorMessage(err));
    } finally {
      setBusy(false);
    }
    const neighbour = deleted ? list[position + 1] ?? list[position - 1] : template;
    focusLater(neighbour ? `[data-edit-template="${neighbour.id}"]` : '#new-template');
  }, [latest, dialog, setBusy, setTemplates, get, setState, setMessage, focusLater, ws]);

  const newTemplate = useCallback(async () => {
    if (latest().busy) return;
    if (get().dirty && !await dialog.confirm('작성 중인 템플릿을 지울까요?')) return;
    load({ draft: emptyTemplate(), mode: 'grid', editing: null, dirty: false });
    return true;
  }, [latest, get, dialog, load]);

  const save = useCallback(async () => {
    if (latest().busy) return;
    const active = document.activeElement instanceof HTMLElement && rootRef.current?.contains(document.activeElement) ? document.activeElement : null;
    setBusy(true);
    try {
      const { draft, mode, editing } = get();
      const body = { vendor: draft.vendor.trim(), name: draft.name.trim(), layout: draftLayout(draft, mode), ...(editing ? { revision: editing.revision } : {}) };
      const response = await sendJson(editing ? `/api/templates/${editing.id}` : '/api/templates', editing ? 'PUT' : 'POST', body);
      const saved = await response.json() as Template;
      setTemplates(list => sortTemplates([...list.filter(t => t.id !== saved.id), saved]));
      setState({ ...get(), editing: saved, previousBlocks: null, dirty: false });
      setSearch('');
      ws.showSnackbar(editing ? '구성을 저장했습니다.' : '템플릿을 저장했습니다.', { tone: 'success' });
    } catch (err) {
      setMessage(errorMessage(err));
    } finally {
      setBusy(false);
    }
    // The form was disabled while saving; give focus back to where it was.
    if (active) focusLater(() => (active.isConnected ? active : null));
  }, [latest, rootRef, setBusy, get, setTemplates, setState, setSearch, setMessage, focusLater, ws]);

  const switchMode = useCallback(async (value: Mode) => {
    const current = get();
    if (value === current.mode) return;
    if (current.editing && value !== (current.editing.layout.grid ? 'grid' : 'free')
      && !await dialog.confirm('저장하면 기존 템플릿 구성이 선택한 방식으로 교체됩니다. 계속할까요?')) return;
    try {
      const { draft } = get();
      const grid = value === 'grid' ? scaleGridAxis(scaleGridAxis(draft.grid, 'cols', Number(draft.width)), 'rows', Number(draft.height)) : draft.grid;
      edit(d => { d.grid = grid; return { mode: value, gridSelection: [0] }; });
      setMessage('');
    } catch (err) {
      setMessage(errorMessage(err));
    }
  }, [get, dialog, edit, setMessage]);

  /** 표시 항목 of the selected cell. Emptying a filled cell asks first. Returns false when cancelled. */
  const setCellKey = useCallback(async (key: CellKey) => {
    const { draft, gridSelection } = get(), cell = draft.grid.cells[gridSelection[0]];
    if (!cell) return true;
    if (key === 'empty' && cell.key !== 'empty' && !await dialog.confirm('셀의 내용을 비울까요?')) return false;
    edit(d => { applyFieldKey(d.grid.cells[gridSelection[0]], key); });
    focusLater('[data-grid-field="key"]');
    return true;
  }, [get, dialog, edit, focusLater]);

  const setCellWidth = (index: number, value: string) => {
    try {
      const current = get().draft.grid;
      const grid = resizeGridCellWidth(current, index, Number(value));
      if (grid !== current) edit(d => { d.grid = grid; });
      setMessage('');
    } catch (err) {
      setMessage(errorMessage(err));
    }
  };

  const setCellHeight = useCallback((index: number, value: string) => {
    try {
      const current = get().draft.grid;
      const grid = resizeGridCellHeight(current, index, Number(value));
      if (grid !== current) edit(d => { d.grid = grid; });
      setMessage('');
    } catch (err) {
      setMessage(errorMessage(err));
    }
  }, [get, edit, setMessage]);

  const setTrackSize = useCallback((axis: Axis, index: number, value: string) => {
    try {
      const current = get().draft.grid;
      const grid = resizeGridTrack(current, axis, index, Number(value));
      if (grid !== current) edit(d => { d.grid = grid; });
      setMessage('');
    } catch (err) {
      setMessage(errorMessage(err));
    }
  }, [get, edit, setMessage]);

  const equalizeAxis = useCallback((axis: Axis) => {
    try {
      const current = get().draft.grid;
      const grid = equalizeGridAxis(current, axis);
      edit(d => { d.grid = grid; });
      setMessage('');
    } catch (err) {
      setMessage(errorMessage(err));
    }
  }, [get, edit, setMessage]);

  const setRowHeight = useCallback((index: number, value: string) => {
    try {
      const grid = resizeGridAxis(get().draft.grid, 'rows', index, Number(value));
      edit(d => { d.grid = grid; });
      setMessage('');
    } catch (err) {
      setMessage(errorMessage(err));
    }
  }, [get, edit, setMessage]);

  /** Label width or height in grid mode: scale the rows or columns to the new total. */
  const setGridSize = useCallback((name: 'width' | 'height', value: string) => {
    const axis: Axis = name === 'width' ? 'cols' : 'rows';
    const rounded = Math.round(Number(value) * 10) / 10;
    try {
      const grid = scaleGridAxis(get().draft.grid, axis, rounded);
      edit(d => { d.grid = grid; d[name] = rounded; });
      setMessage('');
    } catch (err) {
      const grid = get().draft.grid;
      edit(d => { d[name] = grid[axis].reduce((a, b) => a + b, 0); });
      setMessage(errorMessage(err));
    }
  }, [get, edit, setMessage]);

  /** Base font size. In grid mode a valid size also clears every cell's own size. */
  const setFontSize = useCallback((value: string, valid: boolean) => {
    edit(d => {
      if (get().mode === 'grid' && valid) d.grid = resetCellFontSizes(d.grid);
      d.font_size = value;
    }, true);
  }, [edit, get]);

  return { openTemplate, deleteTemplate, newTemplate, save, switchMode, setCellKey, setRowHeight, setCellWidth, setCellHeight, setTrackSize, equalizeAxis, setGridSize, setFontSize, load };
}
