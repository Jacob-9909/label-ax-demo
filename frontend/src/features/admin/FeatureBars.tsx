import { count, EMPTY_TEXT, featureName } from './format';
import { Legend } from './Legend';
import { useTooltip } from './Tooltip';
import type { FeatureUsage } from './types';

const SERIES = [
  { key: 'succeeded', label: '성공', color: 'var(--chart-1)' },
  { key: 'other', label: '기타 응답', color: 'var(--color-line-strong)' },
  { key: 'failed', label: '오류', color: 'var(--color-danger)' },
] as const;

/** Horizontal stacked bars: requests per feature split into success / other / error. */
export function FeatureBars({ features }: { features: FeatureUsage[] }) {
  const { show, hide } = useTooltip();
  if (!features.length) return <p className="usage-empty">{EMPTY_TEXT}</p>;

  const rows = [...features]
    .map(row => ({
      id: row.event + ':' + (row.target ?? ''),
      label: featureName(row.event, row.target),
      total: row.calls,
      values: { succeeded: row.succeeded, failed: row.failed, other: Math.max(0, row.calls - row.failed - row.succeeded) },
    }))
    .sort((a, b) => b.total - a.total);
  const peak = Math.max(1, ...rows.map(row => row.total));
  const ticks = peak % 2 ? [0, peak] : [0, peak / 2, peak];

  return (
    <>
      <Legend items={SERIES} />
      <ul className="usage-bars">
        {rows.map(row => {
          const owner = 'feature-' + row.id;
          const open = (li: HTMLLIElement) => {
            const box = li.querySelector('.usage-track')!.getBoundingClientRect();
            show({
              owner, title: row.label, x: box.left + box.width / 2, y: box.top,
              items: SERIES.map(s => ({ label: s.label, color: s.color, value: count(row.values[s.key]) + '건' })),
            });
          };
          return (
            <li key={row.id} tabIndex={0}
              onPointerEnter={e => open(e.currentTarget)} onFocus={e => open(e.currentTarget)}
              onPointerLeave={() => hide(owner)} onBlur={() => hide(owner)}>
              <span>{row.label}</span>
              <div className="usage-track" role="img" aria-label={SERIES.map(s => s.label + ' ' + count(row.values[s.key]) + '건').join(', ')}>
                {SERIES.map(s => row.values[s.key] > 0 && (
                  <span key={s.key} style={{ flexBasis: (row.values[s.key] / peak) * 100 + '%', background: s.color }} />
                ))}
              </div>
              <strong>{count(row.total)}건</strong>
            </li>
          );
        })}
        {peak > 1 && (
          <li className="usage-bar-scale" aria-hidden="true">
            <span />
            <div>{ticks.map(value => <span key={value}>{count(value)}</span>)}</div>
          </li>
        )}
      </ul>
    </>
  );
}
