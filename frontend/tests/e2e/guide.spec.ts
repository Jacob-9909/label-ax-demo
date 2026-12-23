import { expect, test } from '@playwright/test';
import { mockApi, pageErrors } from './mock-api';

test('guide shows the workflow and links to the workspace steps without loading storage details', async ({ page }) => {
  const errors = pageErrors(page);
  const calls = await mockApi(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/guide');
  await expect(page.getByRole('heading', { level: 1, name: '이용 가이드' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['상품 준비', '템플릿 관리', '라벨 인쇄']);
  await expect(page.getByText('저장 구조 및 현재 작업 정보')).toHaveCount(0);
  await expect(page.getByRole('region', { name: '상품 준비' }).getByRole('link')).toHaveAttribute('href', '/products');
  await expect(page.getByRole('link', { name: '라벨 인쇄로 이동' })).toHaveAttribute('href', '/labels');
  const columns = page.locator('.guide-section');
  const positions = () => columns.evaluateAll(sections => sections.map(section => section.getBoundingClientRect().top));
  const desktop = await positions();
  expect(new Set(desktop).size).toBe(1);
  await page.setViewportSize({ width: 375, height: 812 });
  const mobile = await positions();
  expect(mobile[0]).toBeLessThan(mobile[1]);
  expect(mobile[1]).toBeLessThan(mobile[2]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
  await page.getByRole('link', { name: '템플릿 관리로 이동' }).click();
  await expect(page).toHaveURL(/\/templates$/);
  expect(calls.filter(call => call.path === '/api/database')).toHaveLength(0);
  expect(errors).toEqual([]);
});
