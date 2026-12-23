import type { Icon } from '@tabler/icons-react';
import type { ReactNode } from 'react';

interface Props {
  icon: Icon;
  title: ReactNode;
  /** One line under the title */
  lede?: ReactNode;
  /** Span both grid columns */
  full?: boolean;
  className?: string;
  children: ReactNode;
}

/** A dashboard card: icon heading, optional one-line description, content. */
export function Panel({ icon: PanelIcon, title, lede, full, className, children }: Props) {
  return (
    <section className={'panel admin-panel' + (full ? ' full-panel' : '') + (className ? ' ' + className : '')}>
      <h3 className="admin-panel-title"><PanelIcon size={18} stroke={1.75} aria-hidden="true" />{title}</h3>
      {lede && <p className="admin-panel-lede">{lede}</p>}
      {children}
    </section>
  );
}
