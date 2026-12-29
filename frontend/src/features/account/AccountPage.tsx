import { Link, Navigate, useLocation, useSearchParams } from 'react-router';
import { useState } from 'react';
import { useSession } from '@/app/session';
import { sendJson } from '@/lib/api';
import { safeNext } from './accounts';
import { LoginPanel } from './LoginPanel';
import { ProfilePage } from './ProfilePage';
import './account.css';

export function AccountPage() {
  const { info, error, refresh } = useSession();
  const [logoutError, setLogoutError] = useState('');
  const { pathname } = useLocation();
  const [params] = useSearchParams();

  let content;
  if (error) content = <div className="notice notice-error" role="alert">{error}</div>;
  else if (!info) content = <div className="loading-block" role="status"><span className="spinner" aria-hidden="true" />불러오는 중입니다.</div>;
  else if (pathname === '/account') content = info.user ? <ProfilePage user={info.user} /> : <Navigate to="/login" replace />;
  else if (pathname === '/login' && info.user) content = <Navigate to={safeNext(params.get('next')) ?? '/products'} replace />;
  else content = (
    <div className="welcome">
      <div className="welcome-intro">
        <h1>상품 목록에서<br /><span>인쇄용 라벨까지</span></h1>
        <p>PDF, 엑셀, CSV에서 상품 정보를 불러오세요.<br />업체별 양식에 맞춰 라벨을 만들고 한 번에 인쇄할 수 있습니다.</p>
      </div>
      {info.user ? (
        <section className="login-card panel">
          <div className="login-heading"><h2 className="page-title">{info.user.username}님</h2></div>
          <Link className="btn btn-primary login-submit" to="/products">작업실 열기</Link>
          <Link className="btn" to="/guide">이용 가이드 보기</Link>
          <button type="button" className="btn" onClick={() => {
            setLogoutError('');
            void sendJson('/api/logout', 'POST').then(() => refresh()).catch(() => setLogoutError('로그아웃하지 못했습니다. 다시 시도해 주세요.'));
          }}>로그아웃</button>
          {logoutError && <p className="notice notice-error" role="alert">{logoutError}</p>}
        </section>
      ) : <LoginPanel setup={info.setup} />}
      <section className="welcome-guide" aria-label="라벨 만드는 방법">
        <ol>
          <li><h2>상품 준비</h2><p>파일을 올리고 상품명과 가격, 필요한 라벨 수량을 확인하세요.</p></li>
          <li><h2>템플릿 관리</h2><p>템플릿 관리에서 업체별 양식을 만들고, 라벨 인쇄 화면에서 상품에 적용하세요.</p></li>
          <li><h2>라벨 인쇄</h2><p>미리보기에서 잘린 글자와 빠진 항목을 확인한 뒤 인쇄용 PDF를 내려받으세요.</p></li>
        </ol>
      </section>
    </div>
  );

  return <div className="account-root">{content}</div>;
}
