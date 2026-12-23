import { prefersReducedMotion } from '@/lib/browser';

/**
 * Draw-in animation for the charts of one view: lines trace, bars grow from their baseline,
 * donuts settle. Plays once per view after each load; skipped when motion is reduced.
 */
export function playEntrance(view: HTMLElement) {
  if (prefersReducedMotion()) return;
  const animate = (selector: string, frames: Keyframe[], duration: number, delay = 0) => {
    view.querySelectorAll(selector).forEach(mark => mark.animate(frames, {
      duration, delay, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'backwards',
    }));
  };
  animate('path.account-mark', [{ strokeDasharray: '1', strokeDashoffset: 1 }, { strokeDasharray: '1', strokeDashoffset: 0 }], 650);
  animate('.account-area', [{ opacity: 0 }, { opacity: 1 }], 500, 90);
  animate('.account-bars, .weekday-chart i', [{ transform: 'scaleY(.01)' }, { transform: 'scaleY(1)' }], 520);
  animate('.usage-track, .template-rank progress', [{ transform: 'scaleX(.02)' }, { transform: 'scaleX(1)' }], 480);
  animate('.usage-pie svg', [{ scale: '.86', opacity: 0 }, { scale: '1', opacity: 1 }], 440, 80);
  animate('.label-calendar', [{ opacity: 0.2 }, { opacity: 1 }], 420, 80);
}
