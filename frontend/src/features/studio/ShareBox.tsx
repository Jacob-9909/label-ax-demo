import { IconRefresh, IconShare } from '@tabler/icons-react';
import { CountBadge } from '@/components/Badge';
import { useWorkspace } from '@/features/workspace/WorkspaceProvider';
import type { SharesApi } from './useShares';

const expires = (value: string) => new Date(value).toLocaleString('ko-KR');

export function ShareBox({ shares }: { shares: SharesApi }) {
  const { user } = useWorkspace();
  const { list, open, setOpen, feedback, pending, boxRef } = shares;
  const count = list.items?.length ?? 0;

  return (
    <details ref={boxRef} className="share-box disclosure" id="workspace-shares" open={open} onToggle={e => setOpen(e.currentTarget.open)}>
      <summary>
        <CountBadge count={count} label={`공유 중인 템플릿 ${count}건`}>
          <IconShare size={16} stroke={1.75} aria-hidden="true" />
        </CountBadge>
        템플릿 공유함
        {count > 0 && <span className="badge badge-accent tabular">{count}</span>}
        <span id="share-feedback" className="share-feedback" role="status">{feedback}</span>
      </summary>
      <div className="share-heading">
        <p>공유한 템플릿은 24시간 동안 다른 사용자에게 표시됩니다.</p>
        <button type="button" className="btn btn-sm" id="share-refresh" disabled={pending === 'refresh'} onClick={shares.manualRefresh}>
          <IconRefresh size={16} stroke={1.75} aria-hidden="true" />새로고침
        </button>
      </div>
      <div id="share-list" className="share-list" aria-live="polite">
        {list.error ? <span className="share-error">{list.error}</span>
          : list.items === null ? <span className="share-empty">공유함을 불러오는 중입니다.</span>
          : !list.items.length ? <span className="share-empty">공유 중인 템플릿이 없습니다.</span>
          : list.items.map(s => (
            <div className="share-entry" key={s.id}>
              <span>
                <strong className="truncate-1" title={s.name}>{s.name}</strong>
                <small>{s.vendor} / {s.username} / {expires(s.expires_at)}까지</small>
              </span>
              {s.user_id === user.id
                ? <button type="button" className="btn btn-sm" data-close-share={s.id} disabled={pending === `close-${s.id}`} onClick={() => shares.closeShare(s)}>공유 종료</button>
                : <button type="button" className="btn btn-sm" data-import-share={s.id} disabled={pending === `import-${s.id}`} onClick={() => shares.importShare(s)}>가져오기</button>}
            </div>
          ))}
      </div>
    </details>
  );
}
