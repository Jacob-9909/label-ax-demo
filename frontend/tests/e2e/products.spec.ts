import { expect, test, type Page } from '@playwright/test';
import { mockApi, pageErrors, type MockCall } from './mock-api';

// Ported from tests/frontend/test_editor.cjs (상품 준비 parts).

const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
type Row = Record<string, unknown>;

function fixtureRows(): Row[] {
  const rows: Row[] = ['상품', '상품', '상품 (2)'].map((name, i) => ({
    sku: 'SKU' + i, name, price_krw: '100', spec: '면', origin: '한국', age: '성인', caution: '화기 주의',
    kc: '', kc_required: '아니요', invoice_qty: '1', label_qty: '1',
  }));
  Object.assign(rows[0], { image: PIXEL, source_index: 0, source_page: 2 });
  rows[1].origin = '';
  rows[2].origin = 'Vietnam';
  rows[2].label_qty = '2';
  return rows;
}

/** A workspace whose PUT can be made to fail; `state.rows` follows what the page saved. */
async function workspace(page: Page, rows: Row[], routes: Record<string, unknown> = {}) {
  const state = { rows, revision: 1, fail: false, sources: rows.length ? [{ index: 0, name: '원본.pdf' }] : [] };
  const calls = await mockApi(page, {
    routes: {
      'GET /api/workspace': () => ({ rows: state.rows, revision: state.revision, settings: { width: 90, height: 52, font_size: 9 }, source_name: state.sources[0]?.name ?? null, sources: state.sources, updated_at: '' }),
      'PUT /api/workspace': (request: { postDataJSON: () => { rows: Row[] } }) => {
        if (state.fail) return { status: 409, json: { detail: '저장 실패' } };
        state.rows = request.postDataJSON().rows;
        return { revision: ++state.revision };
      },
      'GET /api/source.pdf': { status: 200, body: '%PDF-1.7', contentType: 'application/pdf' },
      ...routes,
    },
  });
  return { state, calls };
}

const puts = (calls: MockCall[]) => calls.filter(c => c.method === 'PUT' && c.path === '/api/workspace');

test('product table shows flags and thumbnails and fits narrow screens', async ({ page }) => {
  const errors = pageErrors(page);
  await workspace(page, fixtureRows());
  await page.goto('/products');
  await expect(page.locator('.preparation-row')).toHaveCount(3);
  await expect(page.getByRole('button', { name: '상황판, 검수 필요' }).locator('.status-dot')).toBeVisible();
  await expect(page.locator('.source-card')).toHaveCount(0);
  for (const width of [1280, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator('.preparation-row .origin-flag')).toHaveCount(2);
    expect(await page.locator('.preparation-row .thumb').evaluate(img => (img as HTMLImageElement).naturalWidth > 0)).toBe(true);
    expect(await page.locator('.preparation-table').evaluate(table =>
      document.documentElement.scrollWidth <= innerWidth && table.scrollWidth <= table.clientWidth), `overflow at ${width}`).toBe(true);
  }
  expect(errors).toEqual([]);
});

