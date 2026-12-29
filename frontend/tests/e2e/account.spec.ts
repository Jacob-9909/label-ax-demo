import { expect, test } from '@playwright/test';
import { mockApi, pageErrors } from './mock-api';

const admin = { id: 1, username: 'admin', is_admin: true };

test('signed-out home presents the guide and login together on mobile', async ({ page }) => {
  await mockApi(page, { user: null });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('인쇄용 라벨까지');
  await expect(page.getByRole('button', { name: '로그인' })).toBeInViewport();
  await expect(page.getByRole('region', { name: '라벨 만드는 방법' }).getByRole('listitem')).toHaveCount(3);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
});

test('login sends the visitor on to a same-site next address', async ({ page }) => {
  const errors = pageErrors(page);
  let user: typeof admin | null = null;
  const calls = await mockApi(page, {
    user: null,
    routes: {
      'GET /api/session': () => ({ user, setup: false }),
      'POST /api/login': () => { user = admin; return admin; },
      'GET /api/tickets': [],
    },
  });
  await page.goto('/login?next=%2Ftickets%3Fx%3D1');
  await expect(page.getByRole('heading', { name: '로그인' })).toBeVisible();
  // Signed out, the header shows only the brand.
  await expect(page.getByRole('navigation', { name: '서비스 메뉴' })).toHaveCount(0);
  await page.getByLabel('아이디').fill('admin');
  await page.getByLabel('비밀번호').fill('correct-horse-1');
  await page.getByRole('button', { name: '로그인' }).click();
  await expect(page).toHaveURL(/\/tickets\?x=1$/);
  await expect(page.getByRole('heading', { name: '개선 요청' })).toBeVisible();
  expect(calls.find(call => call.path === '/api/login')?.body).toEqual({ username: 'admin', password: 'correct-horse-1' });
  expect(errors).toEqual([]);
});

test('a wrong password shows the server message and stays on the form', async ({ page }) => {
  await mockApi(page, {
    user: null,
    routes: { 'POST /api/login': { status: 401, json: { detail: '아이디 또는 비밀번호를 확인하세요.' } } },
  });
  await page.goto('/login');
  await page.getByLabel('아이디').fill('admin');
  await page.getByLabel('비밀번호').fill('wrong-password');
  await page.getByRole('button', { name: '로그인' }).click();
  await expect(page.getByRole('alert')).toHaveText('아이디 또는 비밀번호를 확인하세요.');
  await expect(page).toHaveURL(/\/login$/);
});

test('first-admin setup ignores a next address on another site', async ({ page }) => {
  let user: typeof admin | null = null;
  const calls = await mockApi(page, {
    user: null,
    routes: {
      'GET /api/session': () => ({ user, setup: !user }),
      'POST /api/setup': () => { user = admin; return admin; },
    },
  });
  await page.goto('/login?next=%2F%2Fevil.example%2Fx');
  await expect(page.getByRole('heading', { name: '첫 관리자 등록' })).toBeVisible();
  await expect(page.getByText('처음 사용하는 작업실입니다.')).toBeVisible();
  await expect(page.getByLabel('비밀번호')).toHaveAttribute('autocomplete', 'new-password');
  await page.getByLabel('아이디').fill('owner');
  await page.getByLabel('비밀번호').fill('long-enough-pass');
  await page.getByRole('button', { name: '관리자 계정 만들기' }).click();
  await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/products$/);
  expect(calls.some(call => call.path === '/api/setup')).toBe(true);
  expect(calls.some(call => call.path === '/api/login')).toBe(false);
});

test('signed-in visitors on /login continue to next, signed-out visitors on /account go to /login', async ({ page }) => {
  await mockApi(page, { routes: { 'GET /api/tickets': [] } });
  await page.goto('/login?next=%2Ftickets');
  await expect(page).toHaveURL(/\/tickets$/);

  const other = await page.context().newPage();
  await mockApi(other, { user: null });
  await other.goto('/account');
  await expect(other).toHaveURL(/\/login$/);
});

