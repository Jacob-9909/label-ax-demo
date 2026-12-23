import { useEffect } from 'react';
import { createBrowserRouter, Link, useLocation, useNavigate } from 'react-router';
import { AccountPage } from '@/features/account/AccountPage';
import { AdminPage } from '@/features/admin/AdminPage';
import { GuidePage } from '@/features/guide/GuidePage';
import { PrintingPage } from '@/features/printing/PrintingPage';
import { ProductsPage } from '@/features/products/ProductsPage';
import { StudioPage } from '@/features/studio/StudioPage';
import { TicketsPage } from '@/features/tickets/TicketsPage';
import { WorkspaceLayout } from '@/features/workspace/WorkspaceLayout';
import { AppLayout } from './AppLayout';
import { RequireUser } from './session';

/** Old links used hashes on one page (/#labels, /#templates). Send them to the step routes. */
function LegacyHashRedirect() {
  const { hash } = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    const target = ({ '#labels': '/labels', '#templates': '/templates' } as Record<string, string>)[hash];
    if (target) navigate(target, { replace: true });
    else if (hash === '#import') navigate('/', { replace: true });
  }, [hash, navigate]);
  return <ProductsPage />;
}

function NotFound() {
  return (
    <div className="empty-state">
      <strong>페이지를 찾을 수 없습니다.</strong>
      <p>주소를 확인하거나 작업실로 돌아가세요.</p>
      <Link className="btn btn-primary" to="/">작업실로 이동</Link>
    </div>
  );
}

export const router = createBrowserRouter([
  {
    element: <AppLayout />,
    children: [
      { path: '/login', element: <AccountPage /> },
      { path: '/account', element: <AccountPage /> },
      {
        element: <RequireUser><WorkspaceLayout /></RequireUser>,
        children: [
          { path: '/', element: <LegacyHashRedirect /> },
          { path: '/labels', element: <PrintingPage /> },
          { path: '/templates', element: <StudioPage /> },
        ],
      },
      { path: '/tickets', element: <RequireUser><TicketsPage /></RequireUser> },
      { path: '/guide', element: <RequireUser><GuidePage /></RequireUser> },
      { path: '/admin', element: <RequireUser admin><AdminPage /></RequireUser> },
      { path: '*', element: <NotFound /> },
    ],
  },
]);
