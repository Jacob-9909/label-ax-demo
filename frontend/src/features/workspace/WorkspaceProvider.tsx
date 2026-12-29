/**
 * Shared state of the three workspace steps: the saved product rows, templates, the global
 * busy flag and stage message, the draft archive, and navigation guards.
 *
 * Feature code uses:
 *   const ws = useWorkspace();            // data and actions below
 *   const [x, setX] = usePersistentState('printing:picks', {});   // state kept across steps
 *   useDraftPart('quantities', quantityDrafts);                    // include in the draft archive
 *   useLeaveGuard(async next => ok);                                // run before leaving this step
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { useBlocker } from 'react-router';
import { isWorkspacePath } from '@/app/workspaceSteps';
import { useDialog } from '@/app/dialog';
import { useUser } from '@/app/session';
import { api, errorMessage, getJson, sendJson } from '@/lib/api';
import type { Layout, Product, SessionUser, SourceFile, Template, WorkspaceData } from '@/lib/types';
import type { ToastAction } from '@/components/Toast';
import { PersistentStore, usePersistentStoreState } from './persistentState';
import { DEFAULT_SETTINGS } from './products';

/** Parts of the draft archive (POST /api/draft-history). Same JSON shape as before the React rewrite. */
export interface DraftParts {
  /** Unsaved label text per product index (라벨 인쇄 > 상세 편집) */
  drafts: Record<number, Record<string, string>>;
  /** Unsaved quantity edits per product index (상품 준비) */
  quantities: Record<number, Record<string, string>>;
  /** The product form being edited, when it differs from the saved row */
  product: { index: number; draft: Record<string, string> } | null;
  /** The template being edited, when it has unsaved changes */
  template: { id: number | undefined; draft: unknown; mode: string; history: unknown } | null;
}

/** Runs before leaving the current step. Return false to stay. `next` is the target pathname. */
export type LeaveGuard = (next: string) => Promise<boolean>;

export type SnackbarTone = 'info' | 'success' | 'error';

export interface SnackbarOptions {
  tone?: SnackbarTone;
  action?: ToastAction;
  celebrate?: boolean;
}

interface WorkspaceValue {
  user: SessionUser;
  loaded: boolean;
  loadError: string;
  rows: Product[];
  revision: number;
  settings: Layout;
  sources: SourceFile[];
  sourceName: string;
  templates: Template[];
  setTemplates: Dispatch<SetStateAction<Template[]>>;
  /** True while a save, import or PDF job runs. Steps disable their controls. */
  busy: boolean;
  setBusy: (busy: boolean) => void;
  /** Status line shown above the 상품 준비 and 라벨 인쇄 steps. */
  message: string;
  setMessage: (message: string) => void;
  /** Optional snackbar metadata for undo actions and completion animations. */
  snackbarTone: SnackbarTone;
  snackbarAction: ToastAction | null;
  snackbarCelebrate: boolean;
  showSnackbar: (message: string, options?: SnackbarOptions) => void;
  clearSnackbar: () => void;
  /** Number of PDFs generated in the current session, for the 4-step progress stepper. */
  printedCount: number;
  markPrinted: (count: number) => void;
  /** Save rows and settings with the revision check. Sets `message` and returns false on failure. */
  persist: (rows: Product[], settings?: Layout, clearSource?: boolean) => Promise<boolean>;
  /** Adopt a workspace the server already saved (after an import). */
  replace: (data: { rows: Product[]; revision: number; sources?: SourceFile[] }) => void;
  /** Latest values, for async code that must not read a stale render. */
  latest: () => { rows: Product[]; revision: number; settings: Layout; busy: boolean };
  store: PersistentStore;
  setDraftPart: <K extends keyof DraftParts>(key: K, value: DraftParts[K]) => void;
  addLeaveGuard: (guard: LeaveGuard) => () => void;
}

const WorkspaceContext = createContext<WorkspaceValue | null>(null);

const EMPTY_PARTS: DraftParts = { drafts: {}, quantities: {}, product: null, template: null };
const hasDraft = (parts: DraftParts) => !!parts.product || !!parts.template
  || Object.keys(parts.drafts).length > 0 || Object.keys(parts.quantities).length > 0;

export function WorkspaceProvider({ children, inWorkspace }: { children: ReactNode; inWorkspace: boolean }) {
  const [printedCount, setPrintedCount] = useState(0);
  // Leaving the editor discards its drafts and navigation guards, but keeps the PDF count.
  return <WorkspaceSession key={String(inWorkspace)} inWorkspace={inWorkspace} printedCount={printedCount}
    markPrinted={setPrintedCount}>{children}</WorkspaceSession>;
}

