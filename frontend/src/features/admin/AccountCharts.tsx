import { useId, useMemo, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { CHART_COLORS, count, EMPTY_TEXT, OTHER_COLOR, shortDay, smoothPath } from './format';
import { useTip, useTooltip } from './Tooltip';
import type { AdminUsage } from './types';
import { Legend } from './Legend';

export interface AccountSeries {
  id: number | null;
  label: string;
  color: string;
  calls: number;
  /** Calls per day, aligned with `dates` */
  values: number[];
}

export interface AccountModel {
  dates: string[];
  accounts: AccountSeries[];
  /** All accounts per day */
  totals: number[];
}

/** Top-8 accounts plus "기타 / 계정 미확인" per day, sorted by volume; the unknown account goes last. */
export function accountModel(data: AdminUsage): AccountModel {
  const dates = data.daily.map(row => row.day);
  const names = new Map(data.accounts.map(row => [row.id, row.username]));
  const series = new Map<number | null, { label: string; days: Map<string, number>; calls: number }>();
  for (const row of data.account_days) {
    let item = series.get(row.user_id);
    if (!item) {
      item = { label: names.get(row.user_id as number) ?? '기타 / 계정 미확인', days: new Map(), calls: 0 };
      series.set(row.user_id, item);
    }
    item.days.set(row.day, row.calls);
    item.calls += row.calls;
  }
  const accounts = [...series.entries()]
    .sort((a, b) => Number(a[0] === null) - Number(b[0] === null) || b[1].calls - a[1].calls || (a[0] ?? 0) - (b[0] ?? 0))
    .map(([id, item], index) => ({
      id, label: item.label, calls: item.calls,
      color: id === null ? OTHER_COLOR : CHART_COLORS[index],
      values: dates.map(day => item.days.get(day) ?? 0),
    }));
  const totals = dates.map((_, i) => accounts.reduce((sum, line) => sum + line.values[i], 0));
  return { dates, accounts, totals };
}

const WIDTH = 550, HEIGHT = 188, LEFT = 47, RIGHT = 10, TOP = 10, BOTTOM = 152;

interface PlotProps {
  model: AccountModel;
  /** true: stacked daily bars (일별 작업량); false: one line per account (계정별 작업 비교) */
  stacked: boolean;
  highlight: number | null;
  onHighlight: (index: number | null) => void;
}

export function AccountPlot({ model, stacked, highlight, onHighlight }: PlotProps) {
  const { dates, accounts, totals } = model;
  const { show, hide } = useTooltip();
  const tip = useTip();
  const owner = stacked ? 'plot-trend' : 'plot-accounts';
  const gradientId = 'account-area-' + useId().replace(/[^\w-]/g, '');
  const [index, setIndex] = useState(dates.length - 1);

  const geometry = useMemo(() => {
    const peak = Math.max(1, ...(stacked ? totals : accounts.flatMap(a => a.values)));
    const max = Math.ceil(peak / 4) * 4;
    const period = (WIDTH - LEFT - RIGHT) / dates.length;
    const x = (i: number) => LEFT + (i + 0.5) * period;
    const y = (value: number) => BOTTOM - ((BOTTOM - TOP) * value) / max;
    return { max, period, x, y };
  }, [accounts, dates.length, stacked, totals]);
  const { max, period, x, y } = geometry;

  if (!accounts.length) return <p className="usage-empty">{EMPTY_TEXT}</p>;

  const describe = (i: number) => {
    const items = accounts.map(({ label, color, values }) => ({ label, color, value: count(values[i]) + '건' }));
    const title = dates[i] + '  /  총 ' + count(totals[i]) + '건';
    return { title, items };
  };
  const current = describe(index);

  function inspect(next: number, svg: SVGSVGElement) {
    const i = Math.max(0, Math.min(dates.length - 1, next));
    setIndex(i);
    const box = svg.getBoundingClientRect();
    show({ owner, index: i, ...describe(i), x: box.left + (x(i) * box.width) / WIDTH, y: box.top + box.height / 2 });
  }
  function point(e: PointerEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    inspect(Math.floor((((e.clientX - box.left) * WIDTH) / box.width - LEFT) / period), e.currentTarget);
  }
  function onKeyDown(e: KeyboardEvent<SVGSVGElement>) {
    const keys: Record<string, number> = { ArrowLeft: index - 1, ArrowDown: index - 1, ArrowRight: index + 1, ArrowUp: index + 1, Home: 0, End: dates.length - 1 };
    if (Object.hasOwn(keys, e.key)) {
      e.preventDefault();
      inspect(keys[e.key], e.currentTarget);
    }
  }

  // Both account charts follow whichever one is being inspected.
  const cursor = tip?.owner.startsWith('plot-') && tip.index !== undefined ? tip.index : null;
  const fade = (k: number) => (highlight === null ? undefined : { opacity: k === highlight ? 1 : 0.14 });
  const xTicks = dates.length === 7 ? 6 : Math.min(4, dates.length - 1);
  const offsets = dates.map(() => 0);
  const barWidth = Math.min(36, period * 0.74);

  let headline;
  if (stacked) {
    const peakValue = Math.max(...totals);
    headline = <><span>최다 요청 {shortDay(dates[totals.indexOf(peakValue)])}</span><strong>{count(peakValue)}건</strong></>;
  } else {
    const busiest = accounts.reduce((best, item) => (item.calls > best.calls ? item : best));
    headline = <><span>최다 요청</span><strong>{busiest.label} {count(busiest.calls)}건</strong></>;
  }

  return (
    <>
      <div className="chart-meta">
        <div className="chart-headline">{headline}</div>
        <Legend items={accounts} onEnter={onHighlight} />
      </div>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="usage-plot" role="slider" tabIndex={0}
        aria-label={stacked ? '일별 작업량' : '계정별 작업 비교'}
        aria-valuemin={1} aria-valuemax={dates.length} aria-valuenow={index + 1}
        aria-valuetext={[current.title, ...current.items.map(item => item.label + ' ' + item.value)].join(', ')}
        onPointerMove={point} onPointerDown={point}
        onPointerLeave={e => { if (e.pointerType !== 'touch') hide(); }}
        onFocus={e => { if (e.currentTarget.matches(':focus-visible')) inspect(index, e.currentTarget); }}
        onBlur={() => hide(owner)}
        onKeyDown={onKeyDown}
      >
        {[0, 1, 2, 3, 4].map(tick => {
          const value = (max * tick) / 4;
          return (
            <g key={'y' + tick}>
              <line className={tick ? 'grid-line' : 'base-line'} x1={LEFT} x2={WIDTH - RIGHT} y1={y(value)} y2={y(value)} />
              <text x={LEFT - 6} y={y(value) + 4} textAnchor="end">{count(value)}</text>
            </g>
          );
        })}
        {Array.from({ length: xTicks + 1 }, (_, tick) => {
          const i = Math.round((tick * (dates.length - 1)) / (xTicks || 1));
          return (
            <text key={'x' + tick} className={tick !== 0 && tick !== xTicks && tick % 2 ? 'minor-date' : undefined}
              x={x(i)} y={BOTTOM + 24} textAnchor={tick === 0 ? 'start' : tick === xTicks ? 'end' : 'middle'}>
              {shortDay(dates[i])}
            </text>
          );
        })}
        {stacked ? (
          <g className="account-bars">
            {accounts.map(({ values, color }, k) => values.map((calls, day) => {
              if (!calls) return null;
              const rect = (
                <rect key={k + '-' + day} className="account-mark" x={x(day) - barWidth / 2} y={y(offsets[day] + calls)}
                  width={barWidth} height={y(0) - y(calls)} rx={Math.min(3, barWidth / 4)} style={{ fill: color, ...fade(k) }} />
              );
              offsets[day] += calls;
              return rect;
            }))}
          </g>
        ) : accounts.map(({ values, color }, k) => {
          const points = values.map((calls, day): [number, number] => [x(day), y(calls)]);
          const path = smoothPath(points);
          return (
            <g key={k}>
              {k === 0 && points.length > 1 && (
                <>
                  <defs>
                    <linearGradient id={gradientId} x2="0%" y2="100%">
                      <stop offset={0} style={{ stopColor: color, stopOpacity: 0.21 }} />
                      <stop offset={1} style={{ stopColor: color, stopOpacity: 0.015 }} />
                    </linearGradient>
                  </defs>
                  <path className="account-area" pointerEvents="none" fill={`url(#${gradientId})`}
                    d={`${path} L ${x(points.length - 1)} ${BOTTOM} L ${x(0)} ${BOTTOM} Z`} />
                </>
              )}
              <path className="account-mark" d={path} fill="none" pathLength={1} strokeWidth={2.3} strokeLinecap="round" style={{ stroke: color, ...fade(k) }} />
              {dates.length === 1 && <circle className="account-mark" cx={x(0)} cy={y(values[0])} r={3} style={{ fill: color, ...fade(k) }} />}
            </g>
          );
        })}
        <g className="plot-cursor" visibility={cursor === null ? 'hidden' : 'visible'} pointerEvents="none"
          transform={cursor === null ? undefined : `translate(${x(cursor)} 0)`}>
          {stacked
            ? <line className="cursor-band" x1={0} x2={0} y1={TOP} y2={BOTTOM} strokeWidth={period} />
            : <line className="cursor-line" x1={0} x2={0} y1={TOP} y2={BOTTOM} strokeWidth={1.2} strokeDasharray="4 3" />}
          {!stacked && cursor !== null && accounts.map(({ values, color }, k) => (
            <circle key={k} className="cursor-dot" cx={0} cy={y(values[cursor])} r={4.6} style={{ fill: color }} strokeWidth={2} />
          ))}
        </g>
      </svg>
    </>
  );
}

