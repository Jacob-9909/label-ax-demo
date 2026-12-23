import type { Page, Request, Route } from '@playwright/test';

export type Handler = (request: Request, route: Route) => unknown | Promise<unknown>;

type MockBody = string | number | boolean | null | readonly unknown[] | { [key: string]: unknown };

export interface MockOptions {
  user?: { id: number; username: string; is_admin: boolean } | null;
  /** 'METHOD /api/path' → JSON body, or a function returning one. A Response-like { status, json } object sets the status. */
  routes?: Record<string, MockBody | Handler>;
}

export interface MockCall { method: string; path: string; search: string; body: unknown }

/**
 * Intercept every /api request. Unknown routes answer 404 so a missing mock fails loudly.
 * Returns the list of calls, in order, for assertions.
 */
export async function mockApi(page: Page, { user = { id: 1, username: 'admin', is_admin: true }, routes = {} }: MockOptions = {}) {
  const calls: MockCall[] = [];
  const table: Record<string, MockBody | Handler> = {
    'GET /api/session': { user, setup: false },
    'GET /api/workspace': { revision: 1, rows: [], settings: { width: 90, height: 52, font_size: 9 }, source_name: null, sources: [], updated_at: '2026-01-05T00:00:00Z' },
    'GET /api/templates': [],
    'GET /api/shares': [],
    'POST /api/draft-history': { status: 204 },
    ...routes,
  };
  await page.route('**/DemoHangul.woff2', route => route.fulfill({ status: 404, body: '' }));
  await page.route('**/api/**', async route => {
    const request = route.request();
    const url = new URL(request.url());
    let body: unknown = request.postData();
    try { body = request.postDataJSON(); } catch { /* multipart or empty */ }
    calls.push({ method: request.method(), path: url.pathname, search: url.search, body });
    const key = `${request.method()} ${url.pathname}`;
    if (!(key in table)) return route.fulfill({ status: 404, json: { detail: `mock 없음: ${key}` } });
    let result: unknown = table[key];
    if (typeof result === 'function') result = await (result as Handler)(request, route);
    if (result === undefined) return; // handler fulfilled the route itself
    if (result && typeof result === 'object' && 'status' in result && Object.keys(result).every(k => k === 'status' || k === 'json' || k === 'body' || k === 'contentType')) {
      const r = result as { status: number; json?: unknown; body?: string | Buffer; contentType?: string };
      if (r.json !== undefined) return route.fulfill({ status: r.status, json: r.json });
      return route.fulfill({ status: r.status, body: r.body ?? '', contentType: r.contentType });
    }
    return route.fulfill({ status: 200, json: result });
  });
  return calls;
}

/** Collect uncaught page errors; assert it is empty at the end of a test. */
export function pageErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  return errors;
}