test('product editor marks fields, keeps the draft on failure and guards leaving', async ({ page }) => {
  const errors = pageErrors(page);
  const { state, calls } = await workspace(page, fixtureRows());
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto('/products');
  await page.getByRole('button', { name: '상품 정보 수정' }).first().click();
  await expect(page.locator('.preparation-detail #edit-form')).toBeVisible();
  await expect(page.locator('#f-name')).toBeFocused();
  await expect(page.locator('.original-document iframe')).toHaveAttribute('src', /index=0#page=2/);
  await page.fill('#f-origin', '');
  await expect(page.locator('#f-origin')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#f-origin-error')).toHaveText('원산지 입력 필요');
  await page.fill('#f-origin', '한국');
  await expect(page.locator('#f-origin')).toHaveAttribute('aria-invalid', 'false');
  await page.fill('#f-name', '새 상품');

  state.fail = true;
  await page.click('#save-edit');
  await expect(page.getByText('저장 실패')).toBeVisible();
  await expect(page.locator('#f-name')).toHaveValue('새 상품');
  // The product draft goes to the draft archive.
  await expect.poll(() => calls.filter(c => c.path === '/api/draft-history').map(c => (c.body as { product?: { index: number } }).product?.index)).toContain(0);

  await page.getByRole('link', { name: '라벨 인쇄' }).click();
  await expect(page.locator('#dialog-message')).toHaveText('수정한 상품 정보를 저장하지 않고 나갈까요?');
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/products$/);
  await expect(page.locator('#f-name')).toHaveValue('새 상품');

  state.fail = false;
  await page.click('#save-edit');
  await expect(page.locator('#edit-form')).toHaveCount(0);
  expect(state.rows[0].name).toBe('새 상품');
  await expect(page.locator('[data-edit="0"]')).toBeFocused();
  expect(errors).toEqual([]);
});

test('issues-only filter, cancel, save and next error, and quantity drafts', async ({ page }) => {
  const errors = pageErrors(page);
  const { state, calls } = await workspace(page, fixtureRows());
  await page.goto('/products');
  await page.check('#issues-only');
  await expect(page.locator('.preparation-row')).toHaveCount(2);

  await page.click('[data-edit="1"]');
  await page.fill('#f-origin', 'CANCELLED DRAFT');
  await page.click('#cancel-edit');
  await page.click('#dialog-confirm');
  await expect(page.locator('#edit-form')).toHaveCount(0);
  await expect(page.locator('[data-edit="1"]')).toBeFocused();

  await page.click('[data-edit="1"]');
  await expect(page.locator('#f-origin')).toBeFocused(); // the first invalid field
  await page.fill('#f-origin', '한국');
  await page.click('#next-error');
  await expect(page.locator('#f-sku')).toHaveValue('SKU2');
  await page.click('#cancel-edit');
  await expect(page.locator('.preparation-row')).toHaveCount(1);

  await page.fill('[data-qty="label_qty"]', '1');
  await expect(page.locator('[data-qty-status]')).toHaveText('수량 일치 (저장 전)');
  await page.click('[data-edit="2"]');
  await page.fill('#f-origin', '일본');
  await page.click('#save-edit');
  await expect(page.locator('#edit-form')).toHaveCount(0);
  await expect(page.locator('[data-qty="label_qty"]')).toHaveValue('1');
  expect(state.rows[2].label_qty).toBe('2');
  await expect.poll(() => calls.filter(c => c.path === '/api/draft-history').at(-1)?.body).toMatchObject({ quantities: { 2: { label_qty: '1' } }, product: null });

  await page.click('#save-qty');
  await expect(page.getByText('확인이 필요한 상품이 없습니다.')).toBeVisible();
  expect(state.rows[2].label_qty).toBe('1');
  expect(puts(calls)).toHaveLength(3);
  expect(errors).toEqual([]);
});

test('leaving with quantity drafts asks to save them', async ({ page }) => {
  const { state } = await workspace(page, fixtureRows());
  await page.goto('/products');
  await page.fill('[data-product-index="2"] [data-qty="label_qty"]', '0');
  await page.getByRole('button', { name: '템플릿 관리로 이동' }).click();
  await expect(page.locator('#dialog-message')).toHaveText('변경한 수량을 저장하고 이동할까요?');
  await page.click('#dialog-confirm');
  await expect(page.locator('#dialog-message')).toHaveText('수량은 1 이상의 정수로 입력하세요.');
  await page.click('#dialog-confirm');
  await expect(page).toHaveURL(/\/products$/);

  await page.fill('[data-product-index="2"] [data-qty="label_qty"]', '1');
  await page.click('#discard-qty');
  await page.locator('#dialog-cancel').click();
  await page.getByRole('link', { name: '라벨 인쇄' }).click();
  await page.click('#dialog-confirm');
  await expect(page).toHaveURL(/\/labels$/);
  expect(state.rows[2].label_qty).toBe('1');
});

test('PDF drop import and Excel / CSV import with column mapping', async ({ page }) => {
  const errors = pageErrors(page);
  const columns = [['품번', 'sku'], ['상품명', 'name'], ['판매가', 'price_krw'], ['원산지', 'origin'], ['KC 대상', 'kc_required'], ['발주수량', 'invoice_qty'], ['비고', null]]
    .map(([header, field], index) => ({ index, letter: 'ABCDEFG'[index], header, field, samples: [] }));
  const { state, calls } = await workspace(page, [], {
    'POST /api/import-batch': { rows: [], revision: 2, sources: [{ index: 0, name: '1.pdf' }, { index: 1, name: '2.pdf' }], modes: ['text', 'text'] },
    'POST /api/import-table': {
      file: 'sample_products.xlsx', sheet: '상품정보', sheets: ['상품정보'], header_row: 4, skipped: 0, columns,
      rows: [['X-1', '엑셀 상품', '12,000', '한국', 'N', '30', '신규'], ['', '', '', '', '', '', '합계']],
    },
  });
  await page.goto('/products');
  const zone = page.locator('.source-card');
  await expect(zone).toBeVisible();
  await expect(page.locator('.preparation-table')).toHaveCount(0);
  const drop = (names: string[]) => zone.evaluate((element, names) => {
    const dataTransfer = new DataTransfer();
    for (const name of names) dataTransfer.items.add(new File(['%PDF'], name, { type: 'application/pdf' }));
    for (const type of ['dragover', 'drop']) element.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }));
  }, names);
  await drop(['a.pdf', 'wrong.csv']);
  await expect(page.locator('#dialog-message')).toHaveText('PDF 파일만 함께 올릴 수 있습니다. 다른 형식의 파일을 제외해 주세요.');
  await page.click('#dialog-confirm');
  const uploaded = page.waitForRequest(request => request.url().includes('/api/import-batch?revision=1'));
  await drop(['1.pdf', '2.pdf']);
  expect((await uploaded).postDataBuffer()!.toString().match(/filename=/g)).toHaveLength(2);
  await expect(page.getByText('불러온 파일: 2개')).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'PDF 분석 완료: 2개 파일, 2쪽 중 text 2쪽. 추출 결과를 확인해 주세요.' })).toBeVisible();
  await page.click('#show-source');
  await expect(page.locator('.source-preview iframe')).toHaveAttribute('src', '/api/source.pdf?index=0');

  await page.setInputFiles('#table-file', { name: 'products.csv', mimeType: 'text/csv', buffer: Buffer.from('SKU,상품명\nX-1,엑셀 상품') });
  await expect(page.locator('.table-review')).toBeVisible();
  await expect(page.locator('#table-import')).toHaveText(/상품 1개 가져오기/);
  await page.selectOption('[data-table-column="0"]', '');
  await expect(page.locator('#table-import')).toBeDisabled();
  await expect(page.getByText('SKU와 상품명 열은 꼭 지정해야 합니다.')).toBeVisible();
  await page.selectOption('[data-table-column="0"]', 'sku');
  await page.selectOption('[data-table-column="6"]', 'spec');
  await page.check('#remember-mapping');
  await page.click('#table-import');
  await expect(page.locator('.table-review')).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'sample_products.xlsx에서 상품 1개를 불러왔습니다. 상품 목록에서 비어 있는 항목과 수량을 확인하세요.' })).toBeVisible();
  expect(puts(calls).at(-1)!.body).toMatchObject({ clear_source: true });
  const [row] = state.rows;
  expect([state.rows.length, row.sku, row.price_krw, row.kc_required, row.label_qty, row.spec]).toEqual([1, 'X-1', '12000', '아니요', '30', '신규']);

  await page.click('#toggle-import');
  await page.setInputFiles('#table-file', { name: 'next.csv', mimeType: 'text/csv', buffer: Buffer.from('SKU,상품명') });
  await page.click('#reuse-mapping');
  await expect(page.locator('[data-table-column="6"]')).toHaveValue('spec');
  await page.click('#table-cancel');
  await expect(page.locator('.table-review')).toHaveCount(0);
  await page.setInputFiles('#table-file', { name: 'old.xls', mimeType: 'application/vnd.ms-excel', buffer: Buffer.from('x') });
  await expect(page.getByRole('alert')).toHaveText('.xls 파일은 엑셀에서 .xlsx로 다시 저장해 주세요.');
  expect(errors).toEqual([]);
});

