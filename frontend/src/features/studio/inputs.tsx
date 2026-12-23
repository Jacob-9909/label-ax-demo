/** Inspector controls. */
import { IconAlignCenter, IconAlignLeft, IconAlignRight } from '@tabler/icons-react';
import { useEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import type { Align } from '@/lib/types';

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  value: string | number;
  /** Every keystroke (the DOM input event). */
  onLive?: (value: string, input: HTMLInputElement) => void;
  /** The DOM change event: Enter, blur or a step key. */
  onCommit?: (value: string) => void;
};

/**
 * An input that keeps exactly what the user types until the change is committed, even when the
 * stored value is normalised (1.0 for 1) or derived from several cells.
 */
export function DraftInput({ value, onLive, onCommit, onBlur, ...rest }: InputProps) {
  const ref = useRef<HTMLInputElement>(null);
  const [text, setText] = useState<string | null>(null);
  const commit = useRef(onCommit);
  commit.current = onCommit;
  useEffect(() => {
    const input = ref.current!;
    const onChange = () => { commit.current?.(input.value); setText(null); };
    input.addEventListener('change', onChange);
    return () => input.removeEventListener('change', onChange);
  }, []);
  return (
    <input ref={ref} {...rest} value={text ?? String(value ?? '')}
      onChange={e => { setText(e.target.value); onLive?.(e.target.value, e.target); }}
      onBlur={e => { setText(null); onBlur?.(e); }} />
  );
}

/** Label, number input and unit in one bordered box. */
export function NumField({ label, unit, id, ...input }: InputProps & { label: ReactNode; unit: string }) {
  return (
    <label className="num-field" htmlFor={id}>
      <span>{label}</span>
      <DraftInput id={id} type="number" step="0.1" {...input} />
      <em>{unit}</em>
    </label>
  );
}

const ALIGNS: [Align, typeof IconAlignLeft, string][] = [['left', IconAlignLeft, '왼쪽'], ['center', IconAlignCenter, '가운데'], ['right', IconAlignRight, '오른쪽']];

export function AlignControl({ name, value, disabled = false, onChange, attrs }: {
  name: string; value: Align | null; disabled?: boolean; onChange: (align: Align) => void; attrs?: Record<`data-${string}`, string>;
}) {
  return (
    <div className="segmented icons" role="radiogroup" aria-label="정렬">
      {ALIGNS.map(([align, Icon, title]) => (
        <label key={align} title={`${title} 정렬`}>
          <input type="radio" name={name} value={align} checked={value === align} disabled={disabled} onChange={() => onChange(align)} {...attrs} />
          <Icon size={16} stroke={1.75} aria-hidden="true" /><span className="sr-only">{title}</span>
        </label>
      ))}
    </div>
  );
}
