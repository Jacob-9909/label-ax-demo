import {
  IconAlertCircle,
  IconAlertTriangle,
  IconBolt,
  IconCircleCheck,
  IconHeartbeat,
  IconListDetails,
  IconTimeline,
} from '@tabler/icons-react';
import { useState } from 'react';
import { LivePulseBadge } from '@/components/LivePulseBadge';
import { DataTable } from './DataTable';
import { count, dateTime, errorCodeName, featureName, ms, shortDay } from './format';
import { Panel } from './Panel';
import type { AdminUsage } from './types';

type ErrorFilter = 'all' | '5xx' | '4xx';
type Verdict = { level: 'ok' | 'warn' | 'danger'; label: string; reason: string };

export const serverErrors = (data: AdminUsage) => data.features.reduce((sum, row) => sum + row.server_errors, 0);

function routeLabel(event: string, method?: string | null, target?: string | null) {
  return (
    <div className="error-route">
      <span>{featureName(event, target)}</span>
      {target && <code>{(method ? method + ' ' : '') + target}</code>}
    </div>
  );
}

function errorDetailCell(code?: string | null, detail?: string | null) {
  if (!code && !detail) return <span className="error-empty">상세 미기록</span>;
  return (
    <div className="error-detail-cell">
      {code && <span className="error-code">{errorCodeName(code)}</span>}
      {detail && <span className="error-detail-text">{detail}</span>}
    </div>
  );
}

function getVerdict(data: AdminUsage, server: number, successRate: number | null): Verdict {
  const failedChecks = (data.checks ?? []).filter(check => !check.ok);
  if (failedChecks.length > 0) {
    return {
      level: 'danger',
      label: '장애 의심',
      reason: failedChecks.map(check => check.label).join(', ') + ' 점검 실패',
    };
  }
  if (data.last_hour.server_errors > 0) {
    return {
      level: 'danger',
      label: '장애 의심',
      reason: '최근 1시간 5xx ' + count(data.last_hour.server_errors) + '건 발생',
    };
  }
  if ((data.last_24h?.server_errors ?? 0) > 0) {
    return {
      level: 'warn',
      label: '주의 필요',
      reason: '최근 24시간 5xx ' + count(data.last_24h!.server_errors) + '건 기록',
    };
  }
  if (server > 0) {
    return {
      level: 'warn',
      label: '주의 필요',
      reason: '선택 기간 5xx ' + count(server) + '건 기록',
    };
  }
  if (successRate !== null && successRate < 95) {
    return {
      level: 'warn',
      label: '주의 필요',
      reason: '성공률 ' + successRate.toFixed(1) + '%, 4xx 확인 필요',
    };
  }
  return {
    level: 'ok',
    label: '정상',
    reason: '필수 구성 정상, 최근 5xx 없음',
  };
}

