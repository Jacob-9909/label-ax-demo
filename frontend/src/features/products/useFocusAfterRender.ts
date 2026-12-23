import { useCallback, useLayoutEffect, useRef, useState } from 'react';

/**
 * Move focus once the next render is committed, as the old screens did after re-rendering.
 * `focusLater(['#a', '#b'])` focuses the first matching, enabled element inside #stage
 * (falling back to the step heading).
 */
export function useFocusAfterRender() {
  const pending = useRef<{ selectors: string[]; scroll: boolean } | null>(null);
  const [tick, setTick] = useState(0);

  useLayoutEffect(() => {
    const request = pending.current;
    if (!request) return;
    pending.current = null;
    const stage = document.getElementById('stage') ?? document.body;
    for (const selector of [...request.selectors, 'h2']) {
      const element = stage.querySelector<HTMLElement>(selector);
      if (element && !element.matches(':disabled')) {
        element.focus({ preventScroll: !request.scroll });
        return;
      }
    }
  }, [tick]);

  return useCallback((selectors: string[], { scroll = true } = {}) => {
    pending.current = { selectors, scroll };
    setTick(n => n + 1);
  }, []);
}
