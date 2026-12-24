import { IconCheck } from '@tabler/icons-react';
import { useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';

export interface SelectableCardOption<T extends string> {
  value: T;
  title: string;
  description?: string;
  icon?: ReactNode;
  badge?: string;
}

interface SelectableCardGroupProps<T extends string> {
  ariaLabel: string;
  value: T;
  onChange: (value: T) => void;
  options: SelectableCardOption<T>[];
  columns?: number;
  className?: string;
}

/** Accessible radio card group with 2px blue border, soft fill and top-right check mark. */
export function SelectableCardGroup<T extends string>({
  ariaLabel,
  value,
  onChange,
  options,
  columns,
  className,
}: SelectableCardGroupProps<T>) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = Math.max(0, options.findIndex(option => option.value === value));
    const moves: Record<string, number> = {
      ArrowRight: current + 1,
      ArrowDown: current + 1,
      ArrowLeft: current - 1,
      ArrowUp: current - 1,
      Home: 0,
      End: options.length - 1,
    };
    if (!Object.hasOwn(moves, event.key) || !options.length) return;
    event.preventDefault();
    const nextIndex = (moves[event.key] + options.length) % options.length;
    onChange(options[nextIndex].value);
    buttons.current[nextIndex]?.focus();
  };

  const style: CSSProperties | undefined = columns
    ? { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }
    : undefined;

  return (
    <div
      className={className ? `selectable-card-group ${className}` : 'selectable-card-group'}
      role="radiogroup"
      aria-label={ariaLabel}
      style={style}
      onKeyDown={onKeyDown}
    >
      {options.map((option, index) => {
        const selected = option.value === value;
        const focusable = selected || (!options.some(item => item.value === value) && index === 0);
        return (
          <button
            key={option.value}
            ref={el => { buttons.current[index] = el; }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={focusable ? 0 : -1}
            className="selectable-card"
            onClick={() => onChange(option.value)}
          >
            <span className="selectable-card-head">
              {option.icon}
              <span>{option.title}</span>
              {option.badge && <span className="badge badge-info">{option.badge}</span>}
            </span>
            {option.description && <span className="selectable-card-desc">{option.description}</span>}
            <span className="selectable-card-check" aria-hidden="true">
              {selected && <IconCheck size={14} stroke={2.8} />}
            </span>
          </button>
        );
      })}
    </div>
  );
}
