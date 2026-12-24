interface LivePulseBadgeProps {
  variant: 'live' | 'connected';
  label?: string;
  className?: string;
}

/** Pulsing status indicator for live broadcasting/processing or active connection states. */
export function LivePulseBadge({ variant, label, className }: LivePulseBadgeProps) {
  const text = label ?? (variant === 'live' ? 'LIVE' : '실시간 연결됨');
  const classes = ['live-pulse-badge', `is-${variant}`, className].filter(Boolean).join(' ');
  return (
    <span className={classes} role="status">
      <span className="live-pulse-dot" aria-hidden="true">
        <span className="live-pulse-ring" />
      </span>
      <span>{text}</span>
    </span>
  );
}
