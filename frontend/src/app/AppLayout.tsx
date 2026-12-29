import { IconBook2, IconDesk, IconLayoutDashboard, IconMoon, IconLayoutSidebarLeftCollapse, IconLayoutSidebarLeftExpand, IconSun, IconTag, IconTicket, IconUserCircle, type Icon } from '@tabler/icons-react';
import { WorkspaceDashboard } from '@/features/workspace/WorkspaceLayout';
import { WorkspaceProvider } from '@/features/workspace/WorkspaceProvider';
import { useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { BackToTop } from '@/components/BackToTop';
import { useSession } from './session';
import { useTheme } from './theme';
import { WORKSPACE_STEPS, isWorkspacePath } from './workspaceSteps';

const SERVICES: { path: string; label: string; icon: Icon }[] = [
  { path: '/products', label: '작업실', icon: IconDesk },
  { path: '/tickets', label: '개선 요청', icon: IconTicket },
  { path: '/guide', label: '이용 가이드', icon: IconBook2 },
  { path: '/admin', label: '관리자 현황', icon: IconLayoutDashboard },
];

export function AppLayout() {
  const { info } = useSession();
  const { pathname } = useLocation();
  const { resolved, toggle } = useTheme();
  const user = info?.user;
  const showNavigation = Boolean(user) && pathname !== '/' && pathname !== '/login';
  const inWorkspace = isWorkspacePath(pathname);
  const studio = pathname === '/templates';
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const ThemeIcon = resolved === 'dark' ? IconSun : IconMoon;

  const shell = (
    <div className={['app-shell', showNavigation && 'signed-in', sidebarCollapsed && 'sidebar-collapsed'].filter(Boolean).join(' ')}>
      <header id="app-navigation" className={studio ? 'app-header app-header-studio' : 'app-header'}>
        {showNavigation && <button type="button" className="sidebar-collapse btn btn-quiet btn-icon"
          aria-controls="app-navigation" aria-expanded={!sidebarCollapsed}
          aria-label={sidebarCollapsed ? '사이드바 펼치기' : '사이드바 접기'}
          title={sidebarCollapsed ? '사이드바 펼치기' : '사이드바 접기'}
          onClick={() => setSidebarCollapsed(value => !value)}>
          {sidebarCollapsed ? <IconLayoutSidebarLeftExpand size={19} aria-hidden="true" /> : <IconLayoutSidebarLeftCollapse size={19} aria-hidden="true" />}
        </button>}
        <Link className="brand" to="/" aria-label="라벨 작업실" title="라벨 작업실">
          <span className="brand-mark" aria-hidden="true"><IconTag size={18} stroke={2} /></span>
          <span className="sidebar-label">라벨 작업실</span>
        </Link>
        {showNavigation && (
          <div className={`workspace-nav${inWorkspace ? '' : ' workspace-nav-outside'}`}>
            <Link className="workspace-nav-title" to="/products" title="작업실">
              <IconDesk size={17} aria-hidden="true" /><span className="sidebar-label">작업실</span>
            </Link>
            <nav className="flow-nav" aria-label="작업 단계">
              {WORKSPACE_STEPS.map((step, i) => (
                <NavLink key={step.path} to={step.path} end className="flow-step" id={`flow-step-${i}`} title={step.label}>
                  <span className="flow-number" aria-hidden="true">{i + 1}</span><span className="sidebar-label">{step.label}</span>
                </NavLink>
              ))}
            </nav>
          </div>
        )}
        <div className="header-end">
          {showNavigation && <WorkspaceDashboard />}
          {showNavigation && user && (
            <nav className="service-nav" aria-label="서비스 메뉴">
              {SERVICES.map(({ path, label, icon: ItemIcon }) => {
                const content = <><ItemIcon size={17} stroke={1.75} aria-hidden="true" /><span className="nav-text sidebar-label">{label}</span></>;
                if (path === '/admin' && !user.is_admin) {
                  return <button key={path} type="button" popoverTarget="admin-access-note" aria-label={label} title={label}>{content}</button>;
                }
                const current = path === '/products' ? inWorkspace : pathname.startsWith(path);
                return <Link key={path} to={path} aria-label={label} title={label} aria-current={current ? 'page' : undefined}>{content}</Link>;
              })}
            </nav>
          )}
          <div className="account-nav">
            {showNavigation && <NavLink to="/account" aria-label="내 계정" title="내 계정"><IconUserCircle size={17} stroke={1.75} aria-hidden="true" /><span className="sidebar-label">내 계정</span></NavLink>}
            <button
              type="button"
              className="header-theme-toggle"
              onClick={toggle}
              aria-label={resolved === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환'}
              title={resolved === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환'}
            >
              <ThemeIcon size={18} stroke={1.75} aria-hidden="true" />
              {showNavigation && <span className="sidebar-label">{resolved === 'dark' ? '라이트 모드' : '다크 모드'}</span>}
            </button>
          </div>
        </div>
        {showNavigation && user && !user.is_admin && (
          <div id="admin-access-note" className="popover-note" popover="auto" role="status">관리자 계정에서만 관리자 현황을 열 수 있습니다.</div>
        )}
      </header>
      <main className={inWorkspace ? 'app-main app-main-workspace' : 'app-main'} id="main">
        <Outlet />
      </main>
      <BackToTop />
    </div>
  );
  return showNavigation && user ? <WorkspaceProvider key={user.id} inWorkspace={inWorkspace}>{shell}</WorkspaceProvider> : shell;
}
