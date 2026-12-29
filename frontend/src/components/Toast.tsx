import { IconAlertCircle, IconCircleCheck, IconInfoCircle, IconX } from '@tabler/icons-react';
import { useEffect } from 'react';
import { AnimatedCheckmark } from './AnimatedCheckmark';

export interface ToastAction {
  label: string;
  onClick: () => void | Promise<void>;
}

interface ToastProps {
  message: string;
  tone?: 'info' | 'success' | 'error';
  autoClose?: boolean;
  duration?: number;
  action?: ToastAction;
  celebrate?: boolean;
  compact?: boolean;
  onClose: () => void;
}

/** Floating bottom notification/snackbar with optional single action (e.g. Undo). */
export function Toast({ message, tone = 'info', autoClose = true, duration, action, celebrate = false, compact = false, onClose }: ToastProps) {
  const effectiveDuration = duration ?? (action ? 5000 : 3500);

  useEffect(() => {
    if (!message || !autoClose) return;
    const timer = window.setTimeout(onClose, effectiveDuration);
    return () => window.clearTimeout(timer);
  }, [message, autoClose, effectiveDuration, onClose]);

  const Icon = tone === 'error' ? IconAlertCircle : tone === 'success' ? IconCircleCheck : IconInfoCircle;

  const handleAction = () => {
    if (!action) return;
    onClose();
    void action.onClick();
  };

  return (
    <div role="status" aria-live="polite" className={compact ? 'app-toast-wrap app-toast-compact' : 'app-toast-wrap'}>
      {message && (
        <div key={message} className={`app-toast is-${tone}`}>
          {tone === 'success' && celebrate ? (
            <AnimatedCheckmark size={20} tone="success" label="완료" />
          ) : (
            <Icon size={16} stroke={1.75} aria-hidden="true" />
          )}
          <span>{message}</span>
          {action && (
            <button type="button" className="app-toast-action" onClick={handleAction}>
              {action.label}
            </button>
          )}
          <button
            type="button"
            className="btn btn-quiet btn-sm btn-icon app-toast-close"
            aria-label="알림 닫기"
            onClick={onClose}
          >
            <IconX size={14} stroke={1.75} aria-hidden="true" />
          </button>
          {autoClose && (
            <span
              className="app-toast-timer"
              aria-hidden="true"
              style={{ animationDuration: `${effectiveDuration}ms` }}
            />
          )}
        </div>
      )}
    </div>
  );
}
