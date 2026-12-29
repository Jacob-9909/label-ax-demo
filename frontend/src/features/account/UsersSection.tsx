import { IconUserCog } from '@tabler/icons-react';
import { useId, useState, type FormEvent } from 'react';
import { useDialog } from '@/app/dialog';
import { sendJson } from '@/lib/api';
import { ActionButton } from './ActionButton';
import { roleName, USERNAME_PATTERN, USERNAME_TITLE, type Account } from './accounts';

interface Props {
  accounts: Account[] | null;
  currentUserId: number;
  /** Clears the page messages, runs the action and reports its error. */
  run: (action: () => Promise<void>) => Promise<void>;
  setNotice: (text: string) => void;
  /** Reload the account list and the activity after a change. */
  onChanged: () => Promise<void>;
}

/** 계정 관리 (admins): create accounts and disable or enable them. */
export function UsersSection({ accounts, currentUserId, run, setNotice, onChanged }: Props) {
  const dialog = useDialog();
  const [creating, setCreating] = useState(false);
  const id = useId();

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creating) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    setCreating(true);
    await run(async () => {
      const added = await (await sendJson('/api/users', 'POST', {
        username: String(data.get('username') ?? ''),
        password: String(data.get('password') ?? ''),
        is_admin: data.get('role') === 'admin',
      })).json() as Account;
      form.reset();
      setNotice(`${added.username} 계정을 만들었습니다.`);
      await onChanged();
    });
    setCreating(false);
  }

  const toggle = (account: Account) => run(async () => {
    if (account.active && !await dialog.confirm(
      `${account.username} 계정을 비활성화하면 로그인 중인 세션도 종료됩니다. 계속할까요?`,
      {
        title: '계정 비활성화',
        confirmLabel: '비활성화',
        danger: true,
        impact: [
          '해당 계정의 현재 로그인 세션이 즉시 만료됩니다.',
          '다시 활성화하기 전까지 작업실에 접근할 수 없습니다.',
        ],
      },
    )) return;
    await sendJson(`/api/users/${account.id}`, 'PATCH', { active: !account.active });
    if (account.pending_approval) setNotice(`${account.username} 계정의 가입을 승인했습니다.`);
    await onChanged();
  });

  return (
    <section id="account-management" className="panel" aria-labelledby={`${id}-title`}>
      <div className="panel-head">
        <h2 id={`${id}-title`} className="section-title"><IconUserCog size={20} stroke={1.75} aria-hidden="true" />계정 관리</h2>
      </div>
      <div className="panel-body">
        <form className="account-create" onSubmit={create} aria-label="새 계정">
          <label className="field">
            <span className="field-label">아이디</span>
            <input name="username" autoComplete="off" required minLength={3} maxLength={32} pattern={USERNAME_PATTERN} title={USERNAME_TITLE} />
          </label>
          <label className="field">
            <span className="field-label">비밀번호</span>
            <input name="password" type="password" autoComplete="new-password" required minLength={10} maxLength={128} placeholder="10자 이상" />
          </label>
          <label className="field">
            <span className="field-label">권한</span>
            <select name="role" defaultValue="member">
              <option value="member">일반 사용자</option>
              <option value="admin">관리자</option>
            </select>
          </label>
          <button className="btn btn-primary" disabled={creating}>
            {creating && <span className="spinner" aria-hidden="true" />}계정 만들기
          </button>
        </form>
        {accounts === null
          ? <div className="loading-block" role="status"><span className="spinner" aria-hidden="true" />계정을 불러오는 중입니다.</div>
          : (
            <ul className="account-list" aria-label="계정 목록">
              {accounts.map(account => (
                <li key={account.id}>
                  <b>{account.username}</b>
                  <span className="account-role">
                    {roleName(account)}
                    {!account.active && <span className="badge badge-warning">{account.pending_approval ? '승인 대기' : '비활성'}</span>}
                  </span>
                  {account.id === currentUserId
                    ? <span className="text-subtle account-self">내 계정</span>
                    : (
                      <ActionButton action={() => toggle(account)} aria-label={`${account.username} 계정 ${account.active ? '비활성화' : account.pending_approval ? '승인' : '활성화'}`}
                        className={account.active ? 'btn btn-sm account-disable' : 'btn btn-sm'}>
                        {account.active ? '비활성화' : account.pending_approval ? '승인' : '활성화'}
                      </ActionButton>
                    )}
                </li>
              ))}
            </ul>
          )}
      </div>
    </section>
  );
}
