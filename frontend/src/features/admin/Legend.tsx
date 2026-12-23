import type { CSSProperties } from 'react';

interface Props {
  items: readonly { label: string; color: string }[];
  /** Hovering a key highlights that series (null when the pointer leaves). */
  onEnter?: (index: number | null) => void;
}

export function Legend({ items, onEnter }: Props) {
  return (
    <ul className="usage-legend">
      {items.map((item, i) => (
        <li key={i} style={{ '--bar': item.color } as CSSProperties}
          onPointerEnter={onEnter && (() => onEnter(i))} onPointerLeave={onEnter && (() => onEnter(null))}>
          {item.label}
        </li>
      ))}
    </ul>
  );
}
