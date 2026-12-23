import { IconAlertCircle, IconInfoCircle } from '@tabler/icons-react';
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';

interface Request {
  text: string;
  ask: boolean;
  title: string;
  confirmLabel: string;
  danger: boolean;
  resolve: (confirmed: boolean) => void;
}

export interface NoticeOptions {
  title?: string;
  confirmLabel?: string;
  danger?: boolean;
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

/** One modal dialog for the whole app, replacing window.alert/confirm with the app's own styling. */
export function DialogProvider({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const [request, setRequest] = useState<Request | null>(null);
  const current = useRef<Request | null>(null);

  const open = useCallback((text: string, ask: boolean, options: NoticeOptions = {}) => new Promise<boolean>(resolve => {
    current.current?.resolve(false);
    const next: Request = {
      text, ask, resolve,
      title: options.title ?? (ask ? '작업 확인' : '안내'),
      confirmLabel: options.confirmLabel ?? '확인',
      danger: options.danger ?? false,
    };
    current.current = next;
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
    finished?.resolve(ref.current?.returnValue === 'confirm');
  };

  const Icon = request?.ask ? IconAlertCircle : IconInfoCircle;
  return (
    <DialogContext value={api.current}>
      {children}
      <dialog ref={ref} className="dialog" aria-labelledby="dialog-title" aria-describedby="dialog-message" onClose={onClose}>
        <form method="dialog" className="dialog-content">
          <div className="dialog-heading">
            <Icon size={20} stroke={1.75} aria-hidden="true" />
            <h2 id="dialog-title">{request?.title}</h2>
          </div>
          <p id="dialog-message" className="dialog-message">{request?.text}</p>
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