function WorkspaceSession({ children, inWorkspace, printedCount, markPrinted }: {
  children: ReactNode;
  inWorkspace: boolean;
  printedCount: number;
  markPrinted: (count: number) => void;
}) {
  const user = useUser();
  const dialog = useDialog();
  const [loaded, setLoaded] = useState(false);
  const [rows, setRows] = useState<Product[]>([]);
  const [loadError, setLoadError] = useState('');
  const [revision, setRevision] = useState(0);
  const [settings, setSettings] = useState<Layout>(DEFAULT_SETTINGS);
  const [sources, setSources] = useState<SourceFile[]>([]);
  const [sourceName, setSourceName] = useState('');
  const [templates, setTemplates] = useState<Template[]>([]);
  const [busy, setBusyState] = useState(false);
  const [message, setMessageState] = useState('');
  const [snackbarTone, setSnackbarTone] = useState<SnackbarTone>('info');
  const [snackbarAction, setSnackbarAction] = useState<ToastAction | null>(null);
  const [snackbarCelebrate, setSnackbarCelebrate] = useState(false);
  const [store] = useState(() => new PersistentStore());

  const setMessage = useCallback((next: string) => {
    setMessageState(next);
    setSnackbarTone('info');
    setSnackbarAction(null);
    setSnackbarCelebrate(false);
  }, []);

  const showSnackbar = useCallback((next: string, options: SnackbarOptions = {}) => {
    setMessageState(next);
    setSnackbarTone(options.tone ?? 'info');
    setSnackbarAction(options.action ?? null);
    setSnackbarCelebrate(Boolean(options.celebrate));
  }, []);

  const clearSnackbar = useCallback(() => {
    setMessageState('');
    setSnackbarTone('info');
    setSnackbarAction(null);
    setSnackbarCelebrate(false);
  }, []);


  const latestRef = useRef({ rows, revision, settings, busy });
  latestRef.current = { rows, revision, settings, busy };
  const latest = useCallback(() => latestRef.current, []);
  const setBusy = useCallback((value: boolean) => { latestRef.current.busy = value; setBusyState(value); }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([getJson<WorkspaceData>('/api/workspace'), inWorkspace ? getJson<Template[]>('/api/templates') : []])
      .then(([data, list]) => {
        if (cancelled) return;
        setRows(data.rows);
        setRevision(data.revision);
        setSourceName(data.source_name || '');
        setSources(data.sources || []);
        setSettings(data.settings || DEFAULT_SETTINGS);
        setTemplates(list);
      })
      .catch(err => {
        if (cancelled) return;
        setLoadError(errorMessage(err));
        setMessage(errorMessage(err));
      })
      .finally(() => { if (!cancelled) setLoaded(true); });
    return () => { cancelled = true; };
  }, [inWorkspace]);

  const persist = useCallback(async (next: Product[], nextSettings?: Layout, clearSource = false) => {
    const current = latestRef.current;
    const layout = nextSettings ?? current.settings;
    setBusy(true);
    try {
      const response = await sendJson('/api/workspace', 'PUT', { revision: current.revision, rows: next, settings: layout, clear_source: clearSource });
      const result = await response.json() as { revision: number };
      latestRef.current = { ...latestRef.current, rows: next, settings: layout, revision: result.revision };
      setRows(next);
      setSettings(layout);
      setRevision(result.revision);
      if (clearSource) { setSourceName(''); setSources([]); markPrinted(0); }
      setMessage('');
      return true;
    } catch (err) {
      setMessage(errorMessage(err));
      return false;
    } finally {
      setBusy(false);
    }
  }, [setBusy, setMessage, markPrinted]);

  const replace = useCallback((data: { rows: Product[]; revision: number; sources?: SourceFile[] }) => {
    latestRef.current = { ...latestRef.current, rows: data.rows, revision: data.revision };
    setRows(data.rows);
    setRevision(data.revision);
    setLoadError('');
    markPrinted(0);
    if (data.sources) {
      setSources(data.sources);
      setSourceName(data.sources[0]?.name || '');
    }
  }, [markPrinted]);

  // ---- Draft archive: keep unsaved edits in label_history so nothing typed is lost. ----
  const parts = useRef<DraftParts>({ ...EMPTY_PARTS });
  const [partsVersion, setPartsVersion] = useState(0);
  const setDraftPart = useCallback(<K extends keyof DraftParts>(key: K, value: DraftParts[K]) => {
    if (Object.is(parts.current[key], value)) return;
    parts.current = { ...parts.current, [key]: value };
    setPartsVersion(v => v + 1);
  }, []);
  const snapshot = useCallback(() => {
    const p = parts.current;
    if (!hasDraft(p)) return '';
    return JSON.stringify({ revision: latestRef.current.revision, drafts: p.drafts, quantities: p.quantities, product: p.product, template: p.template });
  }, []);
  const archive = useRef({ timer: 0, last: '', active: '' });

  const archiveDraft = useCallback(async function run() {
    const state = archive.current;
    if (latestRef.current.busy || state.active) return;
    const body = snapshot();
    if (!body || body === state.last) return;
    state.active = body;
    try {
      await api('/api/draft-history', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
      state.last = body;
    } catch (err) {
      console.error('작업 초안 저장 실패', err);
    } finally {
      state.active = '';
      if (snapshot() !== body) {
        clearTimeout(state.timer);
        state.timer = window.setTimeout(run, 650);
      }
    }
  }, [snapshot]);

  useEffect(() => {
    const state = archive.current;
    clearTimeout(state.timer);
    if (!busy) state.timer = window.setTimeout(archiveDraft, 650);
    return () => clearTimeout(state.timer);
  }, [partsVersion, busy, revision, archiveDraft]);

  useEffect(() => {
    const onPageHide = () => {
      const body = snapshot(), state = archive.current;
      if (body && body !== state.last && body !== state.active && new TextEncoder().encode(body).length < 16000) {
        api('/api/draft-history', { method: 'POST', body, keepalive: true }).catch(console.error);
      }
    };
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (hasDraft(parts.current)) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [snapshot]);

  // ---- Navigation guards between steps and away from the workspace. ----
  const guards = useRef(new Set<LeaveGuard>());
  const addLeaveGuard = useCallback((guard: LeaveGuard) => {
    guards.current.add(guard);
    return () => { guards.current.delete(guard); };
  }, []);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => inWorkspace && currentLocation.pathname !== nextLocation.pathname);
  const blockerRef = useRef(blocker);
  blockerRef.current = blocker;
  const checking = useRef(false);
  useEffect(() => {
    if (blocker.state !== 'blocked' || checking.current) return;
    checking.current = true;
    const next = blocker.location.pathname;
    const finish = (go: boolean) => {
      checking.current = false;
      const current = blockerRef.current;
      if (current.state !== 'blocked') return;
      if (go) current.proceed(); else current.reset();
    };
    (async () => {
      try {
        if (latestRef.current.busy || dialog.isOpen()) return finish(false);
        for (const guard of [...guards.current]) {
          if (!await guard(next)) return finish(false);
        }
        if (!isWorkspacePath(next) && hasDraft(parts.current)
          && !await dialog.confirm('저장하지 않은 변경 사항이 있습니다. 작업실을 떠나면 사라집니다. 이동할까요?')) return finish(false);
        finish(true);
      } catch (err) {
        console.error(err);
        finish(false);
      }
    })();
  }, [blocker, dialog]);

  const value = useMemo<WorkspaceValue>(() => ({
    user, loaded, loadError, rows, revision, settings, sources, sourceName, templates, setTemplates, busy, setBusy,
    message, setMessage, snackbarTone, snackbarAction, snackbarCelebrate, showSnackbar, clearSnackbar,
    printedCount, markPrinted, persist, replace, latest, store, setDraftPart, addLeaveGuard,
  }), [user, loaded, loadError, rows, revision, settings, sources, sourceName, templates, busy, setBusy,
    message, setMessage, snackbarTone, snackbarAction, snackbarCelebrate, showSnackbar, clearSnackbar,
    printedCount, markPrinted, persist, replace, latest, store, setDraftPart, addLeaveGuard]);

  return <WorkspaceContext value={value}>{children}</WorkspaceContext>;
}

export function useWorkspace() {
  const value = useContext(WorkspaceContext);
  if (!value) throw Error('useWorkspace must be used inside WorkspaceProvider');
  return value;
}

/** useState whose value survives switching workspace steps. Keys are namespaced by feature, e.g. 'printing:picks'. */
export function usePersistentState<T>(key: string, initial: T | (() => T)) {
  return usePersistentStoreState(useWorkspace().store, key, initial);
}

/** Publish one part of the draft archive whenever it changes. */
export function useDraftPart<K extends keyof DraftParts>(key: K, value: DraftParts[K]) {
  const { setDraftPart } = useWorkspace();
  useEffect(() => { setDraftPart(key, value); }, [key, value, setDraftPart]);
}

/** Register a check that runs before navigating away from the component's step. */
export function useLeaveGuard(guard: LeaveGuard) {
  const { addLeaveGuard } = useWorkspace();
  const ref = useRef(guard);
  ref.current = guard;
  useEffect(() => addLeaveGuard(next => ref.current(next)), [addLeaveGuard]);
}
