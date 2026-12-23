import { IconActivity, IconMessages, IconTags, IconTemplate, IconUsers, type Icon } from '@tabler/icons-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { count, smoothPath } from './format';
import type { AdminUsage, TrendKey } from './types';

function Sparkline({ series }: { series: number[] }) {
  const peak = Math.max(1, ...series);
  const points = series.map((n, i): [number, number] => [1 + (78 * i) / Math.max(1, series.length - 1), 24 - (22 * n) / peak]);
  return (
    <svg className="metric-spark" viewBox="0 0 80 26" aria-hidden="true">
      <path d={smoothPath(points)} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" />
    </svg>
  );
}

/** Change against the previous period of the same length (absent for 90 days). */
function Delta({ data, field, days }: { data: AdminUsage; field: TrendKey; days: string }) {
  const before = data.previous?.[field];
  if (before == null) return null;
  const delta = data[field] - before;
  const text = before ? (delta > 0 ? '+' : '') + ((delta / before) * 100).toFixed(1) + '%' : delta ? '신규' : '변동 없음';
  const detail = '직전 ' + days + '일 기준 ' + count(before) + ' → ' + count(data[field]);
  return <span className="delta" title={detail}>{text}<span className="sr-only"> ({detail})</span></span>;
}

interface MetricProps {
  icon: Icon;
  label: string;
  value: string;
  trend?: { data: AdminUsage; field: TrendKey; days: string };
  children: ReactNode;
}

function Metric({ icon: MetricIcon, label, value, trend, children }: MetricProps) {
  return (
    <div className="admin-metric">
      <dt>
        <MetricIcon size={16} stroke={1.75} aria-hidden="true" />
        {label}
        {trend && <Delta {...trend} />}
      </dt>
      <dd>
        <span className="metric-value">{value}</span>
        {trend && <Sparkline series={trend.data.daily.map(row => row[trend.field])} />}
      </dd>
      <dd className="metric-note">{children}</dd>
    </div>
  );
}

/** KPI band above the tabs. */
export function Metrics({ data, days }: { data: AdminUsage; days: string }) {
  const trend = (field: TrendKey) => ({ data, field, days });
  return (
    <dl className="admin-metrics">
      <Metric icon={IconUsers} label="사용 계정" value={count(data.active_users) + '명'} trend={trend('active_users')}>
        활성화 계정 {count(data.enabled_accounts)}개
      </Metric>
      <Metric icon={IconActivity} label="작업 요청" value={count(data.calls) + '건'} trend={trend('calls')}>
        <span className={data.failed > 0 ? 'metric-error' : undefined}>오류 {count(data.failed)}건</span>
      </Metric>
      <Metric icon={IconTags} label="생성 라벨" value={count(data.labels) + '장'} trend={trend('labels')}>
        PDF 생성 기준
      </Metric>
      <Metric icon={IconTemplate} label="저장된 템플릿" value={count(data.templates) + '개'}>현재 기준</Metric>
      <Metric icon={IconMessages} label="미완료 개선 요청" value={count(data.open_tickets) + '건'}>
        <Link to="/tickets">요청 목록</Link>
      </Metric>
    </dl>
  );
}
