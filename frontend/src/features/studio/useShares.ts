/** 템플릿 공유함: shares of the last 24 hours, refreshed every 30 s while the studio is visible. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, errorMessage, getJson } from '@/lib/api';
import { prefersReducedMotion } from '@/lib/browser';
import type { Share, Template } from '@/lib/types';
import { usePersistentState, useWorkspace } from '@/features/workspace/WorkspaceProvider';

interface ShareList {
  items: Share[] | null;
  error: string;
}

export function useShares() {
  const { setTemplates, setMessage } = useWorkspace();
  const [list, setList] = usePersistentState<ShareList>('studio:shares', { items: null, error: '' });
  const [open, setOpen] = usePersistentState('studio:sharesOpen', false);
  const [feedback, setFeedback] = usePersistentState('studio:shareFeedback', '');
  const [pending, setPending] = useState<string | null>(null);
  const boxRef = useRef<HTMLDetailsElement>(null);

  const refresh = useCallback(async () => {
    try {
      setList({ items: await getJson<Share[]>('/api/shares'), error: '' });
    } catch (err) {
      setList(current => ({ ...current, error: errorMessage(err) }));
    }
  }, [setList]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => { if (!document.hidden) void refresh(); }, 30000);
    return () => clearInterval(timer);
  }, [refresh]);

  /** Run one action of the list (refresh, import, close), keeping its button disabled meanwhile. */
  const run = useCallback(async (id: string, action: () => Promise<void>) => {
    setPending(id);
    try {
      await action();
      await refresh();
    } catch (err) {
      setList(current => ({ ...current, error: errorMessage(err) }));
    } finally {
      setPending(null);
    }
  }, [refresh, setList]);

  const importShare = (share: Share) => run(`import-${share.id}`, async () => {
    const item = await (await api(`/api/shares/${share.id}/import`, { method: 'POST' })).json() as Template;
    setTemplates(templates => [...templates, item]);
    setMessage(`${item.name} 템플릿을 가져왔습니다.`);
  });
  const closeShare = (share: Share) => run(`close-${share.id}`, async () => {
    await api(`/api/shares/${share.id}`, { method: 'DELETE' });
  });
  const manualRefresh = () => run('refresh', async () => {});

  /** 공유: share a saved template, then open the box and point at it. */
  const shareTemplate = useCallback(async (id: number) => {
    try {
      await api(`/api/templates/${id}/share`, { method: 'POST' });
      setOpen(true);
      setFeedback('공유 완료');
      const box = boxRef.current;
      if (box) {
        box.scrollIntoView({ block: 'nearest' });
        if (!prefersReducedMotion()) {
          box.animate([
            { borderColor: 'var(--color-accent)', boxShadow: '0 0 0 3px var(--color-accent-line)' },
            { borderColor: 'var(--color-accent)', boxShadow: '0 0 0 3px var(--color-accent-line)', offset: 0.55 },
            { boxShadow: '0 0 0 0 transparent' },
          ], { duration: 1400, easing: 'ease-out' });
        }
      }
      await refresh();
    } catch (err) {
      setMessage(errorMessage(err));
    }
  }, [setOpen, setFeedback, refresh, setMessage]);

  return { list, open, setOpen, feedback, pending, boxRef, importShare, closeShare, manualRefresh, shareTemplate };
}

export type SharesApi = ReturnType<typeof useShares>;
