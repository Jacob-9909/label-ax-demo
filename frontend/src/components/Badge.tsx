import type { ReactNode } from 'react';

/** Cap notification counts at 99+ for compact icon badges. */
export function formatBadgeCount(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return '';
  return count > 99 ? '99+' : String(Math.floor(count));
}

export function CountBadge({ count, label, children }: { count: number; label?: string; children: ReactNode }) {
  const text = formatBadgeCount(count);
  return (
    <span className="icon-badge-wrap">
      {children}
      {text && (
        <span className="icon-badge-count" aria-label={label ?? `알림 ${text}건`}>
          {text}
        </span>
      )}
    </span>
  );
}

export function DotBadge({ show, label, children }: { show: boolean; label?: string; children: ReactNode }) {
  return (
    <span className="icon-badge-wrap">
      {children}
      {show && <span className="icon-badge-dot" aria-label={label ?? '새 소식 있음'} />}
    </span>
  );
}

export type StatusBadgeTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'accent';

const TONE_CLASS: Record<StatusBadgeTone, string> = {
  success: 'badge badge-success',
  warning: 'badge badge-warning',
  danger: 'badge badge-danger',
  info: 'badge badge-info',
  accent: 'badge badge-accent',
  neutral: 'badge',
};

export function StatusBadge({ tone = 'neutral', children, className }: { tone?: StatusBadgeTone; children: ReactNode; className?: string }) {
  return <span className={className ? `${TONE_CLASS[tone]} ${className}` : TONE_CLASS[tone]}>{children}</span>;
}
