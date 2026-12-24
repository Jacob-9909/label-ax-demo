export type TicketStatus = 'open' | 'in_progress' | 'planned' | 'deployed';
export type TicketKind = 'bug' | 'improvement';
export type TicketPriority = 'low' | 'normal' | 'high' | 'urgent';

export interface TicketComment {
  id: number;
  ticket_id: number;
  user_id: number;
  username: string;
  body: string;
  created_at: string;
}

/** A row of GET /api/tickets. PATCH answers the same fields without `username` or `comments`. */
export interface Ticket {
  id: number;
  user_id: number;
  kind: TicketKind;
  priority?: TicketPriority;
  title: string;
  description: string;
  status: TicketStatus;
  created_at: string;
  updated_at: string;
  has_screenshot: boolean;
  username: string;
  comments?: TicketComment[];
}

export interface NewTicket {
  kind: TicketKind;
  priority?: TicketPriority;
  title: string;
  description: string;
  screenshot?: string;
}

export const STATUSES: Record<TicketStatus, string> = { open: '접수', in_progress: '진행 중', planned: '반영 예정', deployed: '배포 완료' };
export const STATUS_KEYS = Object.keys(STATUSES) as TicketStatus[];
export const NEXT_STATUS: Partial<Record<TicketStatus, TicketStatus>> = {
  open: 'in_progress',
  in_progress: 'planned',
  planned: 'deployed',
};
export const KINDS: Record<TicketKind, string> = { bug: '버그', improvement: '개선' };
export const PRIORITIES: Record<TicketPriority, string> = { urgent: '긴급', high: '높음', normal: '보통', low: '낮음' };
export const PRIORITY_KEYS = Object.keys(PRIORITIES) as TicketPriority[];
const PRIORITY_ORDER: Record<TicketPriority, number> = { urgent: 0, high: 1, normal: 2, low: 3 };

export const ticketPriority = (ticket: Pick<Ticket, 'priority'>): TicketPriority => ticket.priority ?? 'normal';

/** Unfinished urgent tickets first, then by priority and newest; deployed items go last. */
export function sortTickets(tickets: Ticket[]) {
  return [...tickets].sort((a, b) => {
    const aDone = Number(a.status === 'deployed');
    const bDone = Number(b.status === 'deployed');
    if (aDone !== bDone) return aDone - bDone;
    if (!aDone) {
      const diff = PRIORITY_ORDER[ticketPriority(a)] - PRIORITY_ORDER[ticketPriority(b)];
      if (diff !== 0) return diff;
    }
    return b.id - a.id;
  });
}

export const STATUS_BADGE: Record<TicketStatus, string> = {
  open: 'badge', in_progress: 'badge badge-accent', planned: 'badge badge-warning', deployed: 'badge badge-success',
};

/** Number active tickets 1..N from oldest to newest so deleted rows leave no gaps. */
export function activeTicketNumbers(tickets: Ticket[] | null) {
  const numbers = new Map<number, number>();
  if (!tickets) return numbers;
  const sorted = [...tickets].sort((a, b) => a.id - b.id);
  sorted.forEach((ticket, index) => numbers.set(ticket.id, index + 1));
  return numbers;
}

export function statusCounts(tickets: Ticket[] | null) {
  const counts: Record<TicketStatus, number> = { open: 0, in_progress: 0, planned: 0, deployed: 0 };
  if (!tickets) return counts;
  for (const ticket of tickets) counts[ticket.status] += 1;
  return counts;
}

export const SCREENSHOT_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
export const SCREENSHOT_MAX_BYTES = 5 * 1024 * 1024;
export const SCREENSHOT_ERROR = 'PNG, JPEG, WebP 이미지 1장을 5MB 이하로 첨부하세요.';

export const screenshotAllowed = (file: { type: string; size: number }) =>
  SCREENSHOT_TYPES.includes(file.type) && file.size <= SCREENSHOT_MAX_BYTES;

/** The file as base64 without the data-URL prefix, as POST /api/tickets expects. */
export function screenshotBase64(file: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result);
      resolve(result.slice(result.indexOf(',') + 1));
    };
    reader.onerror = () => reject(Error('스크린샷을 읽지 못했습니다. 파일을 다시 선택하세요.'));
    reader.readAsDataURL(file);
  });
}

const dateFormat = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'short' });
const dateTimeFormat = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'short', timeStyle: 'short' });
export const shortDate = (value: string) => dateFormat.format(new Date(value));
export const commentTime = (value: string) => dateTimeFormat.format(new Date(value));
export const ticketMeta = (ticket: Ticket) =>
  `${ticket.username} / 등록 ${shortDate(ticket.created_at)} / 갱신 ${shortDate(ticket.updated_at)}`;
