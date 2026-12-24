import {
  IconArrowRight,
  IconChevronDown,
  IconExternalLink,
  IconMessageCircle,
  IconPaperclip,
  IconTrash,
} from '@tabler/icons-react';
import { useId, useState, type FormEvent, type KeyboardEvent } from 'react';
import {
  commentTime,
  KINDS,
  NEXT_STATUS,
  PRIORITIES,
  PRIORITY_KEYS,
  shortDate,
  STATUS_BADGE,
  STATUSES,
  ticketMeta,
  ticketPriority,
  type Ticket,
  type TicketComment,
  type TicketPriority,
  type TicketStatus,
} from './tickets';

interface Props {
  ticket: Ticket;
  displayNo: number;
  currentUserId: number;
  isAdmin: boolean;
  /** Another ticket request is running; controls wait for it. */
  pending: boolean;
  changeStatus: (ticket: Ticket, status: TicketStatus) => Promise<void>;
  changePriority: (ticket: Ticket, priority: TicketPriority) => Promise<void>;
  remove: (ticket: Ticket) => Promise<void>;
  addComment: (ticket: Ticket, body: string) => Promise<boolean>;
  removeComment: (ticket: Ticket, comment: TicketComment) => Promise<void>;
}

/** One request: a compact summary row that expands to description, screenshot, admin controls and comments. */
export function TicketItem({
  ticket,
  displayNo,
  currentUserId,
  isAdmin,
  pending,
  changeStatus,
  changePriority,
  remove,
  addComment,
  removeComment,
}: Props) {
  // The status/priority the admin just picked, shown while the change is saved.
  const [choice, setChoice] = useState<TicketStatus | null>(null);
  const [priorityChoice, setPriorityChoice] = useState<TicketPriority | null>(null);
  const [draft, setDraft] = useState('');
  const id = useId();
  const screenshot = `/api/tickets/${ticket.id}/screenshot`;
  const nextStatus = NEXT_STATUS[ticket.status];
  const priority = ticketPriority(ticket);
  const comments = ticket.comments ?? [];
  const canDeleteTicket = isAdmin || ticket.user_id === currentUserId;

  async function pick(status: TicketStatus) {
    if (pending || status === ticket.status) return;
    setChoice(status);
    try { await changeStatus(ticket, status); } finally { setChoice(null); }
  }

  async function pickPriority(next: TicketPriority) {
    if (pending || next === priority) return;
    setPriorityChoice(next);
    try { await changePriority(ticket, next); } finally { setPriorityChoice(null); }
  }

  async function submitComment() {
    if (pending || !draft.trim()) return;
    const saved = await addComment(ticket, draft);
    if (saved) setDraft('');
  }

  function onCommentSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void submitComment();
  }

  function onCommentKey(event: KeyboardEvent<HTMLTextAreaElement>) {
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      void submitComment();
    }
  }

  return (
    <details className={'ticket-entry' + (priority === 'urgent' && ticket.status !== 'deployed' ? ' is-urgent' : '')}>
      <summary>
        <span className="ticket-id">#{displayNo}</span>
        <span className={`ticket-priority is-${priority}`}>{PRIORITIES[priority]}</span>
        <span className={ticket.kind === 'bug' ? 'ticket-kind is-bug' : 'ticket-kind'}>{KINDS[ticket.kind]}</span>
        <strong className="ticket-title">
          <span className="truncate-1" title={ticket.title}>{ticket.title}</span>
          {ticket.has_screenshot && (
            <IconPaperclip className="ticket-has-file" size={14} stroke={1.75} aria-label="스크린샷 첨부됨" />
          )}
          {comments.length > 0 && (
            <span className="ticket-comment-count tabular" aria-label={`댓글 ${comments.length}개`}>
              <IconMessageCircle size={13} stroke={1.75} aria-hidden="true" />
              {comments.length}
            </span>
          )}
        </strong>
        <span className="ticket-summary-meta tabular">{ticket.username} / {shortDate(ticket.created_at)}</span>
        <span className={STATUS_BADGE[ticket.status]}>{STATUSES[ticket.status]}</span>
        <IconChevronDown className="ticket-chevron" size={17} stroke={1.75} aria-hidden="true" />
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
        {(isAdmin || canDeleteTicket) && (
          <div className="ticket-entry-actions">
            {isAdmin && (
              <div className="ticket-status-controls">
                <div className="ticket-status-control">
                  <label htmlFor={`${id}-status`}>상태 변경</label>
                  <select id={`${id}-status`} className="select" value={choice ?? ticket.status} disabled={pending}
                    onChange={event => void pick(event.target.value as TicketStatus)}>
                    {Object.entries(STATUSES).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                  </select>
                </div>
                <div className="ticket-status-control">
                  <label htmlFor={`${id}-priority`}>중요도 변경</label>
                  <select id={`${id}-priority`} className="select" value={priorityChoice ?? priority} disabled={pending}
                    onChange={event => void pickPriority(event.target.value as TicketPriority)}>
                    {PRIORITY_KEYS.map(value => <option key={value} value={value}>{PRIORITIES[value]}</option>)}
                  </select>
                </div>
                {nextStatus && (
                  <button type="button" className="btn btn-sm" disabled={pending}
                    onClick={() => void pick(nextStatus)}>
                    <IconArrowRight size={14} stroke={1.75} aria-hidden="true" />{STATUSES[nextStatus]}(으)로 이동
                  </button>
                )}
              </div>
            )}
            {canDeleteTicket && (
              <button type="button" className="btn btn-sm ticket-delete" disabled={pending}
                aria-label={`#${displayNo} 개선 요청 삭제`} onClick={() => void remove(ticket)}>
                <IconTrash size={15} stroke={1.75} aria-hidden="true" />삭제
              </button>
            )}
          </div>
        )}
        <section className="ticket-comments" aria-label={`#${displayNo} 댓글`}>
          <h4 className="ticket-comments-title">
            <IconMessageCircle size={14} stroke={1.75} aria-hidden="true" />
            댓글 <span className="tabular">{comments.length}</span>
          </h4>
          {comments.length > 0 && (
            <ul className="ticket-comment-list">
              {comments.map(comment => {
                const canDelete = isAdmin || comment.user_id === currentUserId;
                return (
                  <li key={comment.id} className="ticket-comment-item">
                    <div className="ticket-comment-head">
                      <strong>{comment.username}</strong>
                      <span className="tabular">{commentTime(comment.created_at)}</span>
                      {canDelete && (
                        <button type="button" className="btn btn-quiet btn-sm ticket-comment-delete"
                          disabled={pending} aria-label={`${comment.username}의 댓글 삭제`}
                          onClick={() => void removeComment(ticket, comment)}>
                          <IconTrash size={13} stroke={1.75} aria-hidden="true" />삭제
                        </button>
                      )}
                    </div>
                    <p className="ticket-comment-body">{comment.body}</p>
                  </li>
                );
              })}
            </ul>
          )}
          <form className="ticket-comment-form" onSubmit={onCommentSubmit}>
            <label htmlFor={`${id}-comment`} className="sr-only">댓글 내용</label>
            <textarea id={`${id}-comment`} rows={2} maxLength={2000} value={draft} disabled={pending}
              placeholder="진행 상황이나 추가 내용을 남겨 주세요. (Ctrl+Enter 등록)"
              onChange={event => setDraft(event.target.value)} onKeyDown={onCommentKey} />
            <button type="submit" className="btn btn-sm btn-primary" disabled={pending || !draft.trim()}>
              댓글 등록
            </button>
          </form>
        </section>
      </div>
    </details>
  );
}
