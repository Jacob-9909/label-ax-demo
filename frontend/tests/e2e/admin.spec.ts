import { expect, test, type Page } from '@playwright/test';
import { mockApi, pageErrors, type MockCall } from './mock-api';

/** The usage response of tests/frontend/test_admin.cjs, by period. */
function usage(days: number, byAccount: boolean) {
  const daily = Array.from({ length: days }, (_, i) => ({
    active_users: i % 5, calls: i % 16, labels: i * 4, day: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10),
    succeeded: (i * 7) % 17, failed: i % 3, client_errors: i % 3, server_errors: i === days - 1 ? 1 : 0,
  }));
  return {
    label_calendar: Array.from({ length: 365 }, (_, i) => ({ day: new Date(Date.UTC(2025, 0, 31 + i)).toISOString().slice(0, 10), labels: i % 29 })),
    last_hour: { calls: 4, client_errors: 1, server_errors: 1 },
    last_24h: { calls: 12, client_errors: 2, server_errors: 1 },
    last_server_error: '2026-01-30T01:00:00Z',
    last_pdf: null, checked_at: '2026-01-30T04:00:00Z', db_latency_ms: 12,
    checks: [
      { id: 'db', label: 'PostgreSQL', ok: true, detail: '응답 12 ms' },
      { id: 'ocr_model', label: 'OCR 탐지 모델', ok: true, detail: 'PP-OCRv6 모델 파일 확인됨' },
      { id: 'pdf_font', label: 'PDF 한글 폰트', ok: true, detail: '한글 폰트 준비됨' },
    ],
    previous: days === 90 ? null : { calls: 200, active_users: 4, labels: 1000 },
    hourly: [{ weekday: 1, hour: 10, calls: 80 }, { weekday: 4, hour: 17, calls: 45 }],
    template_usage: [{ template_key: '1', name: '굿즈', vendor: '인쇄사', labels: 310 }, { template_key: 'default', labels: 100 }],
    untracked_labels: 10, p95: 230,
    error_summary: [
      { event: 'pdf_create', method: 'POST', target: '/api/render', status: 503, error_code: 'db_unavailable', count: 2, last_at: '2026-01-30T01:00:00Z', sample_detail: 'PostgreSQL 연결에 실패했습니다.' },
    ],
    errors: [
      { event: 'pdf_create', method: 'POST', target: '/api/render', status: 503, username: 'manager', duration_ms: 789, error_code: 'db_unavailable', error_detail: 'PostgreSQL 연결에 실패했습니다.', request_id: 'a1b2c3d4e5f6', recorded_at: '2026-01-30T01:00:00Z' },
      { event: 'product_import', method: 'POST', target: '/api/import', status: 400, username: 'editor', duration_ms: 42, error_code: 'bad_request', error_detail: '파일 형식을 확인하세요.', request_id: 'f6e5d4c3b2a1', recorded_at: '2026-01-30T00:30:00Z' },
    ],
    range_start: daily[0].day, range_end: daily.at(-1)!.day,
    accounts: [{ id: 2, username: 'editor', active: true }, { id: 3, username: 'manager', active: true }],
    account_days: daily.flatMap((row, i) => [{ day: row.day, user_id: 2, calls: (i % 5) + 1 }, { day: row.day, user_id: 3, calls: (i % 7) + 1 }]),
    recent_mix: [{ event: 'pdf_create', week: 7, month: 20 }, { event: 'workspace_save', week: 2, month: 17 }],
    enabled_accounts: 8, active_users: 5, calls: 240, failed: 14, labels: byAccount ? 300 : 1267, templates: 12, open_tickets: 3, daily,
    users: [{ id: 2, username: 'editor', imports: 4, template_actions: 5, pdfs: 7, forecasts: 1, calls: 30, failed: 2, last_at: '2026-01-29T12:13:09Z' }],
    features: [
      { event: 'pdf_create', median: 50, p95: 230, server_errors: 1, calls: 72, succeeded: 70, failed: 2 },
      { event: 'product_import', median: 10, p95: 120, server_errors: 0, calls: 15, succeeded: 12, failed: 3 },
    ],
    recent: [{ event: 'pdf_create', username: 'editor', status: 200, duration_ms: 278, recorded_at: '2026-01-29T12:13:09Z' }],
  };
}

