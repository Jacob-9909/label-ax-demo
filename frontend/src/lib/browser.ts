/** Small browser helpers shared by features. */

export function download(name: string, content: BlobPart, type: string) {
  const a = document.createElement('a');
  const url = URL.createObjectURL(new Blob([content], { type }));
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export const prefersReducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A short settle animation on a freshly updated result, skipped when motion is reduced. */
export function revealResult(element: Element | null | undefined) {
  if (!element || prefersReducedMotion()) return;
  element.animate([{ opacity: 0.62, translate: '0 3px' }, { opacity: 1, translate: '0 0' }], { duration: 180, easing: 'ease-out' });
}

export const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