test('order forecast for one product', async ({ page }) => {
  const base = { name: '키링', price_krw: '100', spec: '아크릴', origin: '한국', age: '성인', caution: '화기 주의', kc: '', kc_required: '아니요', invoice_qty: '1', label_qty: '1' };
  await workspace(page, [{ ...base, sku: 'GROUP-A' }, { ...base, sku: 'GROUP-B' }, { ...base, sku: 'OTHER', origin: '일본' }], {
    'POST /api/order-forecast/template': {},
    'POST /api/order-forecast': { week: '2026-03-02', results: [{ sku: 'GROUP-A', weeks: 12, method: 'factors', quantity: 80, mae: 3.5 }, { sku: 'GROUP-B', weeks: 0, method: null, quantity: null }] },
  });
  await page.goto('/products');
  await page.click('[data-forecast="0"]');
  await expect(page.locator('#forecast-form input[type=file]')).toBeFocused();
  await expect(page.locator('.forecast-columns dd')).toHaveText(['주차 시작일, SKU, 발주량', '행사 여부, 기초 재고']);
  const template = page.waitForEvent('download');
  const request = page.waitForRequest(req => new URL(req.url()).pathname === '/api/order-forecast/template');
  await page.getByRole('button', { name: '엑셀 양식 다운로드' }).click();
  expect((await request).postData()).toBe('sku=GROUP-A');
  expect((await template).suggestedFilename()).toBe('발주실적_양식.xlsx');
  await page.getByText('입력 예시와 다음 주 계획').click();
  await expect(page.locator('.forecast-more code')).toHaveText('2026-03-02, GROUP-A, 120, 1, 35');
  await page.setInputFiles('#forecast-form input[type=file]', { name: 'orders.csv', mimeType: 'text/csv', buffer: Buffer.from('week,sku,quantity') });
  await page.getByRole('button', { name: '다음 주 예측' }).click();
  await expect(page.locator('.forecast-result')).toContainText(/80개\s*릿지 회귀 \(행사와 재고\) \/ 연속 12주 \/ 최근 4주 검증 평균 오차 3.5개/);
  await expect(page.locator('[data-product-index="0"] [data-qty="label_qty"]')).toHaveValue('1');
  await page.click('[data-forecast="1"]');
  await expect(page.locator('.forecast-result')).toHaveText(/연속 4주 실적 필요/);
  // The result survives switching steps.
  await page.getByRole('link', { name: '라벨 인쇄' }).click();
  await page.getByRole('link', { name: '상품 준비' }).click();
  await page.click('[data-forecast="2"]');
  await expect(page.locator('.forecast-result')).toHaveText(/실적 파일에 이 상품의 SKU가 없습니다./);
});

