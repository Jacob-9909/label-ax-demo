import { IconAlertTriangle, IconX } from '@tabler/icons-react';
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface DangerZoneModalProps {
  open: boolean;
  title: string;
  description: string;
  impact: string[];
  confirmText: string;
  confirmLabel?: string;
  busy?: boolean;
  error?: string;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
}

/** High-risk alert dialog that blocks backdrop close and requires exact text confirmation. */
export function DangerZoneModal({
  open,
  title,
  description,
  impact,
  confirmText,
  confirmLabel = '영구 초기화',
  busy = false,
  error = '',
  onClose,
  onConfirm,
}: DangerZoneModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const [typed, setTyped] = useState('');
  const id = useId();
  const matched = typed.trim() === confirmText;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      prevFocusRef.current = document.activeElement as HTMLElement | null;
      setTyped('');
      dialog.showModal();
      inputRef.current?.focus({ preventScroll: true });
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleClose = () => {
    setTyped('');
    onClose();
    const prev = prevFocusRef.current;
    prevFocusRef.current = null;
    if (prev?.isConnected) requestAnimationFrame(() => prev.focus({ preventScroll: true }));
  };

  const trapFocus = (event: KeyboardEvent<HTMLDialogElement>) => {
    if (event.key !== 'Tab' || !ref.current) return;
    const nodes = Array.from(ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(el => el.offsetParent !== null);
    if (!nodes.length) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!matched || busy) return;
    void onConfirm();
  };

  return (
    <dialog
      ref={ref}
      className="dialog"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-desc`}
      onClose={handleClose}
      onKeyDown={trapFocus}
      onCancel={event => { if (busy) event.preventDefault(); }}
    >
      <form className="dialog-content" onSubmit={submit}>
        <button
          type="button"
          className="btn btn-quiet btn-icon dialog-close"
          aria-label="닫기"
          disabled={busy}
          onClick={() => ref.current?.close()}
        >
          <IconX size={16} stroke={1.75} aria-hidden="true" />
        </button>
        <div className="dialog-heading">
          <span className="dialog-heading-icon is-danger" aria-hidden="true">
            <IconAlertTriangle size={20} stroke={1.75} />
          </span>
          <h2 id={`${id}-title`}>{title}</h2>
        </div>
        <p id={`${id}-desc`} className="dialog-message">{description}</p>
        {impact.length > 0 && (
          <ul className="dialog-impact">
            {impact.map(line => <li key={line}>{line}</li>)}
          </ul>
        )}
        <label className="field danger-confirm-field">
          <span className="field-label">
            확인을 위해 <code>{confirmText}</code> 을(를) 입력하세요
          </span>
          <input
            ref={inputRef}
            className="input"
            value={typed}
            autoComplete="off"
            spellCheck={false}
            disabled={busy}
            placeholder={confirmText}
            onChange={e => setTyped(e.target.value)}
          />
        </label>
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="btn" disabled={busy} onClick={() => ref.current?.close()}>
            취소
          </button>
          <button type="submit" className="btn btn-danger" disabled={!matched || busy}>
            {busy && <span className="spinner" aria-hidden="true" />}
            {confirmLabel}
          </button>
        </div>
      </form>
    </dialog>
  );
}
