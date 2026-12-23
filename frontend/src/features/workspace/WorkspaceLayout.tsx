import { useEffect, useRef } from 'react';
import { Outlet, useLocation } from 'react-router';
import { productIssues, quantityIssue, totalLabels } from './products';
import { useWorkspace, WorkspaceProvider } from './WorkspaceProvider';

export function WorkspaceLayout() {
  return (
    <WorkspaceProvider>
      <WorkspaceStage />
    </WorkspaceProvider>
  );
}

function WorkspaceSummary() {
  const { rows } = useWorkspace();
  if (!rows.length) return null;
  const invalid = rows.filter(r => productIssues(r, rows).length).length;
  const mismatch = rows.filter(quantityIssue).length;
  const items: [string, number, string, boolean][] = [
    ['전체 상품', rows.length, '건', false],
    ['정보 확인 필요', invalid, '건', invalid > 0],
    ['수량 불일치', mismatch, '건', mismatch > 0],
    ['예정 라벨', totalLabels(rows), '장', false],
  ];
  return (
    <section className="work-status metric-strip" aria-label="작업 현황" id="summary">
      {items.map(([label, value, unit, attention]) => (
        <div className="metric" key={label}>
          <span>{label}</span>
          <strong className={attention ? 'attention' : undefined}>{value.toLocaleString()}<small>{unit}</small></strong>
        </div>
      ))}
    </section>
  );
}

function WorkspaceStage() {
  const { loaded, message, setMessage } = useWorkspace();
  const { pathname } = useLocation();
  const stage = useRef<HTMLDivElement>(null);
  const previous = useRef(pathname);
  const studio = pathname === '/templates';

  // Moving between steps: clear one-off messages and put focus on the step heading.
  useEffect(() => {
    if (previous.current === pathname) return;
    previous.current = pathname;
    if (studio || message.startsWith('PDF 분석 완료:')) setMessage('');
    requestAnimationFrame(() => stage.current?.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true }));
  }, [pathname, studio, message, setMessage]);

  return (
    <>
      <h1 className="sr-only">라벨 작업실</h1>
      <WorkspaceSummary />
      <div id="stage" ref={stage} className={studio ? 'stage stage-studio' : 'stage'}>
        {message && !studio && <div className="notice stage-notice" role="status">{message}</div>}
        {loaded ? <Outlet /> : <div className="loading-block" role="status"><span className="spinner" aria-hidden="true" />작업 공간을 불러오는 중입니다.</div>}
      </div>
    </>
  );
}
