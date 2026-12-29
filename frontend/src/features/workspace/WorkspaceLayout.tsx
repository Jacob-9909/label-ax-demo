import { useEffect, useRef } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { IconAlertCircle, IconArrowRight, IconChartBar, IconPackage, IconScale, IconTags, IconX } from '@tabler/icons-react';
import { LivePulseBadge } from '@/components/LivePulseBadge';
import { Stepper, type StepItem } from '@/components/Stepper';
import { Toast } from '@/components/Toast';
import { needsReview, productIssues, quantityIssue, totalLabels } from './products';
import { useWorkspace } from './WorkspaceProvider';

function WorkspaceStepper({ onNavigate }: { onNavigate: () => void }) {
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
      onClick: () => { onNavigate(); navigate('/products'); },
    },
    {
      id: 'review',
      label: '정보 및 수량 검수',
      description: reviewed ? '검수 완료' : hasRows ? `확인 ${invalid + mismatch}건` : '대기',
      status: reviewed ? 'done' : hasRows && (pathname === '/products' || invalid > 0 || mismatch > 0) ? 'current' : 'upcoming',
      onClick: () => { onNavigate(); navigate('/products'); },
    },
    {
      id: 'print-setup',
      label: '템플릿 및 인쇄 설정',
      description: printedCount > 0 ? '설정 완료' : '양식 적용',
      status: printedCount > 0 ? 'done' : reviewed && (pathname === '/labels' || pathname === '/templates') ? 'current' : 'upcoming',
      onClick: () => { onNavigate(); navigate('/templates'); },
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

export function WorkspaceDashboard() {
  const { rows, loaded, loadError, busy } = useWorkspace();
  const navigate = useNavigate();
  const details = useRef<HTMLDialogElement>(null);
  const invalid = rows.filter(r => productIssues(r, rows).length).length;
  const mismatch = rows.filter(quantityIssue).length;
  const reviewPending = rows.some(row => needsReview(row, rows));

  const go = (path: string) => {
    details.current?.close();
    navigate(path);
  };

  const footerCopy = !rows.length
    ? '상품 파일을 불러와 작업을 시작하세요.'
    : reviewPending
      ? '검수가 필요한 항목이 있습니다.'
      : '모든 상품 검수가 완료되었습니다.';
  const ctaLabel = !rows.length ? '상품 준비로 이동' : reviewPending ? '검수하러 가기' : '라벨 인쇄로 이동';
  const ctaPath = !rows.length || reviewPending ? '/products' : '/labels';

  return (
    <div className="workspace-dashboard">
      <button type="button" className="workspace-status-toggle" aria-haspopup="dialog"
        aria-label={reviewPending ? '상황판, 검수 필요' : '상황판'} aria-describedby="workspace-status-hint"
        aria-controls="workspace-status-details" onClick={() => details.current?.showModal()}>
        <IconChartBar size={20} stroke={1.75} aria-hidden="true" />
        <span className="sidebar-label">상황판</span>
        {reviewPending && <span className="status-dot" aria-hidden="true" />}
      </button>
      <span id="workspace-status-hint" role="tooltip">
        상황판에서 상품 수와 인쇄할 라벨 수, 작업 진행 상황을 확인하세요.
        {reviewPending && ' 검수가 필요한 상품이 있습니다.'}
      </span>
      <dialog ref={details} id="workspace-status-details" className="workspace-status-details" aria-labelledby="workspace-status-title">
        <div className="workspace-status-heading">
          <div className="workspace-status-title-group">
            <span className="workspace-status-icon" aria-hidden="true">
              <IconChartBar size={20} stroke={1.75} />
            </span>
            <h2 id="workspace-status-title">상황판</h2>
            {loaded && !loadError && (
              <LivePulseBadge variant={busy ? 'live' : 'connected'} label={busy ? 'LIVE 처리 중' : '실시간 연결됨'} />
            )}
          </div>
          <button type="button" className="btn btn-quiet btn-icon" aria-label="상황판 닫기"
            onClick={() => details.current?.close()}>
            <IconX size={16} stroke={1.75} aria-hidden="true" />
          </button>
        </div>
        {loadError ? (
          <p className="notice notice-error workspace-status-alert" role="alert">{loadError}</p>
        ) : !loaded ? (
          <div className="loading-block" role="status"><span className="spinner" aria-hidden="true" />불러오는 중입니다.</div>
        ) : (
          <div className="workspace-status-body">
            <div className="workspace-status-kpis" aria-label="작업 현황">
              <div className="dashboard-kpi">
                <span className="dashboard-kpi-label"><IconPackage size={16} stroke={1.75} aria-hidden="true" />상품 </span>
                <strong className="dashboard-kpi-value tabular">{rows.length.toLocaleString()}건</strong>
              </div>
              <div className="dashboard-kpi">
                <span className="dashboard-kpi-label"><IconTags size={16} stroke={1.75} aria-hidden="true" />라벨 </span>
                <strong className="dashboard-kpi-value tabular">{totalLabels(rows).toLocaleString()}장</strong>
              </div>
              <div className={invalid > 0 ? 'dashboard-kpi is-attention' : 'dashboard-kpi'}>
                <span className="dashboard-kpi-label"><IconAlertCircle size={16} stroke={1.75} aria-hidden="true" />정보 확인 필요</span>
                <strong className="dashboard-kpi-value tabular">{invalid.toLocaleString()}건</strong>
              </div>
              <div className={mismatch > 0 ? 'dashboard-kpi is-attention' : 'dashboard-kpi'}>
                <span className="dashboard-kpi-label"><IconScale size={16} stroke={1.75} aria-hidden="true" />수량 불일치</span>
                <strong className="dashboard-kpi-value tabular">{mismatch.toLocaleString()}건</strong>
              </div>
            </div>
            <div className="workspace-status-progress">
              <span className="workspace-status-section-label">진행 단계</span>
              <WorkspaceStepper onNavigate={() => details.current?.close()} />
            </div>
            <div className="workspace-status-footer">
              <span className="workspace-status-note">{footerCopy}</span>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => go(ctaPath)}>
                {ctaLabel}
                <IconArrowRight size={14} stroke={1.75} aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}

export function WorkspaceLayout() {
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

  return (
    <>
      <h1 className="sr-only">라벨 작업실</h1>
      <div id="stage" ref={stage} className={studio ? 'stage stage-studio' : 'stage'}>
        {loaded ? <Outlet /> : <div className="loading-block" role="status"><span className="spinner" aria-hidden="true" />작업 공간을 불러오는 중입니다.</div>}
      </div>
      <Toast
        message={message}
        tone={snackbarTone}
        action={snackbarAction ?? undefined}
        celebrate={snackbarCelebrate}
        compact={studio && snackbarTone === 'success' && !snackbarCelebrate && !snackbarAction}
        autoClose={!busy}
        onClose={clearSnackbar}
      />
    </>
  );
}
