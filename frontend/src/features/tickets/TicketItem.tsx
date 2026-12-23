import { IconChevronDown, IconExternalLink, IconTrash } from '@tabler/icons-react';
import { useId, useState } from 'react';
import { KINDS, STATUS_BADGE, STATUSES, ticketMeta, type Ticket, type TicketStatus } from './tickets';

interface Props {
  ticket: Ticket;
  isAdmin: boolean;
  /** Another ticket request is running; admin controls wait for it. */
  pending: boolean;
  changeStatus: (ticket: Ticket, status: TicketStatus) => Promise<void>;
  remove: (ticket: Ticket) => Promise<void>;
}

/** One request: a summary row that expands to the description, screenshot and admin controls. */
export function TicketItem({ ticket, isAdmin, pending, changeStatus, remove }: Props) {
  // The status the admin just picked, shown while the change is saved.
  const [choice, setChoice] = useState<TicketStatus | null>(null);
  const id = useId();
  const screenshot = `/api/tickets/${ticket.id}/screenshot`;

  async function pick(status: TicketStatus) {
    if (pending) return;
    setChoice(status);
    try { await changeStatus(ticket, status); } finally { setChoice(null); }
  }

  return (
    <details className="ticket-entry">
      <summary>
        <span className="ticket-id">#{ticket.id}</span>
        <span className={ticket.kind === 'bug' ? 'ticket-kind is-bug' : 'ticket-kind'}>{KINDS[ticket.kind]}</span>
        <strong className="ticket-title">{ticket.title}</strong>
        <span className={STATUS_BADGE[ticket.status]}>{STATUSES[ticket.status]}</span>
        <IconChevronDown className="ticket-chevron" size={18} stroke={1.75} aria-hidden="true" />
      </summary>
      <div className="ticket-content">
        <p className="ticket-meta">{ticketMeta(ticket)}</p>
        <p className="ticket-description">{ticket.description}</p>
        {ticket.has_screenshot && (
          <a className="ticket-screenshot" href={screenshot} target="_blank" rel="noopener">
            <img src={screenshot} alt="첨부 스크린샷 원본 열기" loading="lazy" />
            <span className="ticket-screenshot-note"><IconExternalLink size={14} stroke={1.75} aria-hidden="true" />원본 보기</span>
          </a>
        )}
        {isAdmin && (
          <div className="ticket-entry-actions">
            <div className="ticket-status-control">
              <label htmlFor={`${id}-status`}>상태 변경</label>
              <select id={`${id}-status`} className="select" value={choice ?? ticket.status} disabled={pending}
                onChange={event => void pick(event.target.value as TicketStatus)}>
                {Object.entries(STATUSES).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
              </select>
            </div>
            <button type="button" className="btn btn-sm ticket-delete" disabled={pending}
              aria-label={`#${ticket.id} 개선 요청 삭제`} onClick={() => void remove(ticket)}>
              <IconTrash size={16} stroke={1.75} aria-hidden="true" />삭제
            </button>
          </div>
        )}
      </div>
    </details>
  );
}
