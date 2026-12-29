import { IconAlertCircle, IconLock, IconShieldLock } from '@tabler/icons-react';
import { useId, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useSession } from '@/app/session';
import { Toast } from '@/components/Toast';
import { sendJson } from '@/lib/api';
import { accountError, safeNext, USERNAME_PATTERN, USERNAME_TITLE } from './accounts';

/** Sign-in form, or first-admin registration while the workspace has no accounts yet. */
export function LoginPanel({ setup }: { setup: boolean }) {
  const { refresh } = useSession();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [register, setRegister] = useState(false);
  const [notice, setNotice] = useState('');
  const id = useId();
  const Icon = setup ? IconShieldLock : IconLock;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const node = event.currentTarget;
    const form = new FormData(node);
    setPending(true);
    setError('');
    try {
      await sendJson(setup ? '/api/setup' : register ? '/api/register' : '/api/login', 'POST', {
        username: String(form.get('username') ?? ''),
        password: String(form.get('password') ?? ''),
      });
      if (register) {
        node.reset();
        setRegister(false);
        setNotice('가입을 신청했습니다. 관리자 승인 후 로그인할 수 있습니다.');
        return;
      }
      await refresh();
      navigate(safeNext(params.get('next')) ?? '/products', { replace: true });
    } catch (err) {
      setError(accountError(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="login-card panel" aria-labelledby={`${id}-title`}>
      <div className="login-heading">
        <span className="login-mark" aria-hidden="true"><Icon size={20} stroke={1.75} /></span>
        <h2 id={`${id}-title`} className="page-title">{setup ? '첫 관리자 등록' : register ? '회원가입' : '로그인'}</h2>
      </div>
      {setup && <p className="login-lede">처음 사용하는 작업실입니다. 사용자와 템플릿을 관리할 계정을 등록하세요.</p>}
      {register && <p className="login-lede">관리자가 가입을 승인하면 로그인할 수 있습니다.</p>}
      {error && (
        <div className="notice notice-error" role="alert">
          <IconAlertCircle size={16} stroke={1.75} aria-hidden="true" />{error}
        </div>
      )}
      <form className="login-form" onSubmit={submit}>
        <label className="field">
          <span className="field-label">아이디</span>
          <input name="username" autoComplete="username" required minLength={3} maxLength={32}
            pattern={USERNAME_PATTERN} title={USERNAME_TITLE} />
        </label>
        <label className="field">
          <span className="field-label">비밀번호</span>
          <input type="password" name="password" autoComplete={setup || register ? 'new-password' : 'current-password'}
            required minLength={10} maxLength={128} aria-describedby={setup || register ? `${id}-rules` : undefined} />
        </label>
        {(setup || register) && (
          <p className="field-hint" id={`${id}-rules`}>
            아이디는 영문과 숫자, 마침표, 밑줄, 하이픈으로 3~32자, 비밀번호는 10~128자로 입력하세요.
          </p>
        )}
        <button className="btn btn-primary login-submit" disabled={pending}>
          {pending && <span className="spinner" aria-hidden="true" />}
          {setup ? '관리자 계정 만들기' : register ? '가입 신청' : '로그인'}
        </button>
      </form>
      {!setup && <button className="btn" type="button" disabled={pending}
        onClick={() => { setError(''); setNotice(''); setRegister(!register); }}>
        {register ? '로그인으로 돌아가기' : '회원가입'}
      </button>}
      <Toast message={notice} tone="success" onClose={() => setNotice('')} />
    </section>
  );
}
