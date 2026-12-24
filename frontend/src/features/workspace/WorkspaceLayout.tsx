import { useEffect, useRef } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { LivePulseBadge } from '@/components/LivePulseBadge';
import { Stepper, type StepItem } from '@/components/Stepper';
import { Toast } from '@/components/Toast';
import { productIssues, quantityIssue, totalLabels } from './products';
import { useWorkspace, WorkspaceProvider } from './WorkspaceProvider';

export function WorkspaceLayout() {
  return (
    <WorkspaceProvider>
      <WorkspaceStage />
    </WorkspaceProvider>
  );
}

function WorkspaceStepper() {
  const { rows, printedCount } = useWorkspace();
  const { pathname } = useLocation();
  const navigate = useNavigate();

  const hasRows = rows.length > 0;
  const invalid = hasRows ? rows.filter(r => productIssues(r, rows).length).length : 0;
  const mismatch = hasRows ? rows.filter(quantityIssue).length : 0;
  const reviewed = hasRows && invalid === 0 && mismatch === 0;

  const steps: StepItem[] = [
    {
      id: 'import',
      label: '상품 불러오기',
      description: hasRows ? `${rows.length}건 등록됨` : '파일 업로드',
      status: hasRows ? 'done' : 'current',
      onClick: () => navigate('/products'),
    },
    {
      id: 'review',
      label: '정보 및 수량 검수',
      description: reviewed ? '검수 완료' : hasRows ? `확인 ${invalid + mismatch}건` : '대기',
      status: reviewed ? 'done' : hasRows && (pathname === '/products' || invalid > 0 || mismatch > 0) ? 'current' : 'upcoming',
      onClick: () => navigate('/products'),
    },
    {
      id: 'print-setup',
      label: '템플릿 및 인쇄 설정',
      description: printedCount > 0 ? '설정 완료' : '양식 적용',
      status: printedCount > 0 ? 'done' : reviewed && (pathname === '/labels' || pathname === '/templates') ? 'current' : 'upcoming',
      onClick: () => navigate('/templates'),
    },
    {
      id: 'complete',
      label: 'PDF 생성 완료',
      description: printedCount > 0 ? `${printedCount}개 생성됨` : '다운로드 대기',
      status: printedCount > 0 ? 'done' : 'upcoming',
    },
  ];

  return <Stepper steps={steps} ariaLabel="라벨 제작 진행 단계" compact />;
}

function WorkspaceSummary() {
  const { rows, busy } = useWorkspace();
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
      <div className="metric" style={{ marginLeft: 'auto', borderLeft: 0, paddingLeft: 0 }}>
        <LivePulseBadge variant={busy ? 'live' : 'connected'} label={busy ? 'LIVE 처리 중' : '실시간 연결됨'} />
      </div>
    </section>
  );
}

function WorkspaceStage() {
  const { loaded, busy, message, setMessage, snackbarTone, snackbarAction, snackbarCelebrate, clearSnackbar } = useWorkspace();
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

  const showToast = !studio || Boolean(snackbarAction) || snackbarCelebrate;

  return (
    <>
      <h1 className="sr-only">라벨 작업실</h1>
      <WorkspaceStepper />
      <WorkspaceSummary />
      <div id="stage" ref={stage} className={studio ? 'stage stage-studio' : 'stage'}>
        {loaded ? <Outlet /> : <div className="loading-block" role="status"><span className="spinner" aria-hidden="true" />작업 공간을 불러오는 중입니다.</div>}
      </div>
      {showToast && (
        <Toast
          message={message}
          tone={snackbarTone}
          action={snackbarAction ?? undefined}
          celebrate={snackbarCelebrate}
          autoClose={!busy}
          onClose={clearSnackbar}
        />
      )}
    </>
  );
}
