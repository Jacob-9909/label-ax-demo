/** The 정보 수정 product form: which product is open, its unsaved values, saving and leaving. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDialog } from '@/app/dialog';
import { useDraftPart, useLeaveGuard, useWorkspace } from '@/features/workspace/WorkspaceProvider';
import { needsReview, sortedRows } from '@/features/workspace/products';
import type { Product } from '@/lib/types';
import { useLabelDrafts, usePreview, useSortBy } from './stepState';
import type { useFocusAfterRender } from './useFocusAfterRender';

export type ProductValues = Record<string, string>;

const EDITOR_FOCUS = ['#edit-form [aria-invalid="true"]', '#f-name'];

export function useProductEditing(focusLater: ReturnType<typeof useFocusAfterRender>, { onOpen }: { onOpen?: () => void } = {}) {
  const ws = useWorkspace();
  const dialog = useDialog();
  const [drafts] = useLabelDrafts();
  const [sortBy] = useSortBy();
  const [, , clearPreview] = usePreview();
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState<ProductValues | null>(null);

  const changed = editing !== null && !!draft
    && Object.entries(draft).some(([key, value]) => value !== String(ws.rows[editing]?.[key] ?? ''));
  const product = useMemo(() => (changed && editing !== null && draft ? { index: editing, draft } : null), [changed, editing, draft]);
  useDraftPart('product', product);
  const { setDraftPart } = ws;
  useEffect(() => () => setDraftPart('product', null), [setDraftPart]);

  const latest = useRef({ editing, changed, drafts });
  latest.current = { editing, changed, drafts };

  /** Close the form, asking first when it has unsaved changes. */
  const leave = useCallback(async () => {
    if (latest.current.changed && !await dialog.confirm('수정한 상품 정보를 저장하지 않고 나갈까요?')) return false;
    latest.current.editing = null;
    setEditing(null);
    setDraft(null);
    return true;
  }, [dialog]);

  useLeaveGuard(async () => latest.current.editing === null || leave());

  const open = useCallback((index: number) => {
    onOpen?.();
    setEditing(index);
    setDraft(null);
    focusLater(EDITOR_FOCUS);
  }, [onOpen, focusLater]);

  /** The 정보 수정 / 상품 정보 수정 buttons: open, or close when it is already open. */
  const toggle = useCallback(async (index: number) => {
    const closing = latest.current.editing === index;
    if (latest.current.editing !== null && !await leave()) return;
    if (closing) { focusLater([`[data-edit="${index}"]`]); return; }
    if (latest.current.drafts[index]) { await dialog.notice('이 상품의 라벨 텍스트를 먼저 저장하세요.'); return; }
    open(index);
  }, [leave, open, focusLater, dialog]);

  const cancel = useCallback(async () => {
    const index = latest.current.editing;
    if (await leave()) focusLater([`[data-edit="${index}"]`]);
  }, [leave, focusLater]);

  const save = useCallback(async (values: ProductValues, nextError: boolean) => {
    const index = latest.current.editing;
    if (index === null || ws.latest().busy) return;
    const { rows } = ws.latest();
    const trimmed = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, String(value).trim()]));
    const updated: Product = { ...rows[index], ...trimmed };
    const next = rows.map((r, i) => (i === index ? updated : r));
    if (!await ws.persist(next)) return;
    clearPreview();
    latest.current.editing = null;
    setEditing(null);
    setDraft(null);
    if (nextError) {
      const list = sortedRows(next, sortBy), pos = list.findIndex(item => item.i === index);
      const found = [...list.slice(pos + 1), ...list.slice(0, pos)].find(({ r }) => needsReview(r, next));
      if (found && !latest.current.drafts[found.i]) { open(found.i); return; }
      if (found) ws.setMessage('다음 상품의 라벨 텍스트를 먼저 저장하세요.');
    }
    focusLater([`[data-edit="${index}"]`]);
  }, [ws, sortBy, clearPreview, open, focusLater]);

  return { editing, draft, setDraft, changed, leave, open, toggle, cancel, save };
}

export type ProductEditing = ReturnType<typeof useProductEditing>;
