import { expect, test, type Locator } from '@playwright/test';
import { mockApi, pageErrors } from './mock-api';

test('header shows the workflow steps and service menu', async ({ page }) => {
  const errors = pageErrors(page);
  await mockApi(page);
  await page.goto('/products');
  await expect(page.getByRole('navigation', { name: '작업 단계' }).getByRole('link')).toHaveText(['1상품 준비', '2템플릿 관리', '3라벨 인쇄', '4작업 저장소']);
  const sidebar = page.locator('header.app-header');
  const workspace = sidebar.getByRole('link', { name: '작업실', exact: true });
  const label = workspace.locator('.sidebar-label');
  await expect(label).toHaveCSS('clip-path', 'none');
  const status = sidebar.getByRole('button', { name: /상황판/ });
  const account = sidebar.getByRole('link', { name: '내 계정' });
  const theme = sidebar.getByRole('button', { name: '다크 모드로 전환' });
  await expect(status).toBeVisible();
  const [sidebarBox, mainBox, accountBox, themeBox] = await Promise.all(
    [sidebar, page.getByRole('main'), account, theme].map(node => node.boundingBox()),
  );
  expect(mainBox!.x).toBeGreaterThanOrEqual(sidebarBox!.x + sidebarBox!.width);
  expect(themeBox!.y).toBeGreaterThanOrEqual(accountBox!.y + accountBox!.height);
  const statusLabel = status.locator('.sidebar-label');
  await expect(statusLabel).toHaveText('상황판');
  await expect(statusLabel).toHaveCSS('clip-path', 'none');
  const iconPositions = () => sidebar.locator('svg:visible, .flow-number').evaluateAll(icons =>
    icons.map(icon => {
      const { x, y, width } = icon.getBoundingClientRect();
      return [x + width / 2, y];
    }),
  );
  await page.getByRole('link', { name: '템플릿 관리' }).click();
  await expect(status).toBeVisible();
  await page.getByRole('link', { name: '라벨 인쇄', exact: true }).click();
  await expect(page).toHaveURL(/\/labels$/);
  await expect(page.getByRole('link', { name: '라벨 인쇄' })).toHaveAttribute('aria-current', 'page');
  await expect(status).toBeVisible();
  const expanded = await iconPositions();
  expect(new Set(expanded.map(([center]) => center)).size).toBe(1);
  await sidebar.getByRole('button', { name: '사이드바 접기' }).click();
  expect(await iconPositions()).toEqual(expanded);
  await sidebar.getByTitle('개선 요청').hover();
  await expectCenteredIcons(sidebar);
  expect((await sidebar.boundingBox())!.width).toBeLessThan(sidebarBox!.width);
  await expect(workspace.locator('svg')).toBeVisible();
  await expect(label).toHaveCSS('clip-path', 'inset(50%)');
  await workspace.click();
  await expect(page).toHaveURL(/\/products$/);
  await expect(statusLabel).toHaveCSS('clip-path', 'inset(50%)');
  await expect(status.locator('.status-dot')).toHaveCount(0);
  await sidebar.getByRole('link', { name: '이용 가이드' }).click();
  await expect(page).toHaveURL(/\/guide$/);
  await status.hover();
  await expect(page.getByRole('tooltip')).toContainText('작업 진행 상황');
  await status.click();
  await expect(page.getByRole('dialog', { name: '상황판' })).toBeVisible();
  await page.getByRole('dialog', { name: '상황판' }).getByText('상품 불러오기').click();
  await expect(page).toHaveURL(/\/products$/);
  await sidebar.getByRole('button', { name: '사이드바 펼치기' }).click();
  expect((await sidebar.boundingBox())!.width).toBe(sidebarBox!.width);
  await expect(label).toHaveCSS('clip-path', 'none');
  await expect(statusLabel).toHaveCSS('clip-path', 'none');
  expect(await iconPositions()).toEqual(expanded);
  expect(errors).toEqual([]);
});

test('brand returns to the public home without signing out', async ({ page }) => {
  await mockApi(page);
  await page.goto('/labels');
  await page.getByRole('link', { name: '라벨 작업실' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('인쇄용 라벨까지');
  await expect(page.getByLabel('비밀번호')).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: '작업 단계' })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: '서비스 메뉴' })).toHaveCount(0);
  await page.getByRole('link', { name: '작업실 열기' }).click();
  await expect(page).toHaveURL('/products');
  await expect(page.getByRole('link', { name: '상품 준비' })).toHaveAttribute('aria-current', 'page');
});

test('legacy hash links open the matching step', async ({ page }) => {
  await mockApi(page);
  await page.goto('/#templates');
  await expect(page).toHaveURL(/\/templates$/);
});

test('signed-out visitors are sent to the login page with the return address', async ({ page }) => {
  await mockApi(page, { user: null });
  await page.goto('/labels');
  await expect(page).toHaveURL(/\/login\?next=%2Flabels$/);
});

test('members see a note instead of the admin link', async ({ page }) => {
  await mockApi(page, { user: { id: 2, username: 'member', is_admin: false } });
  await page.goto('/products');
  await page.getByRole('button', { name: '관리자 현황' }).click();
  await expect(page.getByText('관리자 계정에서만 관리자 현황을 열 수 있습니다.')).toBeVisible();
});

test('dashboard reports a failed workspace request without showing empty totals', async ({ page }) => {
  await mockApi(page, { routes: {
    'GET /api/workspace': { status: 503, json: { detail: '작업 정보를 불러오지 못했습니다.' } },
  } });
  await page.goto('/guide');
  await page.getByRole('button', { name: '상황판' }).click();
  const dashboard = page.getByRole('dialog', { name: '상황판' });
  await expect(dashboard.getByRole('alert')).toBeVisible();
  await expect(dashboard).not.toContainText('라벨 0장');
});

test('sidebar fits horizontally with a vertical scrollbar, expanded and collapsed', async ({ page }) => {
  await mockApi(page);
  await page.setViewportSize({ width: 1280, height: 520 });
  await page.goto('/products');
  const sidebar = page.locator('#app-navigation');
  await page.addStyleTag({ content: '#app-navigation { scrollbar-gutter: stable; }' });
  for (const name of ['사이드바 접기', '사이드바 펼치기']) {
    const toggle = sidebar.getByRole('button', { name });
    await expect(toggle).toBeVisible();
    const size = await sidebar.evaluate(el => ({
      width: el.clientWidth, content: el.scrollWidth, vertical: el.scrollHeight > el.clientHeight,
    }));
    if (name === '사이드바 펼치기') await expectCenteredIcons(sidebar);
    expect(size.vertical).toBe(true);
    expect(size.content).toBe(size.width);
    await toggle.click();
  }
});

async function expectCenteredIcons(sidebar: Locator) {
  const offsets = await sidebar.evaluate(el => {
    const center = el.getBoundingClientRect().left + el.clientWidth / 2;
    return Array.from(el.querySelectorAll('svg, .flow-number'))
      .filter(icon => icon.getClientRects().length)
      .flatMap(icon => [icon, icon.closest('button, a')!])
      .map(item => {
        const rect = item.getBoundingClientRect();
        return Math.abs(rect.x + rect.width / 2 - center);
      });
  });
  expect(Math.max(...offsets)).toBeLessThan(1);
}
