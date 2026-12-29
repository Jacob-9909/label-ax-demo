import {
  IconAlertCircle,
  IconAlertTriangle,
  IconDeviceDesktop,
  IconLock,
  IconLogout,
  IconMoon,
  IconPalette,
  IconSun,
  IconUserCircle,
} from '@tabler/icons-react';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useSession } from '@/app/session';
import { useTheme, type ThemePreference } from '@/app/theme';
import { DangerZoneModal } from '@/components/DangerZoneModal';
import { Toast } from '@/components/Toast';
import { SelectableCardGroup } from '@/components/SelectableCard';
import { useWorkspace } from '@/features/workspace/WorkspaceProvider';
import { DEFAULT_SETTINGS } from '@/features/workspace/products';
import { getJson, sendJson } from '@/lib/api';
import type { SessionUser, WorkspaceData } from '@/lib/types';
import { ActionButton } from './ActionButton';
import { ActivitySection } from './ActivitySection';
import { accountError, roleName, type Account, type ActivityEvent, type TrashItem } from './accounts';
import { TrashSection } from './TrashSection';
import { UsersSection } from './UsersSection';

/** 내 계정: sign out, theme, deleted templates, recent activity, admin accounts and danger zone. */
export function ProfilePage({ user }: { user: SessionUser }) {
  const { refresh } = useSession();
  const { preference, setPreference } = useTheme();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const [changingPassword, setChangingPassword] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [trash, setTrash] = useState<TrashItem[] | null>(null);
  const [activity, setActivity] = useState<ActivityEvent[] | null>(null);
  const [filter, setFilter] = useState('');
  const [dangerOpen, setDangerOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [dangerError, setDangerError] = useState('');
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

  useEffect(() => {
    if (hash === '#account-management') document.querySelector(hash)?.scrollIntoView();
  }, [hash]);

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (changingPassword) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    setChangingPassword(true);
    try {
      await run(async () => {
        if (fields.get('new_password') !== fields.get('confirm_password')) {
          throw new Error('새 비밀번호와 확인 값이 일치하지 않습니다.');
        }
        await sendJson('/api/account/password', 'POST', {
          current_password: fields.get('current_password'),
          new_password: fields.get('new_password'),
        });
        form.reset();
        setNotice('비밀번호를 변경했습니다.');
      });
    } finally {
      setChangingPassword(false);
    }
  }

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

  const { replace } = useWorkspace();
  const resetWorkspace = async () => {
    setResetting(true);
    setDangerError('');
    try {
      const current = await getJson<WorkspaceData>('/api/workspace');
      const response = await sendJson('/api/workspace', 'PUT', {
        revision: current.revision,
        rows: [],
        settings: DEFAULT_SETTINGS,
        clear_source: true,
      });
      replace({ rows: [], sources: [], revision: (await response.json()).revision });
      setDangerOpen(false);
      setNotice('작업 공간을 초기화했습니다.');
      await loadActivity();
    } catch (err) {
      setDangerError(accountError(err));
    } finally {
      setResetting(false);
    }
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
          <IconUserCircle size={24} stroke={1.75} aria-hidden="true" />
          <span>{user.username}<span className="account-role-name"> / {roleName(user)}</span></span>
        </h1>
        <ActionButton className="btn btn-outlined" action={logout}><IconLogout size={16} stroke={1.75} aria-hidden="true" />로그아웃</ActionButton>
      </div>
      <Toast message={notice} tone="success" onClose={() => setNotice('')} />
      <section className="panel" aria-labelledby="password-section-title">
        <div className="panel-head"><h2 id="password-section-title" className="section-title"><IconLock size={20} stroke={1.75} aria-hidden="true" />비밀번호 변경</h2></div>
        <form className="panel-body account-create account-password" onSubmit={changePassword}>
          <label className="field">현재 비밀번호
            <input type="password" name="current_password" autoComplete="current-password" required minLength={10} maxLength={128} />
          </label>
          <label className="field">새 비밀번호
            <input type="password" name="new_password" autoComplete="new-password" required minLength={10} maxLength={128} />
          </label>
          <label className="field">새 비밀번호 확인
            <input type="password" name="confirm_password" autoComplete="new-password" required minLength={10} maxLength={128} />
          </label>
          <button type="submit" className="btn btn-primary" disabled={changingPassword}>비밀번호 변경</button>
        </form>
      </section>
      <section className="panel" aria-labelledby="theme-section-title">
        <div className="panel-head">
          <h2 id="theme-section-title" className="section-title"><IconPalette size={20} stroke={1.75} aria-hidden="true" />화면 테마</h2>
        </div>
        <div className="panel-body">
          <SelectableCardGroup<ThemePreference>
            ariaLabel="화면 테마 선택"
            value={preference}
            onChange={setPreference}
            options={[
              {
                value: 'light',
                title: '라이트 모드',
                description: '밝은 표면과 또렷한 대비의 기본 화면',
                icon: <IconSun size={16} stroke={1.75} aria-hidden="true" />,
              },
              {
                value: 'dark',
                title: '다크 모드',
                description: '어두운 환경에 맞춘 깊은 차콜 계층 테마',
                icon: <IconMoon size={16} stroke={1.75} aria-hidden="true" />,
              },
              {
                value: 'system',
                title: '시스템 설정 따름',
                description: '운영체제 테마 변경에 맞춰 자동 전환',
                icon: <IconDeviceDesktop size={16} stroke={1.75} aria-hidden="true" />,
              },
            ]}
          />
        </div>
      </section>
      {user.is_admin && (
        <UsersSection accounts={accounts} currentUserId={user.id} run={run} setNotice={setNotice}
          onChanged={async () => { await loadUsers(); await loadActivity(); }} />
      )}
      <TrashSection items={trash} restore={restore} />
      <ActivitySection events={activity} accounts={accounts} filter={filter} onFilter={changeFilter} showFilter={user.is_admin} />
      <section className="panel danger-zone-panel" aria-labelledby="danger-zone-title">
        <div className="panel-head">
          <h2 id="danger-zone-title" className="section-title">
            <IconAlertTriangle size={20} stroke={1.75} aria-hidden="true" />위험 구역 (Danger Zone)
          </h2>
        </div>
        <div className="panel-body">
          <div className="danger-zone-row">
            <div className="danger-zone-copy">
              <strong>작업 공간 초기화</strong>
              <p>현재 작업 공간의 상품 목록, 연결된 원본 파일, 배치 설정을 기본값으로 되돌립니다. 이 작업은 되돌리기 어렵습니다.</p>
            </div>
            <button
              type="button"
              className="btn btn-danger-outline"
              onClick={() => { setDangerError(''); setDangerOpen(true); }}
            >
              작업 공간 초기화
            </button>
          </div>
        </div>
      </section>
      <DangerZoneModal
        open={dangerOpen}
        title="작업 공간을 영구 초기화할까요?"
        description="진행 중인 상품 데이터와 원본 파일 연결이 모두 제거되고 기본 설정으로 돌아갑니다."
        impact={[
          '작업 공간의 모든 상품 행이 삭제됩니다.',
          '연결된 원본 PDF 및 표 파일이 해제됩니다.',
          '라벨 크기와 글자 크기 설정이 기본값으로 초기화됩니다.',
        ]}
        confirmText={user.username}
        confirmLabel="영구 초기화"
        busy={resetting}
        error={dangerError}
        onClose={() => setDangerOpen(false)}
        onConfirm={resetWorkspace}
      />
    </div>
  );
}
