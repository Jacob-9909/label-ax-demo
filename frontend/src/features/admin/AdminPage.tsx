import { Link } from 'react-router';
import { IconCalendarTime, IconRefresh, IconUsers } from '@tabler/icons-react';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ApiError, getJson } from '@/lib/api';
import { playEntrance } from './entrance';
import { count, dateTime } from './format';
import { Health, serverErrors } from './Health';
import { Metrics } from './Metrics';
import { Overview } from './Overview';
import { TooltipProvider, useTooltip } from './Tooltip';
import type { AdminUsage } from './types';
import { Workload } from './Workload';
import './admin.css';

const VIEWS = [
  { id: 'overview', label: '사용 개요' },
  { id: 'workload', label: '업무 분석' },
  { id: 'health', label: '운영 상태' },
] as const;
type View = (typeof VIEWS)[number]['id'];

const PERIODS = [['7', '최근 7일'], ['30', '최근 30일'], ['90', '최근 90일']] as const;

interface Loaded {
  data: AdminUsage;
  /** The period the data was loaded for */
  days: string;
  /** Increments on every load; remounts the charts so their positions and captions reset. */
  id: number;
}

export function AdminPage() {
  return (
    <div className="admin-dashboard">
      <title>관리자 현황 | 라벨 작업실</title>
      <TooltipProvider>
        <AdminDashboard />
      </TooltipProvider>
    </div>
  );
}

