import { expect, test, type Page } from '@playwright/test';
import { mockApi, pageErrors } from './mock-api';

const ticket = (id: number, status: string, extra: Record<string, unknown> = {}) => ({
  id, user_id: 2, kind: 'improvement', title: `요청 ${id}`, description: `내용 ${id}\n둘째 줄`, status,
  created_at: '2026-01-02T01:00:00Z', updated_at: '2026-01-03T01:00:00Z', has_screenshot: false, username: 'member', ...extra,
});

// 1x1 transparent PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

const openForm = async (page: Page) => {
  await page.getByRole('button', { name: '요청 등록' }).click();
  return page.getByRole('dialog', { name: '개선 요청 등록' });
};

test('member files a request with a screenshot after the form checks', async ({ page }) => {
  const errors = pageErrors(page);
  let tickets = [ticket(1, 'open')];
  let posts = 0;
  const calls = await mockApi(page, {
    user: { id: 2, username: 'member', is_admin: false },
    routes: {
      'GET /api/tickets': () => tickets,
      'POST /api/tickets': request => {
        posts += 1;
        const body = request.postDataJSON() as { title: string };
        if (!body.title.trim()) return { status: 422, json: { detail: '제목과 내용을 확인하세요.' } };
        tickets = [ticket(2, 'open', { title: body.title, has_screenshot: true }), ...tickets];
        return { status: 201, json: tickets[0] };
      },
      'GET /api/tickets/2/screenshot': (_request, route) => route.fulfill({ status: 200, body: PNG, contentType: 'image/png' }),
    },
  });
  await page.goto('/tickets');
  await expect(page.getByText('요청 1')).toBeVisible();
  // Members cannot change status or delete.
  await page.getByText('요청 1').click();
  await expect(page.getByText('member / 등록')).toBeVisible();
  await expect(page.getByLabel('상태 변경')).toHaveCount(0);
  await page.getByLabel('상태', { exact: true }).selectOption('deployed');
  await expect(page.getByText('표시할 요청이 없습니다.')).toBeVisible();

  const form = await openForm(page);
  await expect(form.getByLabel('제목')).toBeFocused();
  // Required fields block the request.
  await form.getByRole('button', { name: '등록', exact: true }).click();
  expect(posts).toBe(0);

  // Wrong file type and size are refused without a request.
  const file = form.locator('input[type=file]');
  await file.setInputFiles({ name: 'notes.gif', mimeType: 'image/gif', buffer: PNG });
  await expect(form.getByRole('alert')).toHaveText('PNG, JPEG, WebP 이미지 1장을 5MB 이하로 첨부하세요.');
  await file.setInputFiles({ name: 'huge.png', mimeType: 'image/png', buffer: Buffer.alloc(5 * 1024 * 1024 + 1) });
  await expect(form.getByRole('alert')).toBeVisible();
  await file.setInputFiles({ name: 'shot.png', mimeType: 'image/png', buffer: PNG });
  await expect(form.getByRole('alert')).toHaveCount(0);
  await expect(form.getByRole('img', { name: '첨부할 스크린샷' })).toBeVisible();

  // Whitespace passes the browser check; the server's message is shown in the form.
  await form.getByLabel('유형').selectOption('bug');
  await form.getByLabel('제목').fill('   ');
  await form.getByLabel('내용').fill('라벨 미리보기가 잘립니다.');
  await form.getByRole('button', { name: '등록', exact: true }).click();
  await expect(form.getByRole('alert')).toHaveText('제목과 내용을 확인하세요.');

  await form.getByLabel('제목').fill('미리보기 잘림');
  await form.getByRole('button', { name: '등록', exact: true }).click();
  await expect(form).toBeHidden();
  await expect(page.getByRole('status').filter({ hasText: '요청을 등록했습니다.' })).toBeVisible();
  await expect(page.getByLabel('상태', { exact: true })).toHaveValue('');
  const body = calls.filter(call => call.method === 'POST' && call.path === '/api/tickets').at(-1)?.body as Record<string, string>;
  expect(body).toEqual({ kind: 'bug', title: '미리보기 잘림', description: '라벨 미리보기가 잘립니다.', screenshot: PNG.toString('base64') });

  await page.getByText('미리보기 잘림').click();
  const link = page.getByRole('link', { name: '첨부 스크린샷 원본 열기' });
  await expect(link).toHaveAttribute('href', '/api/tickets/2/screenshot');
  await expect(link).toHaveAttribute('target', '_blank');

  // The next form starts empty.
  await openForm(page);
  await expect(page.getByLabel('제목')).toHaveValue('');
  await expect(page.getByRole('img', { name: '첨부할 스크린샷' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('admin changes status and sees conflicts', async ({ page }) => {
  const errors = pageErrors(page);
  let conflict = false;
  const calls = await mockApi(page, {
    routes: {
      'GET /api/tickets': [ticket(3, 'open'), ticket(4, 'planned')],
      'PATCH /api/tickets/3': request => {
        if (conflict) return { status: 409, json: { detail: '티켓이 변경됐습니다. 목록을 새로고침하세요.' } };
        const { status } = request.postDataJSON() as { status: string };
        const { username: _ignored, ...rest } = ticket(3, status, { updated_at: '2026-01-06T01:00:00Z' });
        return rest;
      },
    },
  });
  await page.goto('/tickets');
  await page.getByText('요청 3').click();
  const entry = page.locator('details', { hasText: '요청 3' });
  await entry.getByLabel('상태 변경').selectOption('in_progress');
  await expect(page.getByRole('status').filter({ hasText: '#3 상태를 변경했습니다.' })).toBeVisible();
  await expect(entry.locator('summary')).toContainText('진행 중');
  await expect(entry).toContainText('member / 등록');
  expect(calls.find(call => call.method === 'PATCH')?.body).toEqual({ status: 'in_progress', previous_status: 'open' });

  conflict = true;
  await entry.getByLabel('상태 변경').selectOption('deployed');
  await expect(page.getByRole('status').filter({ hasText: '티켓이 변경됐습니다. 목록을 새로고침하세요.' })).toBeVisible();
  await expect(entry.getByLabel('상태 변경')).toHaveValue('in_progress');
  expect(calls.filter(call => call.method === 'PATCH').at(-1)?.body).toEqual({ status: 'deployed', previous_status: 'in_progress' });

  // A status change moves the ticket out of a filtered view.
  conflict = false;
  await page.getByLabel('상태', { exact: true }).selectOption('in_progress');
  await expect(page.locator('details')).toHaveCount(1);
  await page.locator('details', { hasText: '요청 3' }).getByLabel('상태 변경').selectOption('planned');
  await expect(page.getByText('표시할 요청이 없습니다.')).toBeVisible();
  expect(errors).toEqual([]);
});

test('admin deletes a request after confirming in the app dialog', async ({ page }) => {
  let tickets = [ticket(5, 'open'), ticket(6, 'deployed')];
  const calls = await mockApi(page, {
    routes: {
      'GET /api/tickets': () => tickets,
      'DELETE /api/tickets/5': () => { tickets = tickets.filter(t => t.id !== 5); return { id: 5 }; },
    },
  });
  page.on('dialog', () => { throw Error('window dialogs must not be used'); });
  await page.goto('/tickets');
  await page.getByText('요청 5').click();
  await page.getByRole('button', { name: '#5 개선 요청 삭제' }).click();
  await expect(page.locator('#dialog-message')).toHaveText('#5 요청 5을(를) 삭제할까요? 삭제한 요청은 복구할 수 없습니다.');
  await page.locator('#dialog-cancel').click();
  expect(calls.some(call => call.method === 'DELETE')).toBe(false);

  await page.getByRole('button', { name: '#5 개선 요청 삭제' }).click();
  await page.locator('#dialog-confirm').click();
  await expect(page.getByRole('status').filter({ hasText: '#5 개선 요청을 삭제했습니다.' })).toBeVisible();
  await expect(page.locator('summary', { hasText: '요청 5' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '새로고침' })).toBeFocused();
});
