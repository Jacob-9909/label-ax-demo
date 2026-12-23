import type { CSSProperties } from 'react';
import { CHART_COLORS, count, featureName, OTHER_COLOR } from './format';
import { useTip, useTooltip, type TipItem } from './Tooltip';
import type { RecentMix } from './types';

interface Slice { label: string; color: string; week: number; month: number }
type PeriodKey = 'week' | 'month';

const OWNER = 'pies';

/** Two donuts (last 7 / 30 days) of the top five work types plus "기타 작업". */
export function RecentPies({ rows }: { rows: RecentMix[] }) {
  const { show, hide } = useTooltip();
  const tip = useTip();
  const featured: Slice[] = rows.slice(0, 5).map((row, i) => ({ label: featureName(row.event), color: CHART_COLORS[i], week: row.week, month: row.month }));
  if (rows.length > 5) {
    const rest = rows.slice(5);
    featured.push({
      label: '기타 작업', color: OTHER_COLOR,
      week: rest.reduce((sum, row) => sum + row.week, 0),
      month: rest.reduce((sum, row) => sum + row.month, 0),
    });
  }
  const periods = ([['week', '최근 7일'], ['month', '최근 30일']] as const).map(([key, title]) => ({
    key: key as PeriodKey, title, total: featured.reduce((sum, row) => sum + row[key], 0),
  }));
  const compare = (item: Slice): TipItem[] => periods.map(({ key, title, total }) => ({
    label: title, color: item.color,
    value: count(item[key]) + '건' + (total ? ' (' + ((item[key] / total) * 100).toFixed(1) + '%)' : ''),
  }));
  const highlight = (i: number, x: number, y: number) => show({ owner: OWNER, index: i, title: featured[i].label, items: compare(featured[i]), x, y });
  const active = tip?.owner === OWNER ? tip.index ?? null : null;
  const part = (i: number) => (active === i ? 'active' : undefined);

  return (
    <div className={'usage-pies' + (active !== null ? ' comparing' : '')}>
      {periods.map(({ key, title, total }) => {
        let start = 0;
        const top = featured.reduce<Slice | null>((best, item) => (!best || item[key] > best[key] ? item : best), null);
        return (
          <section key={key}>
            <h4>{title}</h4>
            <div className="usage-pie">
              <svg viewBox="0 0 120 120" aria-hidden="true">
                <circle className="pie-track" cx={60} cy={60} r={47} fill="none" strokeWidth={17} pathLength={100} />
                {featured.map((item, i) => {
                  if (!item[key]) return null;
                  const share = (item[key] / total) * 100;
                  const offset = -start;
                  start += share;
                  return (
                    <circle key={i} data-part={i} className={part(i)} cx={60} cy={60} r={47} fill="none" strokeWidth={17} pathLength={100}
                      style={{ stroke: item.color }}
                      strokeDasharray={(share === 100 ? 100 : share - Math.min(1.1, share / 4)) + ' 100'} strokeDashoffset={offset}
                      onPointerEnter={e => highlight(i, e.clientX, e.clientY)} onPointerDown={e => highlight(i, e.clientX, e.clientY)}
                      onPointerLeave={e => { if (e.pointerType !== 'touch') hide(); }} />
                  );
                })}
              </svg>
              <strong><span>{count(total)}건</span><small>전체 요청</small></strong>
            </div>
            <div className="usage-pie-caption">
              {total && top
                ? <><span>{top.label}</span><b>{((100 * top[key]) / total).toFixed(1)}%</b></>
                : <span>기록 없음</span>}
            </div>
          </section>
        );
      })}
      <ul className="usage-legend">
        {featured.map((item, i) => {
          const open = (li: HTMLLIElement) => { const box = li.getBoundingClientRect(); highlight(i, box.right, box.top); };
          return (
            <li key={i} tabIndex={0} data-part={i} className={part(i)} style={{ '--bar': item.color } as CSSProperties}
              onPointerEnter={e => open(e.currentTarget)} onFocus={e => open(e.currentTarget)}
              onPointerLeave={() => hide(OWNER)} onBlur={() => hide(OWNER)}>
              {item.label}
              <span className="sr-only">{compare(item).map(row => row.label + ' ' + row.value).join(', ')}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
