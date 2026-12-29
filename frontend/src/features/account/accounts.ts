import { ApiError, errorMessage } from '@/lib/api';

/** A row of GET /api/users (admins only). */
export interface Account {
  id: number;
  username: string;
  is_admin: boolean;
  active: boolean;
  pending_approval?: boolean;
}

/** A row of GET /api/activity. */
export interface ActivityEvent {
  id: number;
  kind: string;
  recorded_at: string;
  username: string | null;
  target: string | null;
}

/** A row of GET /api/trash: the signed-in user's deleted templates. */
export interface TrashItem {
  id: number;
  revision: number;
  vendor: string;
  name: string;
  deleted_at: string;
}

export const ACTION_LABELS: Record<string, string> = {
  workspace: '상품 작업 저장', product_import: '상품 PDF 가져오기', table_import: '상품표 가져오기',
  design_import: '디자인 가져오기', draft: '초안 저장', print: 'PDF 생성',
  template_create: '템플릿 생성', template: '템플릿 수정', template_restore: '템플릿 복원',
  template_delete: '템플릿 삭제', user_create: '계정 생성', user_register: '가입 신청', user_disable: '계정 비활성화', user_enable: '계정 활성화',
};

export const roleName = (user: { is_admin: boolean }) => (user.is_admin ? '관리자' : '일반 사용자');

export const USERNAME_PATTERN = '[a-zA-Z0-9_.\\-]+';
export const USERNAME_TITLE = '영문, 숫자, 마침표, 밑줄, 하이픈으로 3~32자';

/**
 * The `next` address to open after signing in, when it is a path on this site.
 * Rejects other origins (`//host`, `/\host`) and the login page itself.
 */
export function safeNext(value: string | null): string | null {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return null;
  if (value === '/login' || value.startsWith('/login?') || value.startsWith('/login#') || value.startsWith('/login/')) return null;
  return value;
}

/**
 * Error text for the account screen. Validation errors (422) carry no Korean detail, so they get the
 * legacy page's fallback, which names the credential rules.
 */
export function accountError(error: unknown) {
  if (error instanceof ApiError && error.status === 422) return '아이디와 비밀번호 형식을 확인하세요.';
  return errorMessage(error);
}
