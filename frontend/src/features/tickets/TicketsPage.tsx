import { IconAlertCircle, IconCircleCheck, IconPlus, IconRefresh, IconTicket } from '@tabler/icons-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useDialog } from '@/app/dialog';
import { useUser } from '@/app/session';
import { errorMessage, getJson, sendJson } from '@/lib/api';
import { TicketDialog } from './TicketDialog';
import { TicketItem } from './TicketItem';
import { STATUSES, type NewTicket, type Ticket, type TicketStatus } from './tickets';
import './tickets.css';

interface Message { text: string; error: boolean }

/** 개선 요청: everyone lists and files requests; admins change status and delete. */
export function TicketsPage() {
  const user = useUser();
  const dialog = useDialog();
  const [tickets, setTickets] = useState<Ticket[] | null>(null);
  const [started, setStarted] = useState(false);
  const [filter, setFilter] = useState<TicketStatus | ''>('');
  const [message, setMessage] = useState<Message | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [pending, setPendingState] = useState(false);
  const [focusRefresh, setFocusRefresh] = useState(false);
  const pendingRef = useRef(false);
  const refreshRef = useRef<HTMLButtonElement>(null);

  // One request at a time, as before: refresh, status change, delete and create share this flag.
  const setPending = (value: boolean) => { pendingRef.current = value; setPendingState(value); };
  const say = (text: string, error = false) => setMessage(text ? { text, error } : null);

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

  // After a delete the row and its button are gone; continue from the refresh button.
  useEffect(() => {
    if (focusRefresh && !pending) {
      refreshRef.current?.focus();
      setFocusRefresh(false);
    }
  }, [focusRefresh, pending]);

  async function changeStatus(ticket: Ticket, status: TicketStatus) {
    if (pendingRef.current) return;
    setPending(true);
    try {
      const updated = await (await sendJson(`/api/tickets/${ticket.id}`, 'PATCH', { status, previous_status: ticket.status })).json() as Omit<Ticket, 'username'>;
      setTickets(list => list?.map(item => (item.id === ticket.id ? { ...item, ...updated } : item)) ?? list);
      say(`#${ticket.id} 상태를 변경했습니다.`);
    } catch (err) {
      say(errorMessage(err), true);
    } finally {
      setPending(false);
    }
  }

  async function remove(ticket: Ticket) {
    if (pendingRef.current) return;
    const confirmed = await dialog.confirm(`#${ticket.id} ${ticket.title}을(를) 삭제할까요? 삭제한 요청은 복구할 수 없습니다.`,
      { title: '개선 요청 삭제', confirmLabel: '삭제', danger: true });
    if (!confirmed || pendingRef.current) return;
    setPending(true);
    try {
      await sendJson(`/api/tickets/${ticket.id}`, 'DELETE');
      setTickets(list => list?.filter(item => item.id !== ticket.id) ?? list);
      say(`#${ticket.id} 개선 요청을 삭제했습니다.`);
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

  const visible = tickets?.filter(ticket => !filter || ticket.status === filter) ?? [];

  return (
    <div className="tickets-page">
      <div className="page-head tickets-head">
        <div>
          <h1 className="page-title tickets-title"><IconTicket size={24} stroke={1.75} aria-hidden="true" />개선 요청</h1>
          <p className="page-lede">작업 중 발견한 오류와 개선할 점을 등록하고 진행 상태를 확인하세요.</p>
        </div>
        <button type="button" className="btn btn-primary" disabled={!started} onClick={() => setFormOpen(true)}>
          <IconPlus size={18} stroke={1.75} aria-hidden="true" />요청 등록
        </button>
      </div>

      <section className="panel tickets-panel" aria-label="개선 요청 목록">
        <div className="tickets-tools">
          <div className="tickets-filter">
            <label htmlFor="ticket-filter">상태</label>
            <select id="ticket-filter" className="select" value={filter} onChange={event => setFilter(event.target.value as TicketStatus | '')}>
              <option value="">전체</option>
              {Object.entries(STATUSES).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
            </select>
          </div>
          {tickets && <span className="tickets-count">{visible.length}건</span>}
          <button ref={refreshRef} type="button" className="btn btn-sm" disabled={pending} onClick={() => void refresh()}>
            <IconRefresh size={16} stroke={1.75} aria-hidden="true" />새로고침
          </button>
        </div>
        <div role="status" className="tickets-status">
          {message && (
            <div className={message.error ? 'notice notice-error' : 'notice notice-success'}>
              {message.error
                ? <IconAlertCircle size={16} stroke={1.75} aria-hidden="true" />
                : <IconCircleCheck size={16} stroke={1.75} aria-hidden="true" />}
              {message.text}
            </div>
          )}
          {!started && <div className="loading-block"><span className="spinner" aria-hidden="true" />요청을 불러오는 중입니다.</div>}
        </div>
        {started && (
          <div className="ticket-list">
            {visible.map(ticket => (
              <TicketItem key={ticket.id} ticket={ticket} isAdmin={user.is_admin} pending={pending}
                changeStatus={changeStatus} remove={remove} />
            ))}
            {!visible.length && (
              <div className="empty-state">
                <IconTicket size={28} stroke={1.5} aria-hidden="true" />
                <p>표시할 요청이 없습니다.</p>
              </div>
            )}
          </div>
        )}
      </section>

      <TicketDialog open={formOpen} pending={pending} onClose={() => setFormOpen(false)} create={create}
        onCreated={() => { setFilter(''); void refresh('요청을 등록했습니다.'); }} />
    </div>
  );
}
