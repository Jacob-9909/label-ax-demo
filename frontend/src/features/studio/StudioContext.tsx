/**
 * State and editing actions of the template studio, shared by its panels through context.
 *
 * The draft lives in the workspace's persistent store (key `studio:state`), so it survives switching steps.
 * `update(fn)` records an undo step after the change; `update(fn, true)` is a live change (typing, dragging)
 * whose undo step is recorded on the next committed change, as the legacy `checkpoint()` did.
 */
import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useDialog } from '@/app/dialog';
import { reorderBlocks } from '@/lib/geometry';
import { addGridAxis, mergeGridCells, removeGridAxis, splitGridCell, type Axis } from '@/lib/grid';
import { errorMessage } from '@/lib/api';
import type { CellKey, FieldKey, GridCell } from '@/lib/types';
import { usePersistentState, useWorkspace } from '@/features/workspace/WorkspaceProvider';
import {
  applyFieldKey, fitElementsToLabel, freeConflicts, initialStudioState, MAX_BLOCKS, numericBoxes, placeFreeElement, redo as redoState, round1, sampleRow, stackElements,
  undo as undoState, withCheckpoint, type DraftElement, type Mode, type SampleContext, type StudioState, type TemplateDraft,
} from './model';
import { usePreview, type PreviewApi } from './usePreview';

export const STATE_KEY = 'studio:state';

export type Clipboard =
  | { mode: 'grid'; item: Pick<GridCell, 'key' | 'label' | 'text' | 'align' | 'font_size'> }
  | { mode: 'free'; item: DraftElement };

type FocusTarget = string | HTMLElement | (() => HTMLElement | null | undefined);
export type GridOp = { kind: 'add' | 'remove'; axis: Axis } | { kind: 'merge' } | { kind: 'split' };

