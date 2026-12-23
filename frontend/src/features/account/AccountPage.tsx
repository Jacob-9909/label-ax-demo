import { Navigate, useLocation, useSearchParams } from 'react-router';
import { useSession } from '@/app/session';
import { safeNext } from './accounts';
import { LoginPanel } from './LoginPanel';
import { ProfilePage } from './ProfilePage';
import './account.css';

/**
 * /login and /account. Signed-out visitors see the sign-in (or first-admin) form on /login and are
 * sent there from /account; signed-in visitors on /login continue to `next` (or the workspace).
 */
export function AccountPage() {
  const { info, error } = useSession();
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const onLogin = pathname === '/login';

  let content;
  if (error) content = <div className="notice notice-error" role="alert">{error}</div>;
  else if (!info) content = <div className="loading-block" role="status"><span className="spinner" aria-hidden="true" />불러오는 중입니다.</div>;
  else if (!info.user) content = onLogin ? <LoginPanel setup={info.setup} /> : <Navigate to="/login" replace />;
  else if (onLogin) content = <Navigate to={safeNext(params.get('next')) ?? '/'} replace />;
  else content = <ProfilePage user={info.user} />;

  return <div className="account-root">{content}</div>;
}
