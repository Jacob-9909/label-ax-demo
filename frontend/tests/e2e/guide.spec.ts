import { expect, test } from '@playwright/test';
import { mockApi, pageErrors } from './mock-api';

const column = (name: string, nullable = 'NO') => ({ name, type: 'bigint', nullable });

test('guide links to the workspace steps and loads storage details once', async ({ page }) => {
  const errors = pageErrors(page);
  const calls = await mockApi(page, {
    routes: {
      'GET /api/database': {
        columns: [column('id'), column('products'), column('extra_column', 'YES')],
        template_columns: [column('id')],
        source_columns: [column('position')],
        template_count: 2, source_count: 3, history_counts: { workspace: 4, print: 1 },
        archived_source_count: 1, deleted_template_count: 0,
        revision: 12, product_count: 6, source_name: 'master.pdf', source_bytes: 2 * 1024 * 1024,
      },
    },
  });
  await page.goto('/guide');
  await expect(page.getByRole('heading', { level: 1, name: '이용 가이드' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['상품 가져오기', '정보 검토', '수량 및 발주량 예측', '템플릿 관리', '라벨 인쇄']);

  await page.getByText('저장 구조 및 현재 작업 정보').click();
  await expect(page.getByText('master.pdf 외 2개')).toBeVisible();
  await expect(page.getByText('2.00 MB')).toBeVisible();
  await expect(page.getByText('작업 이력 5건')).toBeVisible();
  await expect(page.getByText('템플릿 식별자')).toBeVisible();
  await expect(page.getByRole('row', { name: /extra_column/ })).toContainText('추가된 컬럼허용');
  await page.getByText('저장 구조 및 현재 작업 정보').click();
  await page.getByText('저장 구조 및 현재 작업 정보').click();
  expect(calls.filter(call => call.path === '/api/database')).toHaveLength(1);

  expect(errors).toEqual([]);
  await page.getByRole('link', { name: '템플릿 관리로 이동' }).click();
  await expect(page).toHaveURL(/\/templates$/);
});

test('storage details show an error when the database is unavailable', async ({ page }) => {
  await mockApi(page, { routes: { 'GET /api/database': { status: 500, json: { detail: 'boom' } } } });
  await page.goto('/guide');
  await page.getByText('저장 구조 및 현재 작업 정보').click();
  await expect(page.getByText('DB 연결 상태를 확인해 주세요.')).toBeVisible();
});
