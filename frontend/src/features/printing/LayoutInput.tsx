import { useEffect, useRef, useState } from 'react';

interface Props {
  id: string;
  label: string;
  unit: string;
  value: number;
  min: number;
  max: number;
  step: number;
  /** Called when the value is committed (Enter, blur or the spinner), like the native change event. Return false to show `value` again. */
  onCommit: (value: string) => Promise<boolean> | boolean;
}

/** A number field that saves on commit rather than on every keystroke. */
export function LayoutInput({ id, label, unit, value, min, max, step, onCommit }: Props) {
  const ref = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(String(value));
  const commit = useRef(onCommit);
  commit.current = onCommit;
  const saved = useRef(value);
  saved.current = value;

  useEffect(() => { setText(String(value)); }, [value]);

  useEffect(() => {
    const input = ref.current!;
    const onChange = async () => {
      if (!await commit.current(input.value)) setText(String(saved.current));
    };
    input.addEventListener('change', onChange);
    return () => input.removeEventListener('change', onChange);
  }, []);

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="unit-input">
        <input ref={ref} id={id} type="number" min={min} max={max} step={step} value={text} onChange={e => setText(e.target.value)} />
        <span aria-hidden="true">{unit}</span>
      </div>
    </div>
  );
}
