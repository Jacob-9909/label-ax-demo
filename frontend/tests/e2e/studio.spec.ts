import { expect, test } from '@playwright/test';
import { mockApi, pageErrors } from './mock-api';

const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

test('grid edits survive navigation and reach the PDF preview and template save', async ({ page }) => {
  const errors = pageErrors(page);
  const calls = await mockApi(page, { routes: {
    'POST /api/template-preview': { image: pixel, warnings: [{ kind: 'cell', index: 0, message: '첫 번째 셀을 확인하세요.' }], columns: 2, lines: 5 },
    'POST /api/templates': request => ({
      ...request.postDataJSON(), id: 21, user_id: 1, revision: 1, updated_at: '',
    }),
  } });
  await page.goto('/templates');
  await expect(page.getByRole('heading', { name: '템플릿 디자인' })).toBeVisible();
  const cells = page.locator('[data-grid-cell]');
  const before = await cells.count();
  await page.getByRole('button', { name: '아래에 행 추가' }).click();
  await expect.poll(() => cells.count()).toBeGreaterThan(before);
  await page.getByRole('button', { name: '되돌리기', exact: true }).click();
  await expect(cells).toHaveCount(before);
  await page.getByRole('button', { name: '다시 실행', exact: true }).click();
  await expect.poll(() => cells.count()).toBeGreaterThan(before);

  await cells.first().click();
  await page.getByLabel('표시 항목').selectOption('static');
  await page.getByRole('textbox', { name: '고정 문구', exact: true }).fill('취급 주의');
  await page.getByLabel('업체명', { exact: true }).fill('테스트 업체');
  await page.getByLabel('템플릿 이름', { exact: true }).fill('포장 라벨');
  await page.getByRole('link', { name: '상품 준비' }).click();
  await page.getByRole('link', { name: '템플릿 관리' }).click();
  await expect(page.getByRole('textbox', { name: '고정 문구', exact: true })).toHaveValue('취급 주의');
  await expect.poll(() => calls.some(c => c.path === '/api/draft-history' &&
    (c.body as { template?: { draft?: { name: string } } }).template?.draft?.name === '포장 라벨')).toBe(true);

  await page.locator('.studio-preview summary').click();
  await page.getByRole('button', { name: '첫 번째 셀을 확인하세요.' }).click();
  await expect(cells.first()).toBeFocused();
  await expect(page.getByAltText('라벨 1장 PDF 미리보기')).toBeVisible();
  await page.getByRole('button', { name: '템플릿 저장' }).click();
  await expect(page.getByRole('button', { name: '구성 저장' })).toBeVisible();
  expect(calls.find(c => c.path === '/api/templates' && c.method === 'POST')?.body).toMatchObject({
    vendor: '테스트 업체', name: '포장 라벨',
    layout: { grid: { cells: expect.arrayContaining([expect.objectContaining({ key: 'static', text: '취급 주의' })]) } },
  });
  expect(errors).toEqual([]);
});

test('design import remaps a grid cell and free blocks respond to the keyboard', async ({ page }) => {
  const errors = pageErrors(page);
  await mockApi(page, { routes: {
    'POST /api/template-import': {
      file: { name: 'source.ai', text_source: '텍스트 레이어' },
      label: { width: 90, height: 52 }, source_image: pixel, preview: pixel,
      items: [{ id: 0, text: '샘플 문구', x: 1, y: 1, w: 30, h: 5, field: 'static', label: '', score: 1, confidence: null, reason: '고정 문구' }],
      steps: [{ title: '인쇄 검사', detail: '완료', status: 'ok' }], slot_items: [0],
      template: { vendor: '원래 업체', name: '원래 라벨', layout: {
        width: 90, height: 52, font_size: 9, grid: {
          rows: [52], cols: [90], cells: [{ row: 0, col: 0, row_span: 1, col_span: 1, key: 'static', label: '', text: '샘플 문구', align: 'left' }],
        },
      } },
    },
  } });
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/templates');
  await page.getByRole('button', { name: /디자인 가져오기/ }).click();
  await page.locator('#design-file').setInputFiles({ name: 'source.ai', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7') });
  await page.getByRole('button', { name: '1번 샘플 문구' }).click();
  await expect(page.getByLabel('1번 항목')).toBeFocused();
  await page.getByLabel('1번 항목').selectOption('origin');
  await page.getByLabel('1번 앞 문구').fill('제조국: ');
  await page.getByRole('button', { name: '디자인으로 돌아가기' }).click();
  await page.getByRole('button', { name: /디자인 가져오기/ }).click();
  await expect(page.getByLabel('1번 앞 문구')).toHaveValue('제조국: ');
  await page.getByRole('button', { name: '캔버스로 가져오기' }).click();
  await expect(page.getByLabel('템플릿 이름', { exact: true })).toBeFocused();
  await expect(page.getByLabel('표시 항목')).toHaveValue('origin');
  await expect(page.getByLabel('앞 문구', { exact: true })).toHaveValue('제조국: ');

  await page.getByText('자유 배치형', { exact: true }).click();
  const block = page.locator('[data-drag-element]').first();
  await block.focus();
  await block.press('Enter');
  await expect(block).toHaveAttribute('aria-pressed', 'true');
  const x = page.locator('#el-x');
  const before = Number(await x.inputValue());
  await block.press('ArrowRight');
  await expect(x).toHaveValue(String(before + 1));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});
