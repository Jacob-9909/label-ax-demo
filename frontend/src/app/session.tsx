import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { getJson, loginPath, setApiUser } from '@/lib/api';
import type { SessionInfo, SessionUser } from '@/lib/types';

interface SessionState {
  /** null until /api/session answers */
  info: SessionInfo | null;
  error: string;
  refresh: () => Promise<SessionInfo | null>;
}

const SessionContext = createContext<SessionState | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [info, setInfo] = useState<SessionInfo | null>(null);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    try {
      // The session endpoint must not carry X-Label-User; it is how a tab learns who is signed in.
      setApiUser(null);
      const next = await getJson<SessionInfo>('/api/session');
      setApiUser(next.user?.id ?? null);
      setInfo(next);
      setError('');
      return next;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return null;
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  return <SessionContext value={{ info, error, refresh }}>{children}</SessionContext>;
}

export function useSession() {
  const value = useContext(SessionContext);
  if (!value) throw Error('useSession must be used inside SessionProvider');
  return value;
}

/** The signed-in user. Only call below <RequireUser>. */
export function useUser(): SessionUser {
  const user = useSession().info?.user;
  if (!user) throw Error('useUser must be used below RequireUser');
  return user;
}

export function RequireUser({ admin = false, children }: { admin?: boolean; children: ReactNode }) {
  const { info, error } = useSession();
  const location = useLocation();
  if (error) return <div className="notice notice-error" role="alert">{error}</div>;
  if (!info) return <div className="loading-block" role="status"><span className="spinner" aria-hidden="true" />불러오는 중입니다.</div>;
  if (!info.user) return <Navigate to={loginPath(location.pathname + location.search + location.hash)} replace />;
  if (admin && !info.user.is_admin) return <Navigate to="/products" replace />;
  return children;
}
