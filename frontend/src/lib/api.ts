/**
 * Fetch wrapper for the FastAPI backend.
 *
 * - Sends X-Label-User once the session is known, so the server can reject requests made
 *   after another account signed in from a different tab (HTTP 409).
 * - Redirects to /login on 401, keeping the current address in ?next=.
 * - Turns error responses into an Error whose message is the server's Korean detail text.
 */
let signedInUserId: number | null = null;

export function setApiUser(id: number | null) {
  signedInUserId = id;
}

export class ApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export function loginPath(next = location.pathname + location.search + location.hash) {
  return next && next !== '/' && !next.startsWith('/login') ? `/login?next=${encodeURIComponent(next)}` : '/login';
}

export async function api(url: string, options: RequestInit = {}): Promise<Response> {
  if (signedInUserId !== null) {
    const headers = new Headers(options.headers);
    headers.set('X-Label-User', String(signedInUserId));
    options = { ...options, headers };
  }
  const response = await fetch(url, options);
  if (response.status === 401 && !options.keepalive && !url.startsWith('/api/login') && !url.startsWith('/api/setup')) {
    location.replace(loginPath());
  }
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { detail?: string | { msg: string }[] };
    const detail = Array.isArray(body.detail) ? body.detail.map(e => e.msg).join(', ') : body.detail;
    throw new ApiError(detail || '서버 요청에 실패했습니다.', response.status);
  }
  return response;
}

export async function getJson<T>(url: string, options?: RequestInit): Promise<T> {
  return (await api(url, options)).json() as Promise<T>;
}

/** POST/PUT/PATCH/DELETE a JSON body. */
export function sendJson(url: string, method: string, body?: unknown, options: RequestInit = {}): Promise<Response> {
  return api(url, {
    ...options,
    method,
    headers: { 'Content-Type': 'application/json', ...options.headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));
