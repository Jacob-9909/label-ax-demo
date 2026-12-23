export type TicketStatus = 'open' | 'in_progress' | 'planned' | 'deployed';
export type TicketKind = 'bug' | 'improvement';

/** A row of GET /api/tickets. PATCH answers the same fields without `username`. */
export interface Ticket {
  id: number;
  user_id: number;
  kind: TicketKind;
  title: string;
  description: string;
  status: TicketStatus;
  created_at: string;
  updated_at: string;
  has_screenshot: boolean;
  username: string;
}

export interface NewTicket {
  kind: TicketKind;
  title: string;
  description: string;
  screenshot?: string;
}

export const STATUSES: Record<TicketStatus, string> = { open: '접수', in_progress: '진행 중', planned: '반영 예정', deployed: '배포 완료' };
export const KINDS: Record<TicketKind, string> = { bug: '버그', improvement: '개선' };

export const STATUS_BADGE: Record<TicketStatus, string> = {
  open: 'badge', in_progress: 'badge badge-accent', planned: 'badge badge-warning', deployed: 'badge badge-success',
};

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
export const ticketMeta = (ticket: Ticket) =>
  `${ticket.username} / 등록 ${dateFormat.format(new Date(ticket.created_at))} / 갱신 ${dateFormat.format(new Date(ticket.updated_at))}`;