async function openDashboard(page: Page) {
  const calls: MockCall[] = await mockApi(page, {
    routes: {
      'GET /api/admin/usage': (request: { url: () => string }) => {
        const url = new URL(request.url());
        return usage(Number(url.searchParams.get('days')) || 30, url.searchParams.has('user_id'));
      },
    },
  });
  // Record which chart marks play their entrance animation.
  await page.addInitScript(() => {
    const animate = Element.prototype.animate;
    (window as unknown as { chartEntrances: string[] }).chartEntrances = [];
    Element.prototype.animate = function (this: Element, ...args: Parameters<Element['animate']>) {
      if (this.matches('path.account-mark,.account-bars,.label-calendar')) {
        (window as unknown as { chartEntrances: string[] }).chartEntrances.push(this.getAttribute('class') ?? '');
      }
      return animate.apply(this, args);
    };
  });
  await page.goto('/admin');
  await expect(page.locator('.admin-metrics')).toBeVisible();
  return calls;
}

const entrances = (page: Page) => page.evaluate(() => (window as unknown as { chartEntrances: string[] }).chartEntrances);
const usageCalls = (calls: MockCall[]) => calls.filter(call => call.path === '/api/admin/usage').map(call => call.search);
const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test.use({ hasTouch: true, viewport: { width: 1280, height: 1050 } });

