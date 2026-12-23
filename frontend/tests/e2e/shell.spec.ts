import { expect, test } from '@playwright/test';
import { mockApi, pageErrors } from './mock-api';

test('header shows the workflow steps and service menu', async ({ page }) => {
  const errors = pageErrors(page);
  await mockApi(page);
  await page.goto('/products');
  await expect(page.getByRole('navigation', { name: '작업 단계' }).getByRole('link')).toHaveText(['1상품 준비', '2라벨 인쇄', '3템플릿 관리']);
  await page.getByRole('link', { name: '라벨 인쇄' }).click();
  await expect(page).toHaveURL(/\/labels$/);
  await expect(page.getByRole('link', { name: '라벨 인쇄' })).toHaveAttribute('aria-current', 'page');
  expect(errors).toEqual([]);
});

test('brand returns to the public home without signing out', async ({ page }) => {
  await mockApi(page);
  await page.goto('/labels');
  await page.getByRole('link', { name: '라벨 작업실' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('인쇄용 라벨까지');
  await expect(page.getByLabel('비밀번호')).toHaveCount(0);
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
