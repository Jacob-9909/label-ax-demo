import { expect, test } from '@playwright/test';
import { mockApi, pageErrors } from './mock-api';

const row = {
  sku: 'SKU-1', name: '테스트 상품', price_krw: '100', spec: '면', origin: '한국', age: '성인',
  caution: '화기 주의', kc: '', kc_required: '아니요', invoice_qty: '1', label_qty: '1',
};
const layout = { width: 90, height: 52, font_size: 9 };
const template = { id: 3, user_id: 1, vendor: '업체', name: '테스트 양식', layout, revision: 2, updated_at: '' };

test('label printing saves the template revision, checks the layout and downloads a PDF', async ({ page }) => {
  const errors = pageErrors(page);
  const calls = await mockApi(page, { routes: {
    'GET /api/workspace': { revision: 1, rows: [row], settings: layout, sources: [], source_name: null, updated_at: '' },
    'GET /api/templates': [template],
    'PUT /api/workspace': { revision: 2 },
    'POST /api/preflight': { count: 1, errors: [] },
    'POST /api/render': { status: 200, contentType: 'application/pdf', body: '%PDF-1.7' },
  } });

  await page.goto('/labels');
  await page.getByLabel('테스트 상품 템플릿').selectOption('3');
  await expect(page.getByLabel('테스트 상품 템플릿')).toHaveText(/업체 \/ 테스트 양식/);
  await expect.poll(() => calls.find(call => call.method === 'PUT')?.body).toMatchObject({
    revision: 1, rows: [{ template_id: 3, template_revision: 2 }],
  });
  await page.getByLabel('테스트 상품 파일명').fill('상자 라벨');
  await page.getByRole('button', { name: '사전 검수' }).click();
  await expect(page.locator('#dialog-message')).toContainText('검수 완료');
  await page.keyboard.press('Escape');

  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'PDF 생성 및 다운로드' }).click();
  expect((await downloading).suggestedFilename()).toBe('상자 라벨.pdf');
  expect(calls.filter(call => call.path === '/api/preflight').at(-1)?.body).toMatchObject({ revision: 2, indices: [0] });
  expect(calls.find(call => call.path === '/api/render')?.body).toMatchObject({ revision: 2, index: 0 });
  await page.getByRole('button', { name: '테스트 상품 상세 편집' }).click();
  await page.getByRole('button', { name: '템플릿 수정' }).click();
  await expect(page.getByRole('button', { name: '구성 저장' })).toBeVisible();
  await expect(page.getByLabel('템플릿 이름', { exact: true })).toHaveValue('테스트 양식');
  expect(errors).toEqual([]);
});
