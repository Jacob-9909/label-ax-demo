import { IconCalendarTime, IconChartHistogram, IconTrophy } from '@tabler/icons-react';
import { useState, type CSSProperties } from 'react';
import { count } from './format';
import { LabelCalendar } from './LabelCalendar';
import { Panel } from './Panel';
import type { AdminUsage, HourlyUsage } from './types';

function WeekdayPanel({ hourly }: { hourly: HourlyUsage[] }) {
  const weekdays = Array.from('월화수목금토일', day => ({ day, calls: 0, peak: null as HourlyUsage | null }));
  for (const row of hourly) {
    const weekday = weekdays[row.weekday - 1];
    weekday.calls += row.calls;
    if (!weekday.peak || row.calls > weekday.peak.calls || (row.calls === weekday.peak.calls && row.hour < weekday.peak.hour)) weekday.peak = row;
  }
  const peak = Math.max(...weekdays.map(row => row.calls));
  const best = weekdays.find(row => row.calls === peak)!;
  const summary = peak ? '최다 요청 ' + best.day + '요일 ' + count(peak) + '건' : '선택 기간에 기록된 요청이 없습니다.';
  const [caption, setCaption] = useState<string | null>(null);

  return (
    <Panel icon={IconCalendarTime} title="요일별 작업량" lede={<span className="chart-caption">{caption ?? summary}</span>}>
      <div className="weekday-chart" role="group" aria-label="요일별 요청 건수">
        {weekdays.map(row => {
          const description = row.day + '요일 ' + count(row.calls) + '건' + (row.peak ? ' / 집중 시간 ' + row.peak.hour + '시~' + (row.peak.hour + 1) + '시' : '');
          return (
            <button key={row.day} type="button" aria-label={description}
              className={row.calls === peak && peak ? 'peak-day' : undefined}
              style={{ '--volume': (100 * row.calls) / (peak || 1) + '%' } as CSSProperties}
              onPointerEnter={() => setCaption(description)} onClick={() => setCaption(description)} onFocus={() => setCaption(description)}
              onPointerLeave={() => setCaption(null)} onBlur={() => setCaption(null)}>
              <span className="weekday-count">{count(row.calls)}</span>
              <i aria-hidden="true" />
              <span>{row.day}</span>
            </button>
          );
        })}
      </div>
    </Panel>
  );
}

function templateName(row: AdminUsage['template_usage'][number]) {
  if (row.name) return row.vendor + ' / ' + row.name + ' #' + row.template_key;
  return ({ default: '기본 라벨', custom: '개별 설정' } as Record<string, string>)[row.template_key] || '템플릿 #' + row.template_key;
}

function TemplateRankPanel({ data }: { data: AdminUsage }) {
  const rows = data.template_usage;
  const note = data.untracked_labels ? '템플릿 기록 없음 ' + count(data.untracked_labels) + '장'
    : data.labels ? '저장된 템플릿 이름은 현재 기준입니다.' : '생성된 라벨이 없습니다.';
  return (
    <Panel icon={IconTrophy} title="템플릿별 라벨 생성량" lede="PDF에 포함된 장수 기준 상위 10개">
      {rows.length > 0 && (
        <ol className="template-rank">
          {rows.map((row, index) => {
            const name = templateName(row);
            return (
              <li key={row.template_key}>
                <span className="template-position">{count(index + 1)}</span>
                <span>{name}</span>
                <progress max={rows[0].labels} value={row.labels} aria-label={name} />
                <b>{count(row.labels)}장</b>
              </li>
            );
          })}
        </ol>
      )}
      <p className="admin-note">{note}</p>
    </Panel>
  );
}

export function Workload({ data }: { data: AdminUsage }) {
  const days = data.label_calendar;
  const max = days.length ? Math.max(...days.map(row => row.labels)) : 0;
  const bestDay = max ? days.find(row => row.labels === max) : undefined;
  const summary = bestDay ? '최다 생성일 ' + bestDay.day + ' ' + count(max) + '장' : '생성된 라벨이 없습니다.';
  const [calendarCaption, setCalendarCaption] = useState<string | null>(null);

  return (
    <>
      <WeekdayPanel hourly={data.hourly} />
      <TemplateRankPanel data={data} />
      <Panel icon={IconChartHistogram} title={<>일별 라벨 생성량 <small>최근 1년</small></>}
        lede={days.length ? <span className="chart-caption">{calendarCaption ?? summary}</span> : undefined} full>
        <LabelCalendar days={days} onCaption={setCalendarCaption} />
      </Panel>
    </>
  );
}
