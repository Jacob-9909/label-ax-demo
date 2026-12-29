import { IconAdjustmentsHorizontal, IconEye, IconTable } from '@tabler/icons-react';
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { FreeCanvas } from './FreeCanvas';
import { GridCanvas } from './GridCanvas';
import { Palette } from './Palette';
import { Inspector } from './Inspector';
import { PreviewDock } from './PreviewDock';
import { num } from './model';
import { useStudio } from './StudioContext';
import { LayoutTools, ViewTools } from './Toolbar';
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
  const { s, update, artboardRef, tipVisible, dismissTip } = useStudio();
  const { draft, mode } = s;
  const w = num(draft.width, 90), h = num(draft.height, 52);
  const zoom = useZoom(w, h);
  const grid = mode === 'grid';
  const ribbon = useRef<HTMLDivElement>(null);
  const [activeGroup, setActiveGroup] = useState<string | null>(null);
  const [compactRibbon, setCompactRibbon] = useState(true);
  useEffect(() => {
    const node = ribbon.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setCompactRibbon(entry.contentRect.width < 940));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Clicking the empty pasteboard around the label clears the free-block selection.
  const onPasteboardClick = (e: MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (mode !== 'free' || s.freeSelection === null) return;
    if (target === e.currentTarget || target.id === 'tpl-canvas' || target === artboardRef.current) update(prev => ({ ...prev, freeSelection: null }));
  };

  const boardStyle = { '--w': w, '--h': h, '--pt': num(draft.font_size, 9), '--mm': zoom.mmPx } as CSSProperties;

  return (
    <div className="studio-editor">
      <div className={compactRibbon ? 'studio-ribbon ribbon-compact' : 'studio-ribbon'} ref={ribbon} role="region" aria-label="라벨 편집 리본">
        {[
          { id: 'layout', label: grid ? '행과 열' : '블록 배치', Icon: IconTable, tools: <LayoutTools /> },
          { id: 'inspector', label: '규격 및 속성', Icon: IconAdjustmentsHorizontal, tools: <Inspector /> },
          { id: 'view', label: '보기', Icon: IconEye, tools: <ViewTools zoom={zoom} /> },
        ].map(({ id, label, Icon, tools }) => {
          const collapsible = compactRibbon;
          const expanded = activeGroup === id;
          return (
            <div key={id} className={collapsible ? 'ribbon-disclosure' : 'ribbon-inline'}>
              {collapsible && <button type="button" className="ribbon-menu-toggle" aria-controls={`ribbon-${id}-panel`}
                aria-expanded={expanded} onClick={() => setActiveGroup(expanded ? null : id)}>
                <Icon size={16} aria-hidden="true" />{label}
              </button>}
              <div id={`ribbon-${id}-panel`} hidden={collapsible && !expanded}
                className={collapsible ? 'ribbon-expanded-row' : 'ribbon-inline'}>
                {tools}
              </div>
            </div>
          );
        })}
        <Palette />
      </div>
      <PreviewDock />
      <section className="studio-center" aria-label="라벨 캔버스">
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
              ? <span><kbd>Shift</kbd>를 누르고 셀을 클릭하면 범위를 선택하고, 경계를 끌면 5mm 간격으로 맞춥니다.</span>
              : <span>블록을 끌 때 <kbd>Shift</kbd> 또는 <kbd>Alt</kbd>를 누르면 5mm 간격으로 맞춥니다.</span>}
            <button type="button" id="dismiss-tip" className="link-button" onClick={dismissTip}>닫기</button>
          </div>
        )}
      </section>
    </div>
  );
}
