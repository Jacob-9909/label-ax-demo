import { IconBook2, IconDesk, IconLayoutDashboard, IconMoon, IconSun, IconTag, IconTicket, IconUserCircle, type Icon } from '@tabler/icons-react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { BackToTop } from '@/components/BackToTop';
import { useSession } from './session';
import { useTheme } from './theme';

export const WORKSPACE_STEPS = [
  { path: '/products', label: '상품 준비' },
  { path: '/templates', label: '템플릿 관리' },
  { path: '/labels', label: '라벨 인쇄' },
] as const;

export const isWorkspacePath = (pathname: string) => WORKSPACE_STEPS.some(step => step.path === pathname);

const SERVICES: { path: string; label: string; icon: Icon }[] = [
  { path: '/products', label: '작업실', icon: IconDesk },
  { path: '/tickets', label: '개선 요청', icon: IconTicket },
  { path: '/guide', label: '이용 가이드', icon: IconBook2 },
  { path: '/admin', label: '관리자 현황', icon: IconLayoutDashboard },
  { path: '/account', label: '내 계정', icon: IconUserCircle },
];

export function AppLayout() {
  const { info } = useSession();
  const { pathname } = useLocation();
  const { resolved, toggle } = useTheme();
  const user = info?.user;
  const inWorkspace = isWorkspacePath(pathname);
  const ThemeIcon = resolved === 'dark' ? IconSun : IconMoon;

  return (
    <>
      <header className="app-header">
        <Link className="brand" to="/">
          <span className="brand-mark" aria-hidden="true"><IconTag size={18} stroke={2} /></span>
          라벨 작업실
        </Link>
        {user && inWorkspace && (
          <nav className="flow-nav" aria-label="작업 단계">
            {WORKSPACE_STEPS.map((step, i) => (
              <NavLink key={step.path} to={step.path} end className="flow-step" id={`flow-step-${i}`}>
                <span className="flow-number" aria-hidden="true">{i + 1}</span>{step.label}
              </NavLink>
            ))}
          </nav>
        )}
        <div className="header-end">
          {user && (
            <nav className="service-nav" aria-label="서비스 메뉴">
              {SERVICES.map(({ path, label, icon: ItemIcon }) => {
                const content = <><ItemIcon size={17} stroke={1.75} aria-hidden="true" /><span className="nav-text">{label}</span></>;
                if (path === '/admin' && !user.is_admin) {
                  return <button key={path} type="button" popoverTarget="admin-access-note" aria-label={label}>{content}</button>;
                }
                const current = path === '/products' ? inWorkspace : pathname.startsWith(path);
                return <Link key={path} to={path} aria-label={label} aria-current={current ? 'page' : undefined}>{content}</Link>;
              })}
            </nav>
          )}
          <button
            type="button"
            className="header-theme-toggle"
            onClick={toggle}
            aria-label={resolved === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환'}
            title={resolved === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환'}
          >
            <ThemeIcon size={18} stroke={1.75} aria-hidden="true" />
          </button>
        </div>
        {user && !user.is_admin && (
          <div id="admin-access-note" className="popover-note" popover="auto" role="status">관리자 계정에서만 관리자 현황을 열 수 있습니다.</div>
        )}
      </header>
      <main className="app-main" id="main">
        <Outlet />
      </main>
      <BackToTop />
    </>
  );
}
