import { IconPlus, IconRefresh, IconSearch, IconTicket } from '@tabler/icons-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDialog } from '@/app/dialog';
import { useUser } from '@/app/session';
import { CountBadge, DotBadge } from '@/components/Badge';
import { Toast } from '@/components/Toast';
import { errorMessage, getJson, sendJson } from '@/lib/api';
import { TicketDialog } from './TicketDialog';
import { TicketItem } from './TicketItem';
import {
  activeTicketNumbers,
  KINDS,
  PRIORITIES,
  PRIORITY_KEYS,
  sortTickets,
  STATUS_KEYS,
  statusCounts,
  STATUSES,
  ticketPriority,
  type NewTicket,
  type Ticket,
  type TicketComment,
  type TicketKind,
  type TicketPriority,
  type TicketStatus,
} from './tickets';
import './tickets.css';

interface Message { text: string; error: boolean }

/** 개선 요청: everyone lists, files and deletes their own requests; admins manage status and delete any request. */
export function TicketsPage() {
  const user = useUser();
  const dialog = useDialog();
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [started, setStarted] = useState(false);
  const [filter, setFilter] = useState<TicketStatus | ''>('');
  const [kindFilter, setKindFilter] = useState<TicketKind | ''>('');
  const [priorityFilter, setPriorityFilter] = useState<TicketPriority | ''>('');
  const [query, setQuery] = useState('');
  const [message, setMessage] = useState<Message | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [pending, setPendingState] = useState(false);
  const [focusRefresh, setFocusRefresh] = useState(false);
  const pendingRef = useRef(false);
  const refreshRef = useRef<HTMLButtonElement>(null);

  // One request at a time, as before: refresh, status change, delete and create share this flag.
  const setPending = (value: boolean) => { pendingRef.current = value; setPendingState(value); };
  const say = (text: string, error = false) => setMessage(text ? { text, error } : null);

  const numbers = useMemo(() => activeTicketNumbers(tickets), [tickets]);
  const counts = useMemo(() => statusCounts(tickets), [tickets]);
  const totalCount = tickets?.length ?? 0;
  const openCount = totalCount - counts.deployed;
  const urgentOpenCount = tickets?.filter(ticket => ticket.status !== 'deployed' && ticketPriority(ticket) === 'urgent').length ?? 0;

  const refresh = useCallback(async (done = '') => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPendingState(true);
    try {
      setTickets(await getJson<Ticket[]>('/api/tickets'));
      setMessage(done ? { text: done, error: false } : null);
    } catch (err) {
      setMessage({ text: errorMessage(err), error: true });
    } finally {
      pendingRef.current = false;
      setPendingState(false);
      setStarted(true);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  const closeMessage = useCallback(() => setMessage(null), []);

  // After a delete the row and its button are gone; continue from the refresh button.
  useEffect(() => {
    if (focusRefresh && !pending) {
      refreshRef.current?.focus();
      setFocusRefresh(false);
    }
  }, [focusRefresh, pending]);

  async function changeStatus(ticket: Ticket, status: TicketStatus) {
    if (pendingRef.current) return;
    const no = numbers.get(ticket.id) ?? ticket.id;
    setPending(true);
    try {
      const updated = await (await sendJson(`/api/tickets/${ticket.id}`, 'PATCH', { status, previous_status: ticket.status })).json() as Omit<Ticket, 'username'>;
      setTickets(list => list?.map(item => (item.id === ticket.id ? { ...item, ...updated } : item)) ?? list);
      say(`#${no} 상태를 ${STATUSES[status]}(으)로 변경했습니다.`);
    } catch (err) {
      say(errorMessage(err), true);
    } finally {
      setPending(false);
    }
  }

  async function changePriority(ticket: Ticket, priority: TicketPriority) {
    if (pendingRef.current) return;
    const no = numbers.get(ticket.id) ?? ticket.id;
    const previous_priority = ticketPriority(ticket);
    setPending(true);
    try {
      const updated = await (await sendJson(`/api/tickets/${ticket.id}`, 'PATCH', { priority, previous_priority })).json() as Omit<Ticket, 'username'>;
      setTickets(list => list?.map(item => (item.id === ticket.id ? { ...item, ...updated } : item)) ?? list);
      say(`#${no} 중요도를 ${PRIORITIES[priority]}(으)로 변경했습니다.`);
    } catch (err) {
      say(errorMessage(err), true);
    } finally {
      setPending(false);
    }
  }

  async function remove(ticket: Ticket) {
    if (pendingRef.current) return;
    const no = numbers.get(ticket.id) ?? ticket.id;
    const confirmed = await dialog.confirm(`#${no} ${ticket.title}을(를) 삭제할까요? 삭제한 요청은 복구할 수 없습니다.`, {
      title: '개선 요청 삭제',
      confirmLabel: '삭제',
      danger: true,
      impact: [
        '요청 본문, 첨부 스크린샷, 댓글이 함께 영구 삭제됩니다.',
        '삭제된 요청은 목록 순번에서 제외됩니다.',
      ],
    });
    if (!confirmed || pendingRef.current) return;
    setPending(true);
    try {
      await sendJson(`/api/tickets/${ticket.id}`, 'DELETE');
      setTickets(list => list?.filter(item => item.id !== ticket.id) ?? list);
      say(`#${no} 개선 요청을 삭제했습니다.`);
      setFocusRefresh(true);
    } catch (err) {
      say(errorMessage(err), true);
    } finally {
      setPending(false);
    }
  }

  async function create(ticket: NewTicket) {
    if (pendingRef.current) throw Error('다른 요청을 처리하고 있습니다. 잠시 후 다시 등록하세요.');
    setPending(true);
    try {
      await sendJson('/api/tickets', 'POST', ticket);
    } finally {
      setPending(false);
    }
  }

  async function addComment(ticket: Ticket, body: string) {
    if (pendingRef.current) return false;
    const no = numbers.get(ticket.id) ?? ticket.id;
    setPending(true);
    try {
      const created = await (await sendJson(`/api/tickets/${ticket.id}/comments`, 'POST', { body })).json() as TicketComment;
      setTickets(list => list?.map(item => (item.id === ticket.id
        ? { ...item, comments: [...(item.comments ?? []), created] }
        : item)) ?? list);
      say(`#${no} 댓글을 등록했습니다.`);
      return true;
    } catch (err) {
      say(errorMessage(err), true);
      return false;
    } finally {
      setPending(false);
    }
  }

  async function removeComment(ticket: Ticket, comment: TicketComment) {
    if (pendingRef.current) return;
    const no = numbers.get(ticket.id) ?? ticket.id;
    const confirmed = await dialog.confirm(`#${no} 댓글을 삭제할까요? 삭제한 댓글은 복구할 수 없습니다.`, {
      title: '댓글 삭제',
      confirmLabel: '삭제',
      danger: true,
      impact: ['삭제한 댓글 내용은 다시 복구할 수 없습니다.'],
    });
    if (!confirmed || pendingRef.current) return;
    setPending(true);
    try {
      await sendJson(`/api/tickets/${ticket.id}/comments/${comment.id}`, 'DELETE');
      setTickets(list => list?.map(item => (item.id === ticket.id
        ? { ...item, comments: (item.comments ?? []).filter(entry => entry.id !== comment.id) }
        : item)) ?? list);
      say(`#${no} 댓글을 삭제했습니다.`);
    } catch (err) {
      say(errorMessage(err), true);
    } finally {
      setPending(false);
    }
  }

  const normalizedQuery = query.trim().toLowerCase();
  const visible = useMemo(() => sortTickets((tickets ?? []).filter(ticket => {
    if (filter && ticket.status !== filter) return false;
    if (kindFilter && ticket.kind !== kindFilter) return false;
    if (priorityFilter && ticketPriority(ticket) !== priorityFilter) return false;
    if (normalizedQuery) {
      const commentText = (ticket.comments ?? []).map(c => `${c.body} ${c.username}`).join(' ');
      const haystack = `${ticket.title} ${ticket.description} ${ticket.username} ${commentText}`.toLowerCase();
      if (!haystack.includes(normalizedQuery)) return false;
    }
    return true;
  })), [tickets, filter, kindFilter, priorityFilter, normalizedQuery]);

  const hasFilters = Boolean(filter || kindFilter || priorityFilter || normalizedQuery);

  return (
    <div className="tickets-page">
      <div className="page-head tickets-head">
        <div>
          <h1 className="page-title tickets-title">
            <CountBadge count={openCount} label={`미완료 요청 ${openCount}건`}>
              <IconTicket size={24} stroke={1.75} aria-hidden="true" />
            </CountBadge>
            개선 요청
            {tickets && (
              <DotBadge show={urgentOpenCount > 0} label="긴급 요청 있음">
                <span className="tickets-head-summary tabular">
                  {urgentOpenCount > 0 && <b className="text-danger">긴급 {urgentOpenCount}건 / </b>}
                  미완료 {openCount}건 / 완료 {counts.deployed}건
                </span>
              </DotBadge>
            )}
          </h1>
          <p className="page-lede">오류와 개선 사항을 등록하고 상태별로 진행 상황을 관리하세요. 삭제된 요청은 순번에서 제외됩니다.</p>
        </div>
        <button type="button" className="btn btn-primary" disabled={!started} onClick={() => setFormOpen(true)}>
          <IconPlus size={16} stroke={1.75} aria-hidden="true" />요청 등록
        </button>
      </div>

      <section className="panel tickets-panel" aria-label="개선 요청 목록">
        <div className="tickets-tools">
          <div className="tickets-status-tabs" role="group" aria-label="상태별 필터">
            <button type="button" className={'ticket-status-chip' + (filter === '' ? ' is-active' : '')}
              aria-pressed={filter === ''} onClick={() => setFilter('')}>
              전체 <strong className="tabular">{totalCount}</strong>
            </button>
            {STATUS_KEYS.map(status => (
              <button key={status} type="button"
                className={`ticket-status-chip is-${status}` + (filter === status ? ' is-active' : '')}
                aria-pressed={filter === status} onClick={() => setFilter(status)}>
                {STATUSES[status]} <strong className="tabular">{counts[status]}</strong>
              </button>
            ))}
          </div>
          <div className="tickets-tools-right">
            <label className="ticket-search">
              <IconSearch size={14} stroke={1.75} aria-hidden="true" />
              <span className="sr-only">요청 검색</span>
              <input type="search" value={query} onChange={event => setQuery(event.target.value)}
                placeholder="제목, 내용, 작성자 검색" />
            </label>
            <select aria-label="중요도 필터" className="select ticket-kind-select" value={priorityFilter}
              onChange={event => setPriorityFilter(event.target.value as TicketPriority | '')}>
              <option value="">전체 중요도</option>
              {PRIORITY_KEYS.map(value => <option key={value} value={value}>{PRIORITIES[value]}</option>)}
            </select>
            <select aria-label="유형 필터" className="select ticket-kind-select" value={kindFilter}
              onChange={event => setKindFilter(event.target.value as TicketKind | '')}>
              <option value="">전체 유형</option>
              {Object.entries(KINDS).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
            </select>
            <button ref={refreshRef} type="button" className="btn btn-sm" disabled={pending} onClick={() => void refresh()}>
              <IconRefresh size={16} stroke={1.75} aria-hidden="true" />새로고침
            </button>
          </div>
        </div>
        <div role="status" className="tickets-status">
          {!started && <div className="loading-block"><span className="spinner" aria-hidden="true" />요청을 불러오는 중입니다.</div>}
        </div>
        {started && (
          <div className="ticket-list">
            {visible.map(ticket => (
              <TicketItem key={ticket.id} ticket={ticket} displayNo={numbers.get(ticket.id) ?? ticket.id}
                currentUserId={user.id} isAdmin={user.is_admin} pending={pending}
                changeStatus={changeStatus} changePriority={changePriority} remove={remove}
                addComment={addComment} removeComment={removeComment} />
            ))}
            {!visible.length && (
              <div className="empty-state">
                <IconTicket size={24} stroke={1.75} aria-hidden="true" />
                <p>{hasFilters ? '조건에 맞는 요청이 없습니다.' : '표시할 요청이 없습니다.'}</p>
                {hasFilters && (
                  <button type="button" className="btn btn-sm"
                    onClick={() => { setFilter(''); setKindFilter(''); setPriorityFilter(''); setQuery(''); }}>
                    필터 초기화
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      <TicketDialog open={formOpen} pending={pending} onClose={() => setFormOpen(false)} create={create}
        onCreated={() => { setFilter(''); setKindFilter(''); setPriorityFilter(''); setQuery(''); void refresh('요청을 등록했습니다.'); }} />

      <Toast message={message?.text ?? ''} tone={message?.error ? 'error' : 'success'}
        autoClose={!message?.error} onClose={closeMessage} />
    </div>
  );
}