test('admin creates and disables an account, restores a template and filters activity', async ({ page }) => {
  const errors = pageErrors(page);
  const accounts = [{ id: 1, username: 'admin', is_admin: true, active: true }];
  let trash = [{ id: 7, revision: 3, vendor: '한빛', name: '기본 라벨', deleted_at: '2026-01-04T03:00:00Z' }];
  const calls = await mockApi(page, {
    routes: {
      'GET /api/users': () => accounts,
      'POST /api/users': request => {
        const body = request.postDataJSON() as { username: string; is_admin: boolean };
        const added = { id: 2, username: body.username, is_admin: body.is_admin, active: true };
        accounts.push(added);
        return added;
      },
      'PATCH /api/users/2': request => {
        accounts[1].active = (request.postDataJSON() as { active: boolean }).active;
        return { active: accounts[1].active };
      },
      'GET /api/trash': () => trash,
      'POST /api/templates/7/restore': () => { trash = []; return { id: 7 }; },
      'GET /api/activity': request => (new URL(request.url()).searchParams.get('user_id') === '2'
        ? [{ id: 5, kind: 'user_create', recorded_at: '2026-01-05T01:00:00Z', username: 'worker', target: null }]
        : [{ id: 4, kind: 'template_delete', recorded_at: '2026-01-04T03:00:00Z', username: 'admin', target: '기본 라벨' }]),
    },
  });
  await page.goto('/account');
  await expect(page.getByRole('heading', { name: 'admin / 관리자' })).toBeVisible();
  await expect(page.getByText('템플릿 삭제 / 기본 라벨')).toBeVisible();

  const form = page.getByRole('form', { name: '새 계정' });
  await form.getByLabel('아이디').fill('worker');
  await form.getByLabel('비밀번호').fill('worker-pass-1');
  await form.getByLabel('권한').selectOption('admin');
  await form.getByRole('button', { name: '계정 만들기' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'worker 계정을 만들었습니다.' })).toBeVisible();
  expect(calls.find(call => call.method === 'POST' && call.path === '/api/users')?.body)
    .toEqual({ username: 'worker', password: 'worker-pass-1', is_admin: true });
  await expect(form.getByLabel('아이디')).toHaveValue('');
  await expect(form.getByLabel('권한')).toHaveValue('member');

  const list = page.getByRole('list', { name: '계정 목록' });
  await expect(list.getByRole('listitem').first()).toContainText('내 계정');
  await list.getByRole('button', { name: 'worker 계정 비활성화' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('worker 계정을 비활성화하면 로그인 중인 세션도 종료됩니다. 계속할까요?');
  await page.getByRole('button', { name: '취소' }).click();
  expect(calls.some(call => call.method === 'PATCH')).toBe(false);
  await list.getByRole('button', { name: 'worker 계정 비활성화' }).click();
  await page.locator('#dialog-confirm').click();
  await expect(list.getByRole('listitem').nth(1)).toContainText('비활성');
  await expect(list.getByRole('button', { name: 'worker 계정 활성화' })).toBeVisible();
  expect(calls.find(call => call.method === 'PATCH')?.body).toEqual({ active: false });

  await page.getByRole('button', { name: '한빛 / 기본 라벨 템플릿 복원' }).click();
  await expect(page.getByText('기본 라벨 템플릿을 복원했습니다.')).toBeVisible();
  await expect(page.getByText('삭제한 템플릿이 없습니다.')).toBeVisible();
  expect(calls.find(call => call.path === '/api/templates/7/restore')?.search).toBe('?revision=3');

  await page.getByLabel('작업자').selectOption({ label: 'worker' });
  await expect(page.getByText('계정 생성')).toBeVisible();
  expect(calls.at(-1)?.search).toBe('?user_id=2');
  expect(errors).toEqual([]);
});

test('members see their own trash and activity without account management', async ({ page }) => {
  await mockApi(page, {
    user: { id: 2, username: 'member', is_admin: false },
    routes: { 'GET /api/trash': [], 'GET /api/activity': [] },
  });
  await page.goto('/account');
  await expect(page.getByRole('heading', { name: 'member / 일반 사용자' })).toBeVisible();
  await expect(page.getByText('아직 작업 이력이 없습니다.')).toBeVisible();
  await expect(page.getByRole('heading', { name: '계정 관리' })).toHaveCount(0);
  await expect(page.getByLabel('작업자')).toHaveCount(0);
});

test('logout returns to the login page', async ({ page }) => {
  let user: typeof admin | null = admin;
  await mockApi(page, {
    routes: {
      'GET /api/session': () => ({ user, setup: false }),
      'POST /api/logout': () => { user = null; return { status: 204 }; },
      'GET /api/users': [], 'GET /api/trash': [], 'GET /api/activity': [],
    },
  });
  await page.goto('/account');
  await page.getByRole('button', { name: '로그아웃' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole('heading', { name: '로그인' })).toBeVisible();
});

test('registration waits for admin approval without signing in', async ({ page }) => {
  const calls = await mockApi(page, { user: null, routes: { 'POST /api/register': { status: 204 } } });
  await page.goto('/login');
  await page.getByRole('button', { name: '회원가입' }).click();
  await page.getByLabel('아이디').fill('newmember');
  await page.getByLabel('비밀번호').fill('new-member-test');
  await page.getByRole('button', { name: '가입 신청' }).click();
  await expect(page.getByText('가입을 신청했습니다. 관리자 승인 후 로그인할 수 있습니다.')).toBeVisible();
  expect(calls.filter(call => call.method === 'POST').map(call => call.path)).toEqual(['/api/register']);
});

test('password change checks confirmation before submitting and clears the form', async ({ page }) => {
  const calls = await mockApi(page, {
    user: { id: 2, username: 'member', is_admin: false },
    routes: { 'GET /api/trash': [], 'GET /api/activity': [], 'POST /api/account/password': { status: 204 } },
  });
  await page.goto('/account');
  const current = page.getByLabel('현재 비밀번호');
  const confirm = page.getByLabel('새 비밀번호 확인');
  const submit = page.getByRole('button', { name: '비밀번호 변경' });
  await current.fill('current-test-password');
  await page.getByLabel('새 비밀번호', { exact: true }).fill('changed-test-password');
  await confirm.fill('mismatch-test-password');
  await submit.click();
  await expect(page.getByText('새 비밀번호와 확인 값이 일치하지 않습니다.')).toBeVisible();
  expect(calls.some(call => call.path === '/api/account/password')).toBe(false);
  await confirm.fill('changed-test-password');
  await submit.click();
  await expect(page.getByText('비밀번호를 변경했습니다.')).toBeVisible();
  await expect(current).toHaveValue('');
  expect(calls.find(call => call.path === '/api/account/password')?.body).toEqual({
    current_password: 'current-test-password', new_password: 'changed-test-password',
  });
});
