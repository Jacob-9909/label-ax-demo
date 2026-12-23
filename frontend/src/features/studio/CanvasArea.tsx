import { IconInfoCircle } from '@tabler/icons-react';
import type { CSSProperties, MouseEvent } from 'react';
import { FreeCanvas } from './FreeCanvas';
import { GridCanvas } from './GridCanvas';
import { num } from './model';
import { useStudio } from './StudioContext';
import { Toolbar } from './Toolbar';
import { useZoom } from './useZoom';

function RulerTicks({ length }: { length: number }) {
  const ticks = [];
  for (let n = 0; n <= Math.floor(length); n += 5) {
    ticks.push(<span key={n} className={n % 10 ? 'tick' : 'tick major'} style={{ '--at': n } as CSSProperties}>{n % 10 ? null : <i>{n}</i>}</span>);
  }
  return ticks;
}

/** Centre column: messages, the canvas toolbar, the zoomable artboard with rulers, and the first-use tip. */
export function CanvasArea() {
  const { s, update, message, artboardRef, tipVisible, dismissTip } = useStudio();
  const { draft, mode } = s;
  const w = num(draft.width, 90), h = num(draft.height, 52);
  const zoom = useZoom(w, h);
  const grid = mode === 'grid';

  // Clicking the empty pasteboard around the label clears the free-block selection.
  const onPasteboardClick = (e: MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (mode !== 'free' || s.freeSelection === null) return;
    if (target === e.currentTarget || target.id === 'tpl-canvas' || target === artboardRef.current) update(prev => ({ ...prev, freeSelection: null }));
  };

  const boardStyle = { '--w': w, '--h': h, '--pt': num(draft.font_size, 9), '--mm': zoom.mmPx } as CSSProperties;

  return (
    <section className="studio-center" aria-label="라벨 캔버스">
      {message && <div className="studio-notice" role="status"><IconInfoCircle size={16} stroke={1.75} aria-hidden="true" /><span>{message}</span></div>}
      <Toolbar zoom={zoom} />
      <div className="studio-pasteboard" id="studio-pasteboard" ref={zoom.pasteboardRef} onClick={onPasteboardClick}>
        <div className={zoom.mmPx < 4.5 ? 'artboard dense' : 'artboard'} id="artboard" ref={artboardRef} style={boardStyle}>
          <div className="ruler-corner" aria-hidden="true">mm</div>
          <div className="ruler ruler-x" aria-hidden="true"><RulerTicks length={w} /></div>
          <div className="ruler ruler-y" aria-hidden="true"><RulerTicks length={h} /></div>
          <div className="label-stage">{grid ? <GridCanvas mmPx={zoom.mmPx} /> : <FreeCanvas />}</div>
        </div>
      </div>
      {tipVisible && (
        <div className="studio-tip">
          {grid
            ? <span><kbd>Shift</kbd>를 누른 채 다른 셀을 클릭하면 범위가 선택됩니다.</span>
            : <span>블록을 선택하고 <kbd>방향키</kbd>로 1mm씩 옮겨 보세요.</span>}
          <button type="button" id="dismiss-tip" className="link-button" onClick={dismissTip}>닫기</button>
        </div>
      )}
    </section>
  );
}
