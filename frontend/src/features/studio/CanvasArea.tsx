import { IconAdjustmentsHorizontal, IconEye, IconTable } from '@tabler/icons-react';
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { FreeCanvas } from './FreeCanvas';
import { GridCanvas } from './GridCanvas';
import { GridTrackRails, type TrackGuide } from './GridTrackRails';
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
  const grid = mode === 'grid';
  const zoom = useZoom(w, h, grid ? 62 : 28, grid ? 48 : 28);
  const [trackGuide, setTrackGuide] = useState<TrackGuide>(null);
  useEffect(() => { if (!grid) setTrackGuide(null); }, [grid]);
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
    if (mode !== 'free' || !s.freeSelection.length) return;
    if (target === e.currentTarget || target === artboardRef.current) update(prev => ({ ...prev, freeSelection: [] }));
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
                <Icon size={16} stroke={1.75} aria-hidden="true" />{label}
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
          <div className={['artboard', zoom.mmPx < 4.5 && 'dense', grid && 'artboard-grid'].filter(Boolean).join(' ')} id="artboard" ref={artboardRef} style={boardStyle}>
            <div className="ruler-corner" aria-hidden="true">mm</div>
            <div className="ruler ruler-x" aria-hidden="true"><RulerTicks length={w} /></div>
            <div className="ruler ruler-y" aria-hidden="true"><RulerTicks length={h} /></div>
            {grid && <GridTrackRails onGuide={setTrackGuide} />}
            <div className="label-stage">
              {grid ? <GridCanvas mmPx={zoom.mmPx} /> : <FreeCanvas />}
              {grid && trackGuide && (
                <div
                  className={`grid-track-guide ${trackGuide.axis}`}
                  style={(trackGuide.axis === 'cols' ? { left: `${trackGuide.at}%` } : { top: `${trackGuide.at}%` }) as CSSProperties}
                  aria-hidden="true"
                />
              )}
            </div>
          </div>
        </div>
        {tipVisible && (
          <div className="studio-tip">
            {grid
              ? <span>안쪽 경계선을 끌면 해당 셀만 따로, 위쪽과 왼쪽 바깥 막대를 끌면 열과 행 전체를 한 번에 조절합니다. <kbd>Shift</kbd>를 누르면 5mm 간격으로 맞춥니다.</span>
              : <span>빈 공간을 끌어 여러 블록을 선택하고, 바깥 손잡이로 라벨 크기를 조절할 수 있습니다. <kbd>Ctrl+A</kbd>로 전체 선택, <kbd>Shift</kbd>로 5mm 간격 맞춤.</span>}
            <button type="button" id="dismiss-tip" className="link-button" onClick={dismissTip}>닫기</button>
          </div>
        )}
      </section>
    </div>
  );
}