function AdminDashboard() {
  const [days, setDays] = useState('30');
  const [account, setAccount] = useState('');
  const [reload, setReload] = useState(0);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [view, setView] = useState<View>('overview');
  const accountSelect = useRef<HTMLSelectElement>(null);
  const tabs = useRef<Partial<Record<View, HTMLButtonElement | null>>>({});
  const views = useRef<Partial<Record<View, HTMLDivElement | null>>>({});
  const played = useRef({ load: -1, views: new Set<View>() });
  const loads = useRef(0);
  const { hide } = useTooltip();

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    hide();
    const params = new URLSearchParams({ days });
    if (account) params.set('user_id', account);
    getJson<AdminUsage>('/api/admin/usage?' + params, { cache: 'no-store' })
      .then(data => { if (current) setLoaded({ data, days, id: ++loads.current }); })
      .catch((err: unknown) => {
        if (!current) return;
        setLoaded(null);
        setError(err instanceof ApiError && err.status === 403 ? '관리자만 볼 수 있습니다.' : '사용량을 불러오지 못했습니다.');
      })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [days, account, reload, hide]);

  // Charts draw in once per view after each load (the first time that view is shown).
  useLayoutEffect(() => {
    if (!loaded) return;
    if (played.current.load !== loaded.id) played.current = { load: loaded.id, views: new Set() };
    const element = views.current[view];
    if (!element || played.current.views.has(view)) return;
    played.current.views.add(view);
    playEntrance(element);
  }, [loaded, view]);

  function chooseView(next: View, focus = false) {
    hide();
    setView(next);
    if (focus) tabs.current[next]?.focus();
  }
  function onTabKey(e: KeyboardEvent<HTMLDivElement>) {
    const index = VIEWS.findIndex(v => v.id === view);
    const moves: Record<string, number> = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: VIEWS.length - 1 };
    if (!Object.hasOwn(moves, e.key)) return;
    e.preventDefault();
    chooseView(VIEWS[(moves[e.key] + VIEWS.length) % VIEWS.length].id, true);
  }
  function drillDown(id: string) {
    setAccount(id);
    accountSelect.current?.focus();
  }

  const data = loaded?.data;
  const server = data ? serverErrors(data) : 0;
  const hasCheckFailure = data?.checks?.some(check => !check.ok) ?? false;
  const recentServer = data ? (data.last_hour.server_errors || data.last_24h?.server_errors || 0) : 0;
  const healthBadge = hasCheckFailure
    ? { label: '점검 필요', danger: true }
    : data && data.last_hour.server_errors > 0
      ? { label: '최근 1시간 5xx ' + count(data.last_hour.server_errors), danger: true }
      : recentServer > 0
        ? { label: '24시간 5xx ' + count(recentServer), danger: true }
        : server > 0
          ? { label: '기간 5xx ' + count(server), danger: false }
          : null;

  return (
    <>
      <div className="admin-heading">
        <div className="admin-heading-title">
          <h2 tabIndex={-1} className="page-title">관리자 현황</h2>
          <Link className="btn btn-sm" to="/account#account-management">계정 관리 및 가입 승인</Link>
        </div>
        <div className="admin-controls" role="group" aria-label="조회 설정" aria-busy={loading}>
          <div className="admin-filter">
            <IconUsers size={16} stroke={1.75} aria-hidden="true" />
            <label className="admin-filter-label" htmlFor="usage-account">계정</label>
            <select id="usage-account" ref={accountSelect} value={account} onChange={e => setAccount(e.target.value)}>
              <option value="">전체 계정</option>
              {data?.accounts.map(row => <option key={row.id} value={String(row.id)}>{row.username + (row.active ? '' : ' (비활성)')}</option>)}
            </select>
          </div>
          <div className="admin-filter">
            <IconCalendarTime size={16} stroke={1.75} aria-hidden="true" />
            <label className="admin-filter-label" htmlFor="usage-days">조회 기간</label>
            <select id="usage-days" value={days} onChange={e => setDays(e.target.value)} aria-describedby="usage-period usage-comparison">
              {PERIODS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          <button type="button" className="btn btn-sm admin-refresh" aria-disabled={loading}
            onClick={() => { if (!loading) setReload(n => n + 1); }}>
            {loading ? <span className="spinner" aria-hidden="true" /> : <IconRefresh size={16} stroke={1.75} aria-hidden="true" />}
            새로고침
          </button>
          <div className="admin-filter-context" hidden={!loaded}>
            <span id="usage-period" className="tabular">{loaded && loaded.data.range_start + ' ~ ' + loaded.data.range_end + ' (한국 시간)'}</span>
            <span id="usage-comparison" className="tabular">{loaded?.data.previous ? '직전 ' + loaded.days + '일 대비' : ''}</span>
          </div>
        </div>
      </div>

      <p className="sr-only" role="status">{loading ? '사용량을 불러오는 중입니다.' : ''}</p>
      {error && <div className="notice notice-error" role="alert">{error}</div>}
      {!loaded && loading && (
        <div className="loading-block" aria-hidden="true"><span className="spinner" />사용량을 불러오는 중입니다.</div>
      )}

      {loaded && data && (
        <div className={'admin-content' + (loading ? ' is-refreshing' : '')} key={loaded.id}>
          <Metrics data={data} days={loaded.days} />
          <div className="admin-views">
            <div className="tabs" role="tablist" aria-label="현황 보기" onKeyDown={onTabKey}>
              {VIEWS.map(({ id, label }) => (
                <button key={id} type="button" role="tab" className="tab" id={'admin-tab-' + id}
                  ref={el => { tabs.current[id] = el; }}
                  aria-selected={view === id} aria-controls={'admin-view-' + id} tabIndex={view === id ? 0 : -1}
                  onClick={() => chooseView(id)}>
                  {label}
                  {id === 'health' && healthBadge && (
                    <span className={'badge ' + (healthBadge.danger ? 'badge-danger' : 'health-tab-warn')}>{healthBadge.label}</span>
                  )}
                </button>
              ))}
            </div>
            <small className="checked-at tabular">조회 {dateTime(data.checked_at)} KST</small>
          </div>
          {VIEWS.map(({ id }) => (
            <div key={id} id={'admin-view-' + id} role="tabpanel" aria-labelledby={'admin-tab-' + id}
              className="admin-grid" hidden={view !== id} ref={el => { views.current[id] = el; }}>
              {id === 'overview' && <Overview data={data} account={account} onAccount={drillDown} />}
              {id === 'workload' && <Workload data={data} />}
              {id === 'health' && <Health data={data} />}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