test('sample forecast overlays past forecasts on actual orders and marks the next week prediction', async ({ page }) => {
  const history = [120, 148, 117, 180, 130].map((quantity, index) => ({ week: `2026-01-${String(1 + 7 * index).padStart(2, '0')}`, quantity }));
  await workspace(page, [{ ...fixtureRows()[0], sku: 'DEMO-A' }], {
    'POST /api/order-forecast': {
      week: '2026-02-05', results: [{ sku: 'DEMO-A', weeks: 24, method: 'factors', quantity: 183, mae: 4.5,
        history, backtest: [{ week: '2026-01-22', quantity: 135, method: 'lag-5' }, { week: '2026-01-29', quantity: 147, method: 'lag-5' }],
        trials: 39, validation_weeks: 8, backtest_mae: 31,
        comparison: [{ method: 'factors', mae: 4.5, setting: 1 }, { method: 'lag-5', mae: 4.9 }, { method: 'calendar', mae: 10, setting: 1 }, { method: 'lightgbm', mae: 13.7, setting: 30 }] }],
    },
  });
  await page.goto('/products');
  await page.click('[data-forecast="0"]');
  await page.getByRole('checkbox', { name: '샘플 데이터 사용' }).check();
  const request = page.waitForRequest(req => new URL(req.url()).pathname === '/api/order-forecast');
  const started = Date.now();
  await page.getByRole('button', { name: '다음 주 예측' }).click();
  expect((await request).postData()).toMatch(/name="sample_sku"[\s\S]*DEMO-A/);
  await expect(page.locator('.forecast-progress')).toContainText('연속 24주');
  await expect(page.getByRole('button', { name: '예측 중…' })).toBeDisabled();
  await expect(page.locator('.forecast-progress')).toContainText('39개 조합');
  await expect(page.locator('.forecast-result-summary')).toContainText('샘플');
  expect(Date.now() - started).toBeGreaterThanOrEqual(3400);
  const inputs = await page.locator('.forecast-inputs').boundingBox();
  const result = await page.locator('.forecast-result').boundingBox();
  expect(result!.x).toBeGreaterThanOrEqual(inputs!.x + inputs!.width);
  const chart = page.getByRole('img', { name: /실제 발주량, 2026-02-05 예측 183개, 최근 2주 사전 예측/ });
  await expect(chart).toBeVisible();
  await expect(page.locator('.forecast-chart')).toHaveCount(1);
  await expect(page.getByText('최근 2주 사전 예측 (평균 오차 31개)')).toBeVisible();
  await expect(chart.locator('.forecast-dot-backtest title')).toHaveText([
    '2026-01-22 실제 180개 / 사전 예측 135개 / 시차 릿지 회귀 (5주 전 실적)',
    '2026-01-29 실제 130개 / 사전 예측 147개 / 시차 릿지 회귀 (5주 전 실적)',
  ]);
  const actualX = await chart.locator('.forecast-dot:not(.forecast-dot-prediction, .forecast-dot-backtest)')
    .evaluateAll(dots => dots.map(dot => dot.getAttribute('x1')));
  const backtestX = await chart.locator('.forecast-dot-backtest').evaluateAll(dots => dots.map(dot => dot.getAttribute('x1')));
  expect(backtestX).toEqual(actualX.slice(-2));
  await page.getByText('모델별 검증 오차').click();
  await expect(page.locator('.forecast-comparison')).toContainText('최근 4주 통계와 월초 여부');
  await expect(page.locator('.forecast-comparison')).toContainText('시차 릿지 회귀 (5주 전 실적)4.9개');
  await expect(page.locator('.forecast-result-summary')).toContainText('최근 8주 검증 평균 오차');
  await expect(page.getByText(/AutoML이 39개 조합/)).toBeVisible();
  await expect(page.locator('.forecast-comparison')).toContainText('LightGBM 회귀 (직전 4주 실적)트리 30개13.7개');
});
