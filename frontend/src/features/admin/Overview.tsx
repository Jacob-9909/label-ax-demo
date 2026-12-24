import { IconChartBar, IconChartDonut, IconChartLine, IconHistory } from '@tabler/icons-react';
import { useMemo, useState, type ReactNode } from 'react';
import { accountModel, AccountPlot } from './AccountCharts';
import { DataTable } from './DataTable';
import { FeatureBars } from './FeatureBars';
import { count, dateTime, featureName } from './format';
import { Panel } from './Panel';
import { RecentPies } from './RecentPies';
import type { AdminUsage } from './types';

function Numbers({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="disclosure admin-numbers">
      <summary>{label}</summary>
      {children}
    </details>
  );
}

interface Props {
  data: AdminUsage;
  /** Selected account id, '' for all */
  account: string;
  onAccount: (id: string) => void;
}

export function Overview({ data, account, onAccount }: Props) {
  const model = useMemo(() => accountModel(data), [data]);
  const [highlight, setHighlight] = useState<number | null>(null);
  const num = (heading: string) => ({ heading, numeric: true });

  return (
    <>
      <Panel icon={IconChartLine} title="계정별 작업 비교" lede="일별 요청 추이 (상위 8개 계정과 기타)">
        <div className="usage-chart">
          <AccountPlot model={model} stacked={false} highlight={highlight} onHighlight={setHighlight} />
        </div>
        <Numbers label="계정별 수치 보기">
          <DataTable caption="계정별 작업 비교" className="usage-users"
            columns={['계정', num('가져오기 / 열 분석'), num('템플릿'), num('PDF 생성'), num('발주량 예측'), num('전체 요청'), num('오류'), '마지막 작업']}
            rows={data.users.map(row => [
              <button key="u" type="button" className="link-button" aria-pressed={String(row.id) === account}
                onClick={() => onAccount(String(row.id))}>{row.username}</button>,
              count(row.imports), count(row.template_actions), count(row.pdfs), count(row.forecasts),
              count(row.calls), count(row.failed), dateTime(row.last_at),
            ])} />
        </Numbers>
      </Panel>
      <Panel icon={IconChartBar} title="일별 작업량" lede="계정별 누적 요청">
        <div className="usage-chart">
          <AccountPlot model={model} stacked highlight={highlight} onHighlight={setHighlight} />
        </div>
        <Numbers label="일별 수치 보기">
          <DataTable caption="일별 요청 건수"
            columns={['날짜', ...model.accounts.map(item => num(item.label)), num('전체')]}
            rows={model.dates.map((day, i) => [day, ...model.accounts.map(line => count(line.values[i])), count(model.totals[i])])} />
        </Numbers>
      </Panel>
      <Panel icon={IconChartDonut} title="기능별 사용량" lede="요청 처리 결과">
        <div className="usage-chart" role="group" aria-label="기능별 사용량 차트">
          <FeatureBars features={data.features} />
        </div>
        <Numbers label="기능별 수치 보기">
          <DataTable caption="기능별 사용량" columns={['기능', num('요청'), num('성공'), num('오류')]}
            rows={data.features.map(row => [featureName(row.event, row.target), count(row.calls), count(row.succeeded), count(row.failed)])} />
        </Numbers>
      </Panel>
      <Panel icon={IconHistory} title="최근 작업" lede="작업 유형별 요청 비중">
        <RecentPies rows={data.recent_mix} />
        <Numbers label="최근 작업 기록 보기">
          <DataTable caption="선택 기간의 최근 작업" columns={['시간', '계정', '작업', num('응답'), num('소요')]}
            rows={data.recent.map(row => [
              dateTime(row.recorded_at), row.username ?? '미확인', featureName(row.event),
              row.status ?? '미기록', row.duration_ms == null ? '–' : count(row.duration_ms) + ' ms',
            ])} />
        </Numbers>
      </Panel>
    </>
  );
}
