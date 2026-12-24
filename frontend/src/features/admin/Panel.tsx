import type { Icon } from '@tabler/icons-react';
import type { ReactNode } from 'react';

interface Props {
  icon: Icon;
  title: ReactNode;
  /** Short description shown beside the title on wide screens */
  lede?: ReactNode;
  /** Optional controls or legend aligned to the right of the header */
  actions?: ReactNode;
  /** Span both grid columns */
  full?: boolean;
  className?: string;
  children: ReactNode;
}

/** A dashboard card: compact single-row heading with optional description and actions. */
export function Panel({ icon: PanelIcon, title, lede, actions, full, className, children }: Props) {
  return (
    <section className={'panel admin-panel' + (full ? ' full-panel' : '') + (className ? ' ' + className : '')}>
      <div className="admin-panel-head">
        <div className="admin-panel-heading">
          <h3 className="admin-panel-title"><PanelIcon size={17} stroke={1.75} aria-hidden="true" />{title}</h3>
          {lede && <p className="admin-panel-lede">{lede}</p>}
        </div>
        {actions && <div className="admin-panel-actions">{actions}</div>}
      </div>
      {children}
    </section>
  );
}
