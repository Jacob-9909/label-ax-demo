import { useRef, useState, type KeyboardEvent } from 'react';
import { count } from './format';
import type { CalendarDay } from './types';

/**
 * A year of daily label volume as a week-column heatmap (Monday on top).
 * One cell is in the tab order; arrow keys move by day (up/down) and week (left/right).
 */
export function LabelCalendar({ days }: { days: CalendarDay[] }) {
  const last = days.length - 1;
  const [active, setActive] = useState(last);
  const [caption, setCaption] = useState<string | null>(null);
  const cells = useRef<(HTMLButtonElement | null)[]>([]);
  if (!days.length) return null;

  const max = Math.max(...days.map(row => row.labels));
  const bestDay = days.find(row => row.labels === max)!;
  const summary = max ? '최다 생성일 ' + bestDay.day + '   ' + count(max) + '장' : '생성된 라벨이 없습니다.';
  const dayOffset = (new Date(days[0].day).getUTCDay() + 6) % 7;

  const levels = [];
  for (let level = 0; level <= 4; level++) {
    const lower = Math.floor((max * (level - 1)) / 4) + 1;
    const upper = Math.floor((max * level) / 4);
    if (level && lower > upper) continue;
    const range = lower === upper ? count(lower) : count(lower) + '~' + count(upper);
    levels.push({ level, text: level ? range + '장' : '0장' });
  }

  const months: { label: string; column: number }[] = [];
  let month: string | undefined;
  days.forEach((row, index) => {
    const day = dayOffset + index;
    const current = row.day.slice(0, 7);
    if (month !== current && (index === 0 || day % 7 === 0)) {
      month = current;
      months.push({ label: Number(current.slice(-2)) + '월', column: Math.floor(day / 7) + 2 });
    }
  });

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const moves: Record<string, number> = { ArrowUp: active - 1, ArrowDown: active + 1, ArrowLeft: active - 7, ArrowRight: active + 7, Home: 0, End: last };
    if (!Object.hasOwn(moves, e.key)) return;
    e.preventDefault();
    const next = Math.max(0, Math.min(last, moves[e.key]));
    setActive(next);
    cells.current[next]?.focus();
  }

  return (
    <>
      <p className="admin-panel-lede chart-caption">{caption ?? summary}</p>
      <div className="label-calendar-scroll">
        <div className="label-calendar" role="group" aria-label="날짜별 라벨 생성량" onKeyDown={onKeyDown}>
          {months.map(m => <span key={m.column} aria-hidden="true" style={{ gridArea: '1 / ' + m.column }}>{m.label}</span>)}
          {['월', '수', '금'].map((label, i) => <span key={label} aria-hidden="true" style={{ gridArea: 2 + i * 2 + ' / 1' }}>{label}</span>)}
          {days.map((row, index) => {
            const day = dayOffset + index;
            const description = row.day + '  라벨 ' + count(row.labels) + '장';
            return (
              <button key={row.day} type="button" ref={el => { cells.current[index] = el; }}
                tabIndex={index === active ? 0 : -1} aria-label={description}
                className={index === last ? 'calendar-today' : undefined}
                data-level={row.labels ? Math.ceil((row.labels / max) * 4) : 0}
                style={{ gridArea: (day % 7) + 2 + ' / ' + (Math.floor(day / 7) + 2) }}
                onPointerEnter={() => setCaption(description)} onClick={() => setCaption(description)}
                onFocus={() => { setActive(index); setCaption(description); }}
                onPointerLeave={() => setCaption(null)} onBlur={() => setCaption(null)} />
            );
          })}
        </div>
      </div>
      <div className="calendar-foot">
        <small className="tabular">{days[0].day} ~ {days[last].day}</small>
        <div className="calendar-key" role="group" aria-label="색상별 생성량 범위">
          {levels.map(({ level, text }) => (
            <span key={level}><i data-level={level} aria-hidden="true" />{text}</span>
          ))}
        </div>
      </div>
    </>
  );
}
