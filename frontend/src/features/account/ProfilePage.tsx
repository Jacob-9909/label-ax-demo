import { IconAlertCircle, IconCircleCheck, IconLogout, IconUserCircle } from '@tabler/icons-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useSession } from '@/app/session';
import { getJson, sendJson } from '@/lib/api';
import type { SessionUser } from '@/lib/types';
import { ActionButton } from './ActionButton';
import { ActivitySection } from './ActivitySection';
import { accountError, roleName, type Account, type ActivityEvent, type TrashItem } from './accounts';
import { TrashSection } from './TrashSection';
import { UsersSection } from './UsersSection';

/** 내 계정: sign out, deleted templates, recent activity and, for admins, account management. */
export function ProfilePage({ user }: { user: SessionUser }) {
  const { refresh } = useSession();
  const navigate = useNavigate();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [trash, setTrash] = useState<TrashItem[] | null>(null);
  const [activity, setActivity] = useState<ActivityEvent[] | null>(null);
  const [filter, setFilter] = useState('');
  const filterRef = useRef('');
  const activityRequest = useRef(0);

  const loadActivity = useCallback(async () => {
    const request = ++activityRequest.current;
    const userId = filterRef.current;
    const events = await getJson<ActivityEvent[]>('/api/activity' + (userId ? `?user_id=${encodeURIComponent(userId)}` : ''));
    // A slower answer for an earlier filter must not replace the current one.
    if (request === activityRequest.current) setActivity(events);
  }, []);
  const loadUsers = useCallback(async () => setAccounts(await getJson<Account[]>('/api/users')), []);
  const loadTrash = useCallback(async () => setTrash(await getJson<TrashItem[]>('/api/trash')), []);

  useEffect(() => {
    let active = true;
    Promise.all([loadTrash(), user.is_admin && loadUsers(), loadActivity()])
      .catch((err: unknown) => { if (active) setError(accountError(err)); });
    return () => { active = false; };
  }, [user.is_admin, loadActivity, loadTrash, loadUsers]);

  const run = useCallback(async (action: () => Promise<void>) => {
    setError('');
    setNotice('');
    try {
      await action();
    } catch (err) {
      setError(accountError(err));
    }
  }, []);

  const logout = () => run(async () => {
    await sendJson('/api/logout', 'POST');
    await refresh();
    navigate('/login', { replace: true });
  });

  const restore = (item: TrashItem) => run(async () => {
    await sendJson(`/api/templates/${item.id}/restore?revision=${item.revision}`, 'POST');
    setNotice(`${item.name} 템플릿을 복원했습니다.`);
    await Promise.all([loadTrash(), loadActivity()]);
  });

  const changeFilter = (value: string) => {
    filterRef.current = value;
    setFilter(value);
    loadActivity().catch((err: unknown) => setError(accountError(err)));
  };

  return (
    <div className="account-page">
      {error && (
        <div className="notice notice-error account-error" role="alert">
          <IconAlertCircle size={16} stroke={1.75} aria-hidden="true" />{error}
        </div>
      )}
      <div className="page-head account-head">
        <h1 className="page-title account-identity">
          <IconUserCircle size={26} stroke={1.75} aria-hidden="true" />
          <span>{user.username}<span className="account-role-name"> / {roleName(user)}</span></span>
        </h1>
        <ActionButton className="btn" action={logout}><IconLogout size={18} stroke={1.75} aria-hidden="true" />로그아웃</ActionButton>
      </div>
      <div role="status" className="account-status">
        {notice && <div className="notice notice-success"><IconCircleCheck size={16} stroke={1.75} aria-hidden="true" />{notice}</div>}
      </div>
      {user.is_admin && (
        <UsersSection accounts={accounts} currentUserId={user.id} run={run} setNotice={setNotice}
          onChanged={async () => { await loadUsers(); await loadActivity(); }} />
      )}
      <TrashSection items={trash} restore={restore} />
      <ActivitySection events={activity} accounts={accounts} filter={filter} onFilter={changeFilter} showFilter={user.is_admin} />
    </div>
  );
}
