import { IconArrowUp } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { prefersReducedMotion } from '@/lib/browser';

const RING_RADIUS = 21;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/** Normalized vertical scroll progress clamped to 0..1. */
export function computeScrollProgress(scrollY: number, scrollHeight: number, innerHeight: number): number {
  const maxScroll = Math.max(0, scrollHeight - innerHeight);
  if (maxScroll === 0) return 0;
  return Math.min(1, Math.max(0, scrollY / maxScroll));
}

/** Floating bottom-right button that appears after scrolling past `threshold` px with a progress ring. */
export function BackToTop({ threshold = 400 }: { threshold?: number }) {
  const [visible, setVisible] = useState(false);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    let frame = 0;
    const measure = () => {
      frame = 0;
      const y = window.scrollY;
      setVisible(y >= threshold);
      setProgress(computeScrollProgress(y, document.documentElement.scrollHeight, window.innerHeight));
    };
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [threshold]);

  const offset = RING_CIRCUMFERENCE * (1 - progress);
  const scrollUp = () => window.scrollTo({ top: 0, behavior: prefersReducedMotion() ? 'instant' : 'smooth' });

  return (
    <button
      type="button"
      className={visible ? 'back-to-top is-visible' : 'back-to-top'}
      aria-label="맨 위로 이동"
      aria-hidden={!visible}
      tabIndex={visible ? 0 : -1}
      onClick={scrollUp}
    >
      <svg className="back-to-top-ring" viewBox="0 0 48 48" aria-hidden="true">
        <circle className="back-to-top-track" cx="24" cy="24" r={RING_RADIUS} />
        <circle
          className="back-to-top-progress"
          cx="24"
          cy="24"
          r={RING_RADIUS}
          strokeDasharray={RING_CIRCUMFERENCE}
          strokeDashoffset={offset}
        />
      </svg>
      <IconArrowUp size={20} stroke={1.75} aria-hidden="true" />
    </button>
  );
}
