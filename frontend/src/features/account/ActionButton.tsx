import { useState, type ComponentProps } from 'react';

type Props = Omit<ComponentProps<'button'>, 'onClick'> & {
  /** Runs on click; the button stays disabled until it settles. */
  action: () => Promise<void>;
};

/** A button that disables itself while its action runs, as the legacy run(button, action) did. */
export function ActionButton({ action, disabled, children, className = 'btn btn-sm', ...rest }: Props) {
  const [pending, setPending] = useState(false);
  const click = async () => {
    setPending(true);
    try { await action(); } finally { setPending(false); }
  };
  return (
    <button type="button" {...rest} className={className} disabled={disabled || pending} aria-busy={pending || undefined} onClick={click}>
      {children}
    </button>
  );
}
