import { IconAlertTriangle, IconBolt, IconHeartbeat, IconServer } from '@tabler/icons-react';
import { DataTable } from './DataTable';
import { count, dateTime, featureName, ms } from './format';
import { Panel } from './Panel';
import type { AdminUsage } from './types';

export const serverErrors = (data: AdminUsage) => data.features.reduce((sum, row) => sum + row.server_errors, 0);

export function Health({ data }: { data: AdminUsage }) {
  const server = serverErrors(data);
  const success = data.features.reduce((sum, row) => sum + row.succeeded, 0);
  const hour = data.last_hour;
  const summary: [string, string][] = [
    ['성공률 (2xx)', data.calls ? ((100 * success) / data.calls).toFixed(1) + '%' : '—'],
    ['요청 오류 (4xx)', count(data.failed - server) + '건'],
    ['서버 오류 (5xx)', count(server) + '건'],
    ['응답 시간 P95', ms(data.p95)],
  ];
  const features = [...data.features].sort((a, b) => (b.p95 ?? 0) - (a.p95 ?? 0));

  return (
    <>
      <section className="panel admin-panel full-panel">
        <h3 className="admin-panel-title"><IconHeartbeat size={18} stroke={1.75} aria-hidden="true" />최근 운영 기록</h3>
        <ul className="last-check">
          <li className="last-check-ok">조회 시점 DB 응답 확인</li>
          <li className={hour.server_errors > 0 ? 'warning' : undefined}>
            {hour.calls ? '최근 1시간 요청 ' + count(hour.calls) + '건 / 서버 오류 ' + count(hour.server_errors) + '건' : '최근 1시간 요청 없음'}
          </li>
          <li>기간 내 마지막 PDF 생성 <span className="tabular">{data.last_pdf ? dateTime(data.last_pdf) : '기록 없음'}</span></li>
        </ul>
        <h3 className="admin-panel-title"><IconServer size={18} stroke={1.75} aria-hidden="true" />기간별 요청 처리 현황</h3>
        <p className="admin-panel-lede">선택 기간에 기록한 요청 기준입니다. P95는 요청 100건 중 약 95건이 처리된 시간입니다.</p>
        <dl className="health-summary">
          {summary.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
        </dl>
      </section>
      <Panel icon={IconBolt} title="기능별 응답 시간" lede="처리 시간이 긴 기능부터 표시합니다.">
        <DataTable caption="기능별 응답 시간"
          columns={['기능', { heading: '요청', numeric: true }, { heading: '중앙값', numeric: true }, { heading: 'P95', numeric: true }, { heading: '5xx', numeric: true }]}
          rows={features.map(row => [featureName(row.event), count(row.calls), ms(row.median), ms(row.p95), count(row.server_errors)])} />
      </Panel>
      <Panel icon={IconAlertTriangle} title="최근 오류" lede="4xx는 요청 오류, 5xx는 서버 오류입니다. 최근 20건까지 표시합니다." className="error-log">
        <DataTable caption="최근 오류" empty="선택 기간에 기록된 오류가 없습니다."
          columns={['발생 시각', '계정', '기능', { heading: '응답', numeric: true }]}
          rows={data.errors.map(row => [dateTime(row.recorded_at), row.username || '미확인', featureName(row.event), <b key="s" className={row.status && row.status >= 500 ? 'text-danger' : undefined}>{row.status}</b>])} />
      </Panel>
    </>
  );
}