export function Health({ data }: { data: AdminUsage }) {
  const server = serverErrors(data);
  const serverCount = data.errors.filter(row => (row.status ?? 0) >= 500).length;
  const clientCount = data.errors.length - serverCount;
  const [filter, setFilter] = useState<ErrorFilter>(() => (serverCount > 0 ? '5xx' : 'all'));

  const success = data.features.reduce((sum, row) => sum + row.succeeded, 0);
  const successRate = data.calls ? (100 * success) / data.calls : null;
  const clientErrors = data.failed - server;
  const verdict = getVerdict(data, server, successRate);
  const VerdictIcon = verdict.level === 'danger' ? IconAlertCircle : verdict.level === 'warn' ? IconAlertTriangle : IconCircleCheck;

  const checks = data.checks ?? [
    {
      id: 'db',
      label: 'PostgreSQL',
      ok: true,
      detail: data.db_latency_ms != null ? ms(data.db_latency_ms) : '응답 확인',
    },
  ];

  const hour = data.last_hour;
  const day = data.last_24h;
  const serverNote = '전체 1시간 ' + count(hour.server_errors) + '건'
    + (day ? ' / 24시간 ' + count(day.server_errors) + '건' : '');
  const clientNote = (hour.client_errors != null ? '전체 1시간 ' + count(hour.client_errors) + '건' : '전체 요청 ' + count(hour.calls) + '건')
    + (day?.client_errors != null ? ' / 24시간 ' + count(day.client_errors) + '건' : '');
  const summary: { name: string; value: string; note: string; tone?: 'danger' | 'warn' }[] = [
    { name: '서버 오류 (5xx)', value: count(server) + '건', note: serverNote, tone: server > 0 ? 'danger' : undefined },
    { name: '요청 오류 (4xx)', value: count(clientErrors) + '건', note: clientNote, tone: clientErrors > 0 ? 'warn' : undefined },
    {
      name: '성공률 (2xx)',
      value: successRate != null ? successRate.toFixed(1) + '%' : '—',
      note: '요청 ' + count(data.calls) + '건 / 마지막 PDF ' + (data.last_pdf ? dateTime(data.last_pdf) : '없음'),
      tone: successRate != null && successRate < 95 ? 'warn' : undefined,
    },
    {
      name: '응답 시간 P95',
      value: ms(data.p95),
      note: '마지막 5xx ' + (data.last_server_error ? dateTime(data.last_server_error) : '없음'),
    },
  ];

  const filteredErrors = data.errors.filter(row => {
    const status = row.status ?? 0;
    if (filter === '5xx') return status >= 500;
    if (filter === '4xx') return status >= 400 && status < 500;
    return true;
  });
  const filterOptions: [ErrorFilter, string, number][] = [
    ['5xx', '5xx 서버 오류', serverCount],
    ['4xx', '4xx 요청 오류', clientCount],
    ['all', '전체', data.errors.length],
  ];

  const errorGroups = data.error_summary ?? [];
  const dailyErrorRows = data.daily.map(item => {
    const serverDay = item.server_errors ?? 0;
    const clientDay = item.client_errors ?? Math.max(0, item.failed - serverDay);
    return { day: item.day, total: item.failed, server: serverDay, client: clientDay };
  });
  const maxDailyErrors = Math.max(1, ...dailyErrorRows.map(row => row.total));
  const hasDailyErrors = dailyErrorRows.some(row => row.total > 0);

  const features = [...data.features].sort((a, b) =>
    b.server_errors - a.server_errors || b.failed - a.failed || (b.p95 ?? 0) - (a.p95 ?? 0));

  const errorFilterBar = data.errors.length > 0 ? (
    <div className="error-filters" role="group" aria-label="오류 구분 필터">
      {filterOptions.map(([value, label, total]) => (
        <button key={value} type="button" className={'btn btn-sm error-filter' + (filter === value ? ' is-active' : '')}
          aria-pressed={filter === value} onClick={() => setFilter(value)}>
          {label} <span className="tabular">{count(total)}</span>
        </button>
      ))}
    </div>
  ) : undefined;

  const dailyLegend = hasDailyErrors ? (
    <div className="health-daily-legend" aria-hidden="true">
      <span><i className="is-server" />5xx</span>
      <span><i className="is-client" />4xx</span>
    </div>
  ) : undefined;

  return (
    <>
      <section className="panel admin-panel full-panel health-overview">
        <div className="health-top-row">
          <div className="health-verdict-group">
            <h3 className="admin-panel-title"><IconHeartbeat size={17} stroke={1.75} aria-hidden="true" />운영 상태</h3>
            <LivePulseBadge
              variant={verdict.level === 'danger' ? 'live' : 'connected'}
              label={verdict.level === 'danger' ? 'LIVE 장애 감지' : '실시간 연결됨'}
            />
            <div className={'health-verdict is-' + verdict.level} role="status">
              <VerdictIcon size={15} stroke={2} aria-hidden="true" />
              <strong>{verdict.label}</strong>
              <span>{verdict.reason}</span>
            </div>
          </div>
          <ul className="health-checks" aria-label="구성 요소 점검">
            {checks.map(check => (
              <li key={check.id} className={check.ok ? 'is-ok' : 'is-fail'} title={check.detail}>
                <span className="health-check-state">{check.ok ? '정상' : '오류'}</span>
                <strong>{check.label}</strong>
                {(check.id === 'db' || !check.ok) && <span className="tabular">{check.detail}</span>}
              </li>
            ))}
          </ul>
        </div>

        <dl className="health-summary">
          {summary.map(({ name, value, note, tone }) => (
            <div key={name} className={tone ? 'is-' + tone : undefined}>
              <dt>{name}</dt>
              <dd>{value}</dd>
              <dd className="health-summary-note tabular">{note}</dd>
            </div>
          ))}
        </dl>
      </section>

      <Panel icon={IconAlertTriangle} title="최근 오류"
        lede="5xx 우선, 최근 50건 (추적 ID로 서버 로그 확인)"
        actions={errorFilterBar}
        className="full-panel error-log">
        <DataTable caption="최근 오류"
          empty={data.errors.length ? '선택한 구분에 해당하는 오류가 없습니다.' : '선택 기간에 기록된 오류가 없습니다.'}
          columns={['발생 시각', '계정', '기능 / 경로', { heading: '응답', numeric: true }, '오류 내용', { heading: '소요', numeric: true }, '추적 ID']}
          rows={filteredErrors.map(row => [
            dateTime(row.recorded_at),
            row.username || '미확인',
            routeLabel(row.event, row.method, row.target),
            <b key="s" className={row.status && row.status >= 500 ? 'text-danger' : undefined}>{row.status}</b>,
            errorDetailCell(row.error_code, row.error_detail),
            row.duration_ms == null ? '—' : ms(row.duration_ms),
            row.request_id ? <code key="r" className="error-request-id">{row.request_id}</code> : <span key="r" className="error-empty">—</span>,
          ])} />
      </Panel>

      <div className="health-split">
        <Panel icon={IconListDetails} title="오류 유형별 집계" lede="건수순 상위 10개">
          <DataTable caption="오류 유형별 집계" empty="선택 기간에 집계된 오류가 없습니다."
            columns={['기능 / 경로', { heading: '응답', numeric: true }, '분류 / 최근 내용', { heading: '건수', numeric: true }, '최근 발생']}
            rows={errorGroups.map(row => [
              routeLabel(row.event, row.method, row.target),
              <b key="s" className={row.status >= 500 ? 'text-danger' : undefined}>{row.status}</b>,
              errorDetailCell(row.error_code, row.sample_detail),
              count(row.count),
              dateTime(row.last_at),
            ])} />
        </Panel>

        <Panel icon={IconTimeline} title="일별 오류 추이" lede="발생일 기준" actions={dailyLegend}>
          {!hasDailyErrors ? (
            <p className="admin-empty">선택 기간에 기록된 일별 오류가 없습니다.</p>
          ) : (
            <ul className="health-daily-list" aria-label="일별 오류 건수">
              {dailyErrorRows.filter(row => row.total > 0).reverse().map(row => (
                <li key={row.day}>
                  <span className="tabular health-daily-day">{shortDay(row.day)}</span>
                  <div className="health-daily-track" aria-hidden="true">
                    {row.server > 0 && (
                      <span className="health-daily-bar is-server" style={{ width: `${(row.server / maxDailyErrors) * 100}%` }} />
                    )}
                    {row.client > 0 && (
                      <span className="health-daily-bar is-client" style={{ width: `${(row.client / maxDailyErrors) * 100}%` }} />
                    )}
                  </div>
                  <span className="tabular health-daily-count">
                    {row.server > 0 && <b className="text-danger">5xx {count(row.server)}</b>}
                    {row.server > 0 && row.client > 0 && ' / '}
                    {row.client > 0 && <span>4xx {count(row.client)}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <Panel icon={IconBolt} title="기능별 오류 및 응답 시간" lede="오류 건수, P95 순" className="full-panel">
        <DataTable caption="기능별 오류 및 응답 시간"
          columns={[
            '기능',
            { heading: '요청', numeric: true },
            { heading: '성공률', numeric: true },
            { heading: '4xx', numeric: true },
            { heading: '5xx', numeric: true },
            { heading: '중앙값', numeric: true },
            { heading: 'P95', numeric: true },
          ]}
          rows={features.map(row => [
            routeLabel(row.event, null, row.target),
            count(row.calls),
            row.calls ? ((100 * row.succeeded) / row.calls).toFixed(1) + '%' : '—',
            count(row.failed - row.server_errors),
            row.server_errors > 0 ? <b key="se" className="text-danger">{count(row.server_errors)}</b> : count(0),
            ms(row.median),
            ms(row.p95),
          ])} />
      </Panel>
    </>
  );
}