function useStudioValue() {
  const ws = useWorkspace();
  const { store, setMessage } = ws;
  const dialog = useDialog();
  const [s, setState] = usePersistentState<StudioState>(STATE_KEY, initialStudioState);
  const get = useCallback(() => store.get<StudioState>(STATE_KEY), [store]);

  const update = useCallback((fn: (s: StudioState) => StudioState, live = false) => {
    setState(prev => { const next = fn(prev); return live ? next : withCheckpoint(next); });
  }, [setState]);
  /** Change a copy of the draft and mark it dirty. Return other state fields to change with it. */
  const edit = useCallback((fn: (draft: TemplateDraft, s: StudioState) => Partial<StudioState> | void, live = false) => {
    update(prev => {
      const draft = structuredClone(prev.draft);
      const extra = fn(draft, prev) ?? {};
      return { ...prev, dirty: true, ...extra, draft };
    }, live);
  }, [update]);
  const checkpoint = useCallback(() => setState(withCheckpoint), [setState]);

  // ---- Focus after the next render (the legacy code re-rendered and then focused by selector). ----
  const rootRef = useRef<HTMLDivElement>(null);
  const artboardRef = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<{ target: FocusTarget; scroll: boolean } | null>(null);
  const flushFocus = useCallback(() => {
    const request = pendingFocus.current;
    if (!request) return;
    pendingFocus.current = null;
    const { target } = request;
    const element = typeof target === 'string' ? rootRef.current?.querySelector<HTMLElement>(target) ?? document.querySelector<HTMLElement>(target)
      : typeof target === 'function' ? target() : target;
    element?.focus({ preventScroll: !request.scroll });
  }, []);
  useLayoutEffect(flushFocus);
  const focusLater = useCallback((target: FocusTarget, scroll = false) => {
    pendingFocus.current = { target, scroll };
    requestAnimationFrame(flushFocus);
  }, [flushFocus]);

  // ---- View state kept across steps ----
  const [fieldNames, setFieldNames] = usePersistentState('studio:fieldNames', false);
  const [format, setFormat] = useState<Pick<GridCell, 'align' | 'font_size'> | null>(null);
  const [clipboard, setClipboard] = usePersistentState<Clipboard | null>('studio:clipboard', null);
  const [dismissedTips, setDismissedTips] = usePersistentState<Mode[]>('studio:tips', []);
  const tipSeen = (mode: Mode) => { try { return !!localStorage.getItem('studio-tip-' + mode); } catch { return false; } };
  const tipVisible = !dismissedTips.includes(s.mode) && !tipSeen(s.mode);
  const dismissTip = useCallback(() => {
    const mode = get().mode;
    if (store.get<Mode[]>('studio:tips').includes(mode) || tipSeen(mode)) return;
    setDismissedTips(list => [...list, mode]);
    try { localStorage.setItem('studio-tip-' + mode, 'seen'); } catch { /* private mode */ }
  }, [get, store, setDismissedTips]);

  // Palette drag and drop: the field being dragged and the cell (index) or canvas under it.
  const draggedField = useRef<CellKey | null>(null);
  const [dropTarget, setDropTarget] = useState<number | 'canvas' | null>(null);

  const preview: PreviewApi = usePreview(get);
  const sample: SampleContext = useMemo(() => ({ row: sampleRow(ws.rows, preview.preview.sample), fieldNames }), [ws.rows, preview.preview.sample, fieldNames]);

  // ---- Editing actions ----
  const cellSelector = (i: number) => `[data-grid-cell="${i}"]`;
  const blockSelector = (i: number) => `[data-drag-element="${i}"]`;

  const selectCell = useCallback((i: number) => {
    update(prev => ({ ...prev, gridSelection: [i] }));
    focusLater(cellSelector(i));
  }, [update, focusLater]);

  const selectElement = useCallback((i: number | null, focus: 'canvas' | 'layer' = 'canvas', mode: 'replace' | 'toggle' = 'replace') => {
    update(prev => {
      if (i === null) return { ...prev, freeSelection: [] };
      const next = mode === 'toggle'
        ? (prev.freeSelection.includes(i) ? prev.freeSelection.filter(n => n !== i) : [...prev.freeSelection, i].sort((a, b) => a - b))
        : [i];
      return { ...prev, freeSelection: next };
    });
    if (i !== null) focusLater(focus === 'canvas' ? blockSelector(i) : `[data-select-element="${i}"]`);
  }, [update, focusLater]);

  const selectElements = useCallback((indices: number[]) => {
    update(prev => {
      const valid = [...new Set(indices)].filter(i => i >= 0 && i < prev.draft.elements.length).sort((a, b) => a - b);
      return { ...prev, freeSelection: valid };
    });
  }, [update]);

  const selectAllElements = useCallback((toggle = false) => {
    update(prev => {
      const n = prev.draft.elements.length;
      if (toggle && n > 0 && prev.freeSelection.length === n) return { ...prev, freeSelection: [] };
      return { ...prev, freeSelection: Array.from({ length: n }, (_, i) => i) };
    });
  }, [update]);

  const addFreeElement = useCallback((key: FieldKey, at: { x: number; y: number } | null = null, copy: DraftElement | null = null) => {
    const current = get();
    if (current.draft.elements.length >= MAX_BLOCKS) { setMessage('블록은 20개까지 추가할 수 있습니다.'); return; }
    const placed = placeFreeElement(current.draft, key, at, copy);
    if (!placed) { setMessage('빈 공간이 없습니다. 라벨을 키우거나 기존 블록 크기를 줄여 주세요.'); return; }
    edit(draft => { draft.elements.push(placed); return { freeSelection: [draft.elements.length - 1] }; });
    setMessage('');
    focusLater(blockSelector(current.draft.elements.length));
  }, [get, edit, setMessage, focusLater]);

  const removeFreeElements = useCallback((indices: number[]) => {
    const list = get().draft.elements;
    const targets = [...new Set(indices)].filter(i => list[i]).sort((a, b) => a - b);
    if (!targets.length) return;
    if (list.length - targets.length < 1) { setMessage('항목은 하나 이상 필요합니다.'); return; }
    const targetSet = new Set(targets);
    const remaining = list.length - targets.length;
    const next = Math.min(targets[0], remaining - 1);
    edit(draft => {
      draft.elements = draft.elements.filter((_, i) => !targetSet.has(i));
      return { freeSelection: [next] };
    });
    setMessage('');
    focusLater(blockSelector(next));
  }, [get, edit, setMessage, focusLater]);

  const removeFreeElement = useCallback((i: number) => removeFreeElements([i]), [removeFreeElements]);

  const assignField = useCallback((key: CellKey, targets?: number[]) => {
    const current = get();
    if (current.mode !== 'grid') { if (key !== 'empty') addFreeElement(key); return; }
    const list = targets ?? current.gridSelection;
    if (!list.some(i => current.draft.grid.cells[i])) { setMessage('항목을 넣을 셀을 먼저 선택하세요.'); return; }
    edit(draft => {
      for (const i of list) if (draft.grid.cells[i]) applyFieldKey(draft.grid.cells[i], key);
      return { gridSelection: [...list] };
    });
    setMessage('');
    focusLater(cellSelector(list[0]));
  }, [get, edit, addFreeElement, setMessage, focusLater]);

  const copyItem = useCallback(() => {
    const current = get();
    if (current.mode === 'grid') {
      if (current.gridSelection.length !== 1) return;
      const { key, label, text, align, font_size } = current.draft.grid.cells[current.gridSelection[0]];
      setClipboard({ mode: 'grid', item: { key, label, text, align, font_size } });
    } else {
      if (current.freeSelection.length !== 1) return;
      const block = current.draft.elements[current.freeSelection[0]];
      if (!block) return;
      setClipboard({ mode: 'free', item: { ...block } });
    }
  }, [get, setClipboard]);

  const pasteItem = useCallback(() => {
    const current = get(), clip = store.get<Clipboard | null>('studio:clipboard');
    if (!clip || clip.mode !== current.mode) return;
    if (clip.mode === 'free') { addFreeElement(clip.item.key, null, clip.item); return; }
    edit(draft => { for (const i of current.gridSelection) Object.assign(draft.grid.cells[i], clip.item); });
    setMessage('');
    focusLater(cellSelector(current.gridSelection[0]));
  }, [get, store, edit, addFreeElement, setMessage, focusLater]);

  function copyFormat() {
    const { mode, draft, gridSelection } = get();
    const source = draft.grid.cells[gridSelection[0]];
    if (mode !== 'grid' || gridSelection.length !== 1 || !source || source.key === 'empty') return;
    setFormat({ align: source.align, font_size: source.font_size ?? null });
    ws.showSnackbar('서식을 복사했습니다.', { tone: 'success' });
  }

  function pasteFormat() {
    const { mode, gridSelection } = get();
    if (!format || mode !== 'grid') return;
    edit(draft => {
      for (const index of gridSelection) {
        const target = draft.grid.cells[index];
        if (target && target.key !== 'empty') Object.assign(target, format);
      }
    });
    ws.showSnackbar('서식을 적용했습니다.', { tone: 'success' });
  }

  const moveBlock = useCallback((from: number, to: number) => {
    if (from === to) return;
    const current = get();
    const arranged = reorderBlocks(numericBoxes(current.draft.elements), from, to, Number(current.draft.width), Number(current.draft.height));
    if (!arranged) {
      setMessage('현재 크기에서 블록이 겹치지 않도록 순서를 바꿀 수 없습니다. 블록 크기나 라벨 크기를 조정해 주세요.');
      return;
    }
    edit(draft => {
      const previousBlocks = structuredClone(draft.elements);
      draft.elements = arranged;
      return { previousBlocks, freeSelection: [to] };
    });
    setMessage('항목 순서를 변경했습니다. 저장하면 템플릿에 반영됩니다.');
    focusLater(`[data-move-block="${to}"]:not(:disabled)`);
  }, [get, edit, setMessage]);

  const stack = useCallback(() => {
    const draft = structuredClone(get().draft), before = structuredClone(draft.elements);
    if (!stackElements(draft)) { setMessage('라벨 높이가 블록 개수보다 작습니다. 라벨을 키우거나 블록을 줄여 주세요.'); return; }
    update(prev => ({ ...prev, draft, previousBlocks: before, dirty: true }));
    setMessage('블록을 세로로 정렬했습니다. 저장하면 템플릿에 반영됩니다.');
  }, [get, update, setMessage]);

  const fitElements = useCallback(() => {
    const current = get().draft;
    if (freeConflicts(current).size === 0) { setMessage('모든 블록이 이미 라벨 안에 있습니다.'); return; }
    const draft = structuredClone(current), before = structuredClone(draft.elements);
    if (!fitElementsToLabel(draft)) { setMessage('라벨이 너무 작아 블록을 모두 담을 수 없습니다. 라벨 크기를 키워 주세요.'); return; }
    update(prev => ({ ...prev, draft, previousBlocks: before, dirty: true }));
    setMessage('블록을 라벨 안에 맞췄습니다. 저장하면 템플릿에 반영됩니다.');
  }, [get, update, setMessage]);

  const undoArrange = useCallback(() => {
    const previous = get().previousBlocks;
    if (!previous) return;
    edit(draft => { draft.elements = previous; return { previousBlocks: null }; });
    setMessage('정렬 전 위치로 되돌렸습니다.');
  }, [get, edit, setMessage]);

  /** Add or remove a row or column, merge or split cells. `trigger` keeps focus when it stays usable. */
  const gridOp = useCallback(async (op: GridOp, trigger?: HTMLElement | null) => {
    const current = get();
    let grid = current.draft.grid;
    const previous = grid.cells[current.gridSelection[0]];
    try {
      if (op.kind === 'add') grid = addGridAxis(grid, op.axis);
      else if (op.kind === 'remove') grid = removeGridAxis(grid, op.axis);
      else if (op.kind === 'merge') grid = mergeGridCells(grid, current.gridSelection);
      else grid = splitGridCell(grid, current.gridSelection[0]);
    } catch (err) {
      await dialog.notice(errorMessage(err));
      return;
    }
    const selected = previous ? grid.cells.findIndex(c => c.row <= previous.row && c.col <= previous.col && c.row + c.row_span > previous.row && c.col + c.col_span > previous.col) : -1;
    const index = selected < 0 ? 0 : selected;
    edit(draft => {
      draft.grid = grid;
      draft.width = round1(grid.cols.reduce((a, b) => a + b, 0));
      draft.height = round1(grid.rows.reduce((a, b) => a + b, 0));
      return { gridSelection: [index] };
    });
    setMessage('');
    focusLater(() => (trigger?.isConnected && !(trigger as HTMLButtonElement).disabled ? trigger : rootRef.current?.querySelector<HTMLElement>(cellSelector(index))));
  }, [get, edit, dialog, setMessage, focusLater]);

  const undo = useCallback(() => {
    const current = withCheckpoint(get()), next = undoState(current);
    setState(next ?? current);
    if (next) setMessage('');
  }, [get, setState, setMessage]);

  const redo = useCallback(() => {
    const next = redoState(get());
    if (!next) return;
    setState(next);
    setMessage('');
  }, [get, setState, setMessage]);

  return {
    s, get, update, edit, checkpoint, setState,
    ws, dialog, busy: ws.busy, message: ws.message, setMessage,
    rootRef, artboardRef, focusLater,
    fieldNames, setFieldNames, clipboard, setClipboard, tipVisible, dismissTip, draggedField, dropTarget, setDropTarget,
    preview, sample,
    selectCell, selectElement, selectElements, selectAllElements, addFreeElement, removeFreeElement, removeFreeElements, assignField, copyItem, pasteItem, format, copyFormat, pasteFormat, moveBlock, stack, fitElements, undoArrange, gridOp, undo, redo,
  };
}

export type StudioApi = ReturnType<typeof useStudioValue>;
const StudioContext = createContext<StudioApi | null>(null);

export function StudioProvider({ children }: { children: ReactNode }) {
  const value = useStudioValue();
  return <StudioContext value={value}>{children}</StudioContext>;
}

export function useStudio() {
  const value = useContext(StudioContext);
  if (!value) throw Error('useStudio must be used inside StudioProvider');
  return value;
}