test('admin dashboard renders KPIs, charts, tooltips and the three views', async ({ page }) => {
  const errors = pageErrors(page);
  const calls = await openDashboard(page);
  await expect(page).toHaveTitle('관리자 현황 | 라벨 작업실');
  expect(usageCalls(calls).at(-1)).toBe('?days=30');
  expect(await entrances(page)).toEqual(['account-mark', 'account-mark', 'account-bars']);

  const filters = page.getByRole('group', { name: '조회 설정' });
  await expect(filters.locator('#usage-period')).toHaveText('2026-01-01 ~ 2026-01-30 (한국 시간)');
  await expect(page.locator('#usage-comparison')).toHaveText('직전 30일 대비');
  await expect(page.locator('.admin-metrics .metric-spark')).toHaveCount(3);
  await expect(page.locator('.admin-metric').filter({ hasText: '생성 라벨' }).locator('.metric-value')).toHaveText('1,267장');
  await expect(page.locator('.admin-metric').filter({ hasText: '미완료 개선 요청' }).getByRole('link', { name: '요청 목록' })).toHaveAttribute('href', '/tickets');

  const accountsPlot = page.getByRole('slider', { name: '계정별 작업 비교' });
  const trendPlot = page.getByRole('slider', { name: '일별 작업량' });
  await expect(trendPlot.locator('rect')).toHaveCount(60);
  await expect(accountsPlot.locator('path.account-mark')).toHaveCount(2);
  expect(await accountsPlot.locator('path.account-mark').first().getAttribute('d')).toMatch(/ C /);
  await expect(accountsPlot.locator('.account-area')).toHaveCount(1);
  await expect(page.locator('.usage-pies strong > span')).toHaveText(['9건', '37건']);
  await expect(page.locator('.usage-pie-caption b')).toHaveText(['77.8%', '54.1%']);
  await expect(page.getByRole('tabpanel').locator('.chart-headline').nth(1)).toContainText('최다 요청');

  // Pointer and keyboard inspection share one tooltip and move the cursor in both account charts.
  const tip = page.locator('.usage-tooltip');
  const width = (await accountsPlot.boundingBox())!.width;
  await accountsPlot.hover({ position: { x: width * 0.1, y: 70 } });
  await expect(tip).toHaveText(/2026-01-01.*총 2건/);
  await expect(page.locator('.usage-plot g[visibility=visible]')).toHaveCount(2);
  await accountsPlot.press('End');
  await expect(tip).toHaveText(/2026-01-30.*총 7건/);
  await expect(accountsPlot).toHaveAttribute('aria-valuenow', '30');
  await expect(accountsPlot).toHaveAttribute('aria-valuetext', /2026-01-30.*총 7건, manager 2건, editor 5건/);
  await accountsPlot.press('ArrowLeft');
  await expect(tip).toHaveText(/2026-01-29/);
  await accountsPlot.press('Escape');
  await expect(tip).toBeHidden();
  await page.locator('.usage-bars li').first().hover();
  await expect(tip).toHaveText(/70건/);
  await page.locator('.usage-pies li').first().hover();
  await expect(tip).toHaveText(/77.8%[\s\S]*54.1%/);
  await expect(page.locator('.usage-pie .active')).toHaveCount(2);
  await page.mouse.move(0, 0);

  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 850 });
    expect(await noOverflow(page), 'page overflow at ' + width).toBe(true);
    const heights = await page.locator('#admin-view-overview > section').evaluateAll(cards => cards.map(card => (card as HTMLElement).offsetHeight));
    if (width === 1280) {
      expect(heights[0]).toBe(heights[1]);
      expect(heights[2]).toBe(heights[3]);
    }
    await trendPlot.scrollIntoViewIfNeeded();
    await trendPlot.tap();
    await expect(tip).toBeVisible();
    await page.keyboard.press('Escape');

    await page.getByRole('tab', { name: '업무 분석' }).click();
    const workload = page.locator('#admin-view-workload');
    await expect(workload.locator('.chart-caption').first()).toHaveText(/월요일 80건/);
    await workload.getByRole('group', { name: '요일별 요청 건수' }).getByRole('button').first().focus();
    await expect(workload.locator('.chart-caption').first()).toHaveText(/10시/);
    const dateCell = workload.getByRole('group', { name: '날짜별 라벨 생성량' }).getByRole('button').first();
    await expect(dateCell).toHaveAttribute('aria-label', /2025-01-31.*0장/);
    await dateCell.focus();
    await expect(workload.locator('.chart-caption').nth(1)).toHaveText(/2025-01-31.*0장/);
    await expect(workload.locator('.template-rank')).toContainText('310장');
    expect(await noOverflow(page)).toBe(true);

    await page.getByRole('tab', { name: /운영 상태/ }).click();
    await expect(page.locator('.health-verdict')).toContainText('장애 의심');
    await expect(page.locator('.health-checks')).toContainText('12 ms');
    await expect(page.locator('.health-checks')).toContainText('OCR 탐지 모델');
    await expect(page.locator('.health-summary')).toContainText('전체 1시간 1건 / 24시간 1건');
    await expect(page.locator('.health-summary')).toContainText('230 ms');
    await expect(page.getByRole('region', { name: '오류 유형별 집계' })).toContainText('DB 연결 오류');
    await expect(page.locator('.health-daily-list')).toContainText('5xx 1');
    const errorTable = page.getByRole('region', { name: '최근 오류' });
    await expect(errorTable).toContainText('POST /api/render');
    await expect(errorTable).toContainText('a1b2c3d4e5f6');
    await expect(errorTable).toContainText('PostgreSQL 연결에 실패했습니다.');
    await expect(errorTable.locator('tbody tr')).toHaveCount(1);
    await page.getByRole('button', { name: /^전체/ }).click();
    await expect(errorTable.locator('tbody tr')).toHaveCount(2);
    await page.getByRole('button', { name: /5xx 서버 오류/ }).click();
    await expect(errorTable.locator('tbody tr')).toHaveCount(1);
    expect(await noOverflow(page)).toBe(true);
    await page.getByRole('tab', { name: '사용 개요' }).click();
  }
  await expect(page.getByRole('tab', { name: /운영 상태/ })).toContainText('5xx 1');
  await expect(page.locator('.delta').nth(1)).toHaveText(/^\+20\.0%/);
  expect(errors).toEqual([]);
});

