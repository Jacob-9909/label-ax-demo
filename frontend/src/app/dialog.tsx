import { IconAlertTriangle, IconInfoCircle, IconX } from '@tabler/icons-react';
import { createContext, useCallback, useContext, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { AnimatedCheckmark } from '@/components/AnimatedCheckmark';

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

interface Request {
  text: string;
  ask: boolean;
  title: string;
  confirmLabel: string;
  danger: boolean;
  alert: boolean;
  celebrate: boolean;
  impact: string[];
  resolve: (confirmed: boolean) => void;
}

export interface NoticeOptions {
  title?: string;
  confirmLabel?: string;
  danger?: boolean;
  alert?: boolean;
  celebrate?: boolean;
  impact?: string[];
}

interface DialogApi {
  /** Show a message with one button. Resolves when closed. */
  notice: (text: string, options?: NoticeOptions) => Promise<void>;
  /** Ask a yes/no question. Resolves true when the user confirms. */
  confirm: (text: string, options?: NoticeOptions) => Promise<boolean>;
  /** True while a dialog is open; workspace navigation waits for it. */
  isOpen: () => boolean;
}

const DialogContext = createContext<DialogApi | null>(null);

/** One modal/alert dialog for the whole app, replacing window.alert/confirm with accessible focus management. */
export function DialogProvider({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const [request, setRequest] = useState<Request | null>(null);
  const current = useRef<Request | null>(null);

  const open = useCallback((text: string, ask: boolean, options: NoticeOptions = {}) => new Promise<boolean>(resolve => {
    current.current?.resolve(false);
    const next: Request = {
      text,
      ask,
      resolve,
      title: options.title ?? (ask ? '작업 확인' : '안내'),
      confirmLabel: options.confirmLabel ?? '확인',
      danger: options.danger ?? false,
      alert: options.alert ?? false,
      celebrate: options.celebrate ?? false,
      impact: options.impact ?? [],
    };
    current.current = next;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    setRequest(next);
    requestAnimationFrame(() => {
      const dialog = ref.current;
      if (!dialog) return;
      dialog.returnValue = '';
      if (!dialog.open) dialog.showModal();
      confirmRef.current?.focus({ preventScroll: true });
    });
  }), []);

  const api = useRef<DialogApi>({
    notice: async (text, options) => { await open(text, false, options); },
    confirm: (text, options) => open(text, true, options),
    isOpen: () => !!ref.current?.open,
  });

  const onClose = () => {
    const finished = current.current;
    current.current = null;
    const confirmed = ref.current?.returnValue === 'confirm';
    const prev = previousFocusRef.current;
    previousFocusRef.current = null;
    finished?.resolve(confirmed);
    if (prev?.isConnected) requestAnimationFrame(() => prev.focus({ preventScroll: true }));
  };

  const isAlert = Boolean(request?.danger || request?.alert);

  const onKeyDown = (event: KeyboardEvent<HTMLDialogElement>) => {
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

  const onBackdropClick = (event: React.MouseEvent<HTMLDialogElement>) => {
    if (event.target === ref.current && !isAlert) {
      ref.current?.close('cancel');
    }
  };

  const Icon = isAlert ? IconAlertTriangle : IconInfoCircle;
  return (
    <DialogContext value={api.current}>
      {children}
      <dialog
        ref={ref}
        className="dialog"
        role={isAlert ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-labelledby="dialog-title"
        aria-describedby="dialog-message"
        onClose={onClose}
        onKeyDown={onKeyDown}
        onClick={onBackdropClick}
      >
        <form method="dialog" className="dialog-content">
          <button
            type="button"
            className="btn btn-quiet btn-icon dialog-close"
            aria-label="닫기"
            onClick={() => ref.current?.close('cancel')}
          >
            <IconX size={16} stroke={1.75} aria-hidden="true" />
          </button>
          <div className="dialog-heading">
            {request?.celebrate ? (
              <AnimatedCheckmark size={28} tone="success" label="완료" />
            ) : (
              <span className={isAlert ? 'dialog-heading-icon is-danger' : 'dialog-heading-icon'} aria-hidden="true">
                <Icon size={20} stroke={1.75} />
              </span>
            )}
            <h2 id="dialog-title">{request?.title}</h2>
          </div>
          <p id="dialog-message" className="dialog-message">{request?.text}</p>
          {!!request?.impact.length && (
            <ul className="dialog-impact">
              {request.impact.map(line => <li key={line}>{line}</li>)}
            </ul>
          )}
          <div className="dialog-actions">
            {request?.ask && <button className="btn" id="dialog-cancel" value="cancel">취소</button>}
            <button ref={confirmRef} className={request?.danger ? 'btn btn-danger' : 'btn btn-primary'} id="dialog-confirm" value="confirm">
              {request?.confirmLabel} <kbd>Enter</kbd>
            </button>
          </div>
        </form>
      </dialog>
    </DialogContext>
  );
}

export function useDialog() {
  const value = useContext(DialogContext);
  if (!value) throw Error('useDialog must be used inside DialogProvider');
  return value;
}
