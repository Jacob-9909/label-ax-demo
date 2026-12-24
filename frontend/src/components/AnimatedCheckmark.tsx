interface AnimatedCheckmarkProps {
  size?: number;
  tone?: 'success' | 'accent' | 'info';
  label?: string;
  className?: string;
}

/** SVG checkmark that draws its circle and tick over 0.6s with a gentle pop. */
export function AnimatedCheckmark({ size = 44, tone = 'success', label = '완료', className }: AnimatedCheckmarkProps) {
  const classes = ['animated-check', `is-${tone}`, className].filter(Boolean).join(' ');
  return (
    <span className={classes} style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg viewBox="0 0 52 52" aria-hidden="true">
        <circle className="animated-check-circle" cx="26" cy="26" r="24" />
        <path className="animated-check-path" d="M14 27l8 8 16-16" />
      </svg>
    </span>
  );
}
