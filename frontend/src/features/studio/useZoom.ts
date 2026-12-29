/** Canvas zoom: 'fit' follows the pasteboard size; a number is pixels per millimetre. */
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { usePersistentState } from '@/features/workspace/WorkspaceProvider';
import { zoomStep } from './model';

export type Zoom = 'fit' | number;

export function useZoom(width: number, height: number, chromeX = 22, chromeY = 22) {
  const pasteboardRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoomValue] = usePersistentState<Zoom>('studio:zoom', 'fit');
  const [mmPx, setMmPx] = usePersistentState('studio:mmPx', 4);
  const mmRef = useRef(mmPx);
  mmRef.current = mmPx;
  const pendingCenter = useRef<{ cx: number; cy: number } | null>(null);

  const fitMm = useCallback(() => {
    const pb = pasteboardRef.current;
    if (!pb || !pb.clientWidth) return mmRef.current;
    const padding = parseFloat(getComputedStyle(pb).paddingLeft) * 2;
    const x = (pb.clientWidth - padding - chromeX) / width, y = (pb.clientHeight - padding - chromeY) / height;
    return Math.max(1.2, Math.min(24, x, y));
  }, [width, height, chromeX, chromeY]);

  useLayoutEffect(() => { setMmPx(zoom === 'fit' ? fitMm() : zoom); }, [zoom, fitMm, setMmPx]);

  useEffect(() => {
    const pb = pasteboardRef.current;
    if (!pb || zoom !== 'fit') return;
    const observer = new ResizeObserver(() => setMmPx(fitMm()));
    observer.observe(pb);
    return () => observer.disconnect();
  }, [zoom, fitMm, setMmPx]);

  // Keep the point at the centre of the view in place when the scale changes.
  useLayoutEffect(() => {
    const pb = pasteboardRef.current, center = pendingCenter.current;
    if (!pb || !center) return;
    pendingCenter.current = null;
    pb.scrollLeft = center.cx * pb.scrollWidth - pb.clientWidth / 2;
    pb.scrollTop = center.cy * pb.scrollHeight - pb.clientHeight / 2;
  }, [mmPx]);

  const setZoom = useCallback((next: Zoom) => {
    const pb = pasteboardRef.current;
    pendingCenter.current = pb
      ? { cx: (pb.scrollLeft + pb.clientWidth / 2) / Math.max(1, pb.scrollWidth), cy: (pb.scrollTop + pb.clientHeight / 2) / Math.max(1, pb.scrollHeight) }
      : null;
    setZoomValue(next);
  }, [setZoomValue]);

  const stepZoom = useCallback((direction: 1 | -1) => setZoom(zoomStep(mmRef.current, direction)), [setZoom]);

  // Ctrl + wheel zooms the canvas. React wheel listeners are passive, so attach natively.
  useEffect(() => {
    const pb = pasteboardRef.current;
    if (!pb) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      setZoom(Math.max(1.2, Math.min(40, mmRef.current * (e.deltaY < 0 ? 1.12 : 1 / 1.12))));
    };
    pb.addEventListener('wheel', onWheel, { passive: false });
    return () => pb.removeEventListener('wheel', onWheel);
  }, [setZoom]);

  return { pasteboardRef, zoom, mmPx, setZoom, stepZoom };
}

export type ZoomApi = ReturnType<typeof useZoom>;