test('period and account filters reload the usage', async ({ page }) => {
  const errors = pageErrors(page);
  const calls = await openDashboard(page);
  await page.getByRole('combobox', { name: '조회 기간' }).selectOption('90');
  await expect(page.locator('#usage-period')).toHaveText('2026-01-01 ~ 2026-03-31 (한국 시간)');
  expect(usageCalls(calls).at(-1)).toBe('?days=90');
  await expect(page.locator('.delta')).toHaveCount(0);
  await expect(page.locator('#usage-comparison')).toHaveText('');
  await expect(page.getByRole('slider', { name: '계정별 작업 비교' })).toHaveAttribute('aria-valuemax', '90');
  await page.getByRole('tab', { name: '업무 분석' }).click();
  const calendar = page.getByRole('group', { name: '날짜별 라벨 생성량' });
  await expect(calendar.getByRole('button')).toHaveCount(365);
  await expect(page.locator('.calendar-key > span')).toHaveText(['0장', '1~7장', '8~14장', '15~21장', '22~28장']);
  await expect(page.locator('.calendar-foot small')).toHaveText('2025-01-31 ~ 2026-01-30');

  await page.getByRole('tab', { name: '사용 개요' }).click();
  await page.getByRole('combobox', { name: '조회 기간' }).selectOption('7');
  await expect(page.locator('#usage-comparison')).toHaveText('직전 7일 대비');
  await expect(page.getByRole('slider', { name: '일별 작업량' }).locator('rect')).toHaveCount(14);
  await expect(page.locator('.usage-pies strong > span')).toHaveText(['9건', '37건']);

  // Clicking an account name in the numbers table drills down to that account.
  await page.getByText('계정별 수치 보기').click();
  await page.getByRole('region', { name: '계정별 작업 비교' }).getByRole('button', { name: 'editor' }).click();
  await expect(page.getByRole('combobox', { name: '계정', exact: true })).toHaveValue('2');
  await expect(page.getByRole('combobox', { name: '계정', exact: true })).toBeFocused();
  await expect(page.locator('.admin-metric').filter({ hasText: '생성 라벨' }).locator('.metric-value')).toHaveText('300장');
  expect(usageCalls(calls).at(-1)).toBe('?days=7&user_id=2');

  await page.getByRole('button', { name: '새로고침' }).click();
  await expect.poll(() => usageCalls(calls).filter(search => search === '?days=7&user_id=2').length).toBeGreaterThan(1);
  expect(errors).toEqual([]);
});

test('calendar cells move with the arrow keys', async ({ page }) => {
  await openDashboard(page);
  await page.getByRole('tab', { name: '업무 분석' }).click();
  const calendar = page.getByRole('group', { name: '날짜별 라벨 생성량' });
  await expect(calendar.locator('button[tabindex="0"]')).toHaveAttribute('aria-label', /2026-01-30/);
  await calendar.locator('button[tabindex="0"]').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator(':focus')).toHaveAttribute('aria-label', /2026-01-23/);
  await page.keyboard.press('ArrowUp');
  await expect(page.locator(':focus')).toHaveAttribute('aria-label', /2026-01-22/);
  await page.keyboard.press('Home');
  await expect(page.locator(':focus')).toHaveAttribute('aria-label', /2025-01-31/);
});

test('view tabs follow the arrow keys', async ({ page }) => {
  await openDashboard(page);
  await page.getByRole('tab', { name: '사용 개요' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('tab', { name: '업무 분석' })).toBeFocused();
  await expect(page.getByRole('tab', { name: '업무 분석' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#admin-view-workload')).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#admin-view-overview')).toBeVisible();
});

test('charts skip the entrance animation when motion is reduced', async ({ page }) => {
  const errors = pageErrors(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openDashboard(page);
  await page.getByRole('tab', { name: '업무 분석' }).click();
  await expect(page.locator('.label-calendar')).toBeVisible();
  expect(await entrances(page)).toEqual([]);
  expect(errors).toEqual([]);
});

test('a failed request shows the reason', async ({ page }) => {
  await mockApi(page, { routes: { 'GET /api/admin/usage': { status: 500, json: { detail: 'boom' } } } });
  await page.goto('/admin');
  await expect(page.getByRole('alert')).toHaveText('사용량을 불러오지 못했습니다.');
  await expect(page.locator('.admin-metrics')).toHaveCount(0);
});

test('a forbidden request says it is for administrators', async ({ page }) => {
  await mockApi(page, { routes: { 'GET /api/admin/usage': { status: 403, json: { detail: '관리자만 사용할 수 있습니다.' } } } });
  await page.goto('/admin');
  await expect(page.getByRole('alert')).toHaveText('관리자만 볼 수 있습니다.');
});

test('members are sent back to the workspace', async ({ page }) => {
  await mockApi(page, { user: { id: 2, username: 'member', is_admin: false } });
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/products$/);
});
