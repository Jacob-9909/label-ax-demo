import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';

export interface TipItem { label: string; color: string; value: string }

/**
 * One floating tooltip for every chart on the page. The tooltip is decorative (aria-hidden):
 * each chart also exposes the same numbers through aria-label / aria-valuetext and its table.
 * `owner` identifies the chart that opened it; charts derive their highlight (cursor, active
 * slice) from the open tip, so closing the tip clears every highlight.
 */
export interface Tip {
  owner: string;
  title: string;
  items: TipItem[];
  /** Anchor in viewport coordinates */
  x: number;
  y: number;
  /** Day index for the account charts, slice index for the work-type donuts */
  index?: number;
}

interface TooltipActions {
  show: (tip: Tip) => void;
  /** Close the tip; with an owner, only when that owner opened it. */
  hide: (owner?: string) => void;
}

const ActionsContext = createContext<TooltipActions | null>(null);
const TipContext = createContext<Tip | null>(null);

/** Elements that open the tip on pointerdown; a press anywhere else closes it. */
const TIP_TARGETS = '.usage-plot, .usage-pie, [data-part], .usage-bars li';

export function TooltipProvider({ children }: { children: ReactNode }) {
  const [tip, setTip] = useState<Tip | null>(null);
  const box = useRef<HTMLDivElement>(null);

  const show = useCallback((next: Tip) => setTip(next), []);
  const hide = useCallback((owner?: string) => setTip(current => (!current || (owner && current.owner !== owner) ? current : null)), []);

  useEffect(() => {
    const close = () => setTip(null);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    const onPointer = (e: PointerEvent) => { if (!(e.target instanceof Element && e.target.closest(TIP_TARGETS))) close(); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, []);

  // Place the tip beside the anchor, flipping left near the right edge and staying inside the viewport.
  useLayoutEffect(() => {
    const element = box.current;
    if (!tip || !element) return;
    const { offsetWidth: width, offsetHeight: height } = element;
    const left = tip.x + width + 24 < innerWidth ? tip.x + 16 : tip.x - width - 16;
    element.style.left = Math.max(8, left) + 'px';
    element.style.top = Math.max(8, Math.min(tip.y - 32, innerHeight - height - 8)) + 'px';
  }, [tip]);

  const actions = useMemo(() => ({ show, hide }), [show, hide]);
  return (
    <ActionsContext value={actions}>
      <TipContext value={tip}>{children}</TipContext>
      <div ref={box} className="usage-tooltip" hidden={!tip} aria-hidden="true">
        {tip && (
          <>
            <b>{tip.title}</b>
            {tip.items.map((item, i) => (
              <div key={i} style={{ '--bar': item.color } as CSSProperties}>
                <span>{item.label}</span><b>{item.value}</b>
              </div>
            ))}
          </>
        )}
      </div>
    </ActionsContext>
  );
}

/** show / hide; stable, so callers do not re-render when the tip moves. */
export function useTooltip() {
  const value = useContext(ActionsContext);
  if (!value) throw Error('useTooltip must be used inside TooltipProvider');
  return value;
}

/** The open tip, for charts that highlight what it points at. */
export const useTip = () => useContext(TipContext);
