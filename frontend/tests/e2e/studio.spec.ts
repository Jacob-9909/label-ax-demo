import { expect, test } from '@playwright/test';
import { mockApi, pageErrors } from './mock-api';

const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

test('template status opens from the header and the editor fits above the fold', async ({ page }) => {
  await mockApi(page);
  await page.goto('/templates');
  await page.getByRole('button', { name: '새 템플릿 만들기' }).click();
  const header = page.locator('header.app-header');
  const status = header.getByRole('button', { name: /상황판/ });
  await status.click();
  const dashboard = page.getByRole('dialog', { name: '상황판' });
  await expect(dashboard).toContainText('라벨 0장');
  await expect(dashboard.getByRole('navigation', { name: '라벨 제작 진행 단계' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(status).toBeFocused();
  const ribbon = page.locator('.studio-ribbon');
  const rowAdd = ribbon.getByRole('button', { name: '아래에 행 추가' });
  await expect(rowAdd).toHaveAttribute('title', '아래에 행 추가');
  await expect(rowAdd).toHaveText('');
  const caption = ribbon.getByRole('heading', { name: '행과 열' });
  expect((await caption.boundingBox())!.y).toBeGreaterThan((await rowAdd.boundingBox())!.y);
  const [size, selection] = await Promise.all([
    ribbon.getByRole('region', { name: '라벨 규격' }).boundingBox(),
    ribbon.getByRole('region', { name: '셀 속성' }).boundingBox(),
  ]);
  expect(Math.abs(size!.y - selection!.y)).toBeLessThan(3);
  const controlRows = [
    '[data-grid-add="rows"], label[for="tpl-width"], select[data-grid-field="key"]',
    '[data-grid-remove="rows"], label[for="tpl-font_size"], #inspector-selection input[aria-label="앞 문구"]',
  ];
  const checkRibbonAlignment = async () => {
    for (const row of controlRows) {
      const controls = await ribbon.locator(row).evaluateAll(nodes => nodes.map(node => {
        const { y, height } = node.getBoundingClientRect();
        return { y, height };
      }));
      expect(controls).toHaveLength(3);
      expect(controls.every(control => control.height >= 26)).toBe(true);
      const tops = controls.map(control => control.y);
      expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(1);
    }
  };
  await checkRibbonAlignment();
  const viewButtons = await ribbon.getByRole('region', { name: '보기', exact: true }).getByRole('button').evaluateAll(
    buttons => buttons.map(button => button.getBoundingClientRect().y),
  );
  // Excel-style view group: three toggles on top, the zoom stepper underneath.
  expect(viewButtons).toHaveLength(5);
  const [toggles, stepper] = [viewButtons.slice(0, 3), viewButtons.slice(3)];
  expect(Math.max(...toggles) - Math.min(...toggles)).toBeLessThanOrEqual(1);
  expect(Math.abs(stepper[0] - stepper[1])).toBeLessThanOrEqual(1);
  expect(stepper[0]).toBeGreaterThan(toggles[0]);
  const cells = page.locator('[data-grid-cell]');
  await cells.nth(1).click();
  await cells.nth(2).click({ modifiers: ['Shift'] });
  await ribbon.getByRole('button', { name: '선택 셀 병합' }).click();
  await expect(ribbon.getByRole('spinbutton', { name: '열 너비 mm' })).toHaveValue('60.0');
  await checkRibbonAlignment();
  for (const width of [1440, 1420, 1350, 1280, 1100, 1024, 800, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    if (width >= 960) expect((await page.locator('.studio-bar').boundingBox())!.height).toBeLessThan(65);
    expect((await ribbon.boundingBox())!.height).toBeLessThan(145);
    expect(await ribbon.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  }
});

test('narrow editing expands the ribbon above the full-height canvas', async ({ page }) => {
  await mockApi(page);
  await page.setViewportSize({ width: 522, height: 925 });
  await page.goto('/templates');
  await page.getByRole('button', { name: '새 템플릿 만들기' }).click();
  const canvas = page.locator('.studio-pasteboard');
  const tool = page.getByRole('button', { name: '규격 및 속성' });
  const sku = page.getByRole('button', { name: 'SKU 미배치' });
  await expect(sku).toBeVisible();
  await expect(sku).toHaveClass(/missing/);
  await sku.click();
  await expect(page.getByRole('button', { name: 'SKU 배치됨' })).not.toHaveClass(/missing/);
  await tool.click();
  const panel = page.locator('#ribbon-inspector-panel');
  await expect(panel).toBeVisible();
  const [canvasBox, panelBox] = await Promise.all([canvas.boundingBox(), panel.boundingBox()]);
  expect(panelBox!.y + panelBox!.height).toBeLessThanOrEqual(canvasBox!.y);
  expect(canvasBox!.y + canvasBox!.height).toBeGreaterThan(860);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(522);
  await tool.click();
  await expect(panel).toBeHidden();
});

test('empty cells keep the ribbon controls in place and disable content formatting', async ({ page }) => {
  await mockApi(page);
  await page.goto('/templates');
  await page.getByRole('button', { name: '새 템플릿 만들기' }).click();
  const cells = page.locator('[data-grid-cell]');
  const age = page.getByRole('button', { name: /사용 연령$/ });
  const ageText = age.locator('.cell-text');
  const beforeSelection = await ageText.boundingBox();
  await age.click();
  await expect(ageText).toContainText('연령:');
  expect(await ageText.boundingBox()).toEqual(beforeSelection);
  const empty = page.getByRole('button', { name: /^\d+행 \d+열 빈 셀$/ }).first();
  const ribbon = page.locator('.studio-ribbon');
  const controls = [
    ribbon.getByLabel('앞 문구'),
    ribbon.getByLabel('글자 크기'),
    ribbon.getByRole('radio', { name: '왼쪽' }),
  ];
  await cells.first().click();
  for (const control of controls) await expect(control).toBeEnabled();
  await expect(ribbon.getByLabel('앞 문구')).toHaveAttribute('placeholder', '앞 문구');
  await expect(ribbon.getByRole('textbox', { name: '고정 문구', exact: true })).toBeDisabled();
  const before = await Promise.all(controls.map(control => control.boundingBox()));
  await empty.click();
  for (const [index, control] of controls.entries()) {
    await expect(control).toBeVisible();
    await expect(control).toBeDisabled();
    expect(await control.boundingBox()).toEqual(before[index]);
  }
  await expect(ribbon.getByLabel('표시 항목')).toBeEnabled();
  await cells.first().click();
  for (const control of controls) await expect(control).toBeEnabled();
});

test('template catalog previews saved grids before opening the editor', async ({ page }) => {
  await mockApi(page, { routes: { 'GET /api/templates': [{
    id: 7, user_id: 1, revision: 1, vendor: '샘플 업체', name: '배송 라벨',
    layout: { width: 90, height: 52, font_size: 9, grid: { rows: [52], cols: [90], cells: [
      { row: 0, col: 0, row_span: 1, col_span: 1, key: 'name', label: '', text: '', align: 'left' },
    ] } },
  }] } });
  await page.goto('/templates');
  await expect(page.locator('.studio-form')).toHaveCount(0);
  const card = page.getByRole('article');
  await expect(card.locator('.template-mini-grid')).toHaveText('상품명');
  await page.getByRole('searchbox').fill('없는 이름');
  await expect(card).toHaveCount(0);
  await page.getByRole('searchbox').clear();
  await card.getByRole('button', { name: '샘플 업체 / 배송 라벨 편집' }).click();
  await expect(page.locator('#tpl-name')).toHaveValue('배송 라벨');
  await page.getByRole('button', { name: '템플릿 목록', exact: true }).click();
  await expect(card).toBeVisible();
});

test('grid edits survive navigation and reach the PDF preview and template save', async ({ page }) => {
  const errors = pageErrors(page);
  const calls = await mockApi(page, { routes: {
    'POST /api/template-preview': { image: pixel, warnings: [{ kind: 'cell', index: 0, message: '첫 번째 셀을 확인하세요.' }], columns: 2, lines: 5 },
    'POST /api/templates': request => ({
      ...request.postDataJSON(), id: 21, user_id: 1, revision: 1, updated_at: '',
    }),
    'PUT /api/templates/21': request => ({
      ...request.postDataJSON(), id: 21, user_id: 1, revision: 2, updated_at: '',
    }),
  } });
  await page.goto('/templates');
  await page.getByRole('button', { name: '새 템플릿 만들기' }).click();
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
  await page.getByRole('button', { name: '작성 중인 템플릿 열기' }).click();
  await expect(page.getByRole('textbox', { name: '고정 문구', exact: true })).toHaveValue('취급 주의');
  await expect.poll(() => calls.some(c => c.path === '/api/draft-history' &&
    (c.body as { template?: { draft?: { name: string } } }).template?.draft?.name === '포장 라벨')).toBe(true);

  await page.getByRole('button', { name: 'PDF 미리보기' }).click();
  await expect(page.getByAltText('라벨 1장 PDF 미리보기')).toBeVisible();
  await page.getByRole('button', { name: '첫 번째 셀을 확인하세요.' }).click();
  await expect(cells.first()).toBeFocused();
  await page.getByRole('button', { name: 'PDF 미리보기' }).click();
  await page.getByRole('button', { name: '미리보기 닫기' }).click();
  await page.getByRole('button', { name: '템플릿 저장' }).click();
  await expect(page.getByRole('button', { name: '구성 저장' })).toBeVisible();
  expect(calls.find(c => c.path === '/api/templates' && c.method === 'POST')?.body).toMatchObject({
    vendor: '테스트 업체', name: '포장 라벨',
    layout: { grid: { cells: expect.arrayContaining([expect.objectContaining({ key: 'static', text: '취급 주의' })]) } },
  });
  await page.getByRole('button', { name: '구성 저장' }).click();
  const toast = page.locator('.app-toast-compact .app-toast');
  await expect(toast).toHaveText('구성을 저장했습니다.');
  await expect(page.locator('.studio-notice')).toHaveCount(0);
  expect((await toast.boundingBox())!.height).toBeLessThan(44);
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
  await page.getByRole('button', { name: '템플릿 목록으로 돌아가기' }).click();
  await page.getByRole('button', { name: /디자인 가져오기/ }).click();
  await expect(page.getByLabel('1번 앞 문구')).toHaveValue('제조국: ');
  await page.getByRole('button', { name: '캔버스로 가져오기' }).click();
  await expect(page.locator('#tpl-name')).toBeFocused();
  await page.getByRole('button', { name: '규격 및 속성' }).click();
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

test('sample guide and multi-page imports analyze the selected page', async ({ page }) => {
  const errors = pageErrors(page);
  const calls = await mockApi(page, { routes: {
    'GET /api/sample-design.pdf': { status: 200, body: '%PDF-sample', contentType: 'application/pdf' },
    'POST /api/template-import': request => {
      const selected = Number(new URL(request.url()).searchParams.get('page'));
      return {
        file: { name: 'sample-label.pdf', page: selected, pages: 2, text_source: '텍스트 레이어' },
        label: { width: 90, height: 52 }, source_image: pixel, preview: pixel,
        items: [{ id: 0, text: `${selected}쪽 원산지`, x: 1, y: 1, w: 30, h: 5, field: 'origin', label: '원산지: ', score: 0.92, confidence: null, reason: '표기' }],
        steps: [{ title: '인쇄 검사', detail: '완료', status: 'ok' }], slot_items: [0],
        template: { vendor: '업체', name: `라벨 ${selected}쪽`, layout: {
          width: 90, height: 52, font_size: 9, elements: [{ key: 'origin', label: '원산지: ', text: '', x: 1, y: 1, width: 30, height: 5, align: 'left' }],
        } },
      };
    },
  } });
  await page.goto('/templates');
  await page.getByRole('button', { name: /디자인 가져오기/ }).click();
  await page.getByRole('button', { name: '샘플 라벨로 인식 과정 보기' }).click();
  await expect(page.getByText('1쪽 원산지', { exact: true })).toBeVisible();
  await expect(page.getByText('인쇄 검사', { exact: true })).toBeVisible();
  await page.getByLabel('분석할 페이지').selectOption('2');
  await expect(page.getByText('2쪽 원산지', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '캔버스로 가져오기' }).click();
  await expect(page.locator('#tpl-name')).toHaveValue('라벨 2쪽');
  await page.getByRole('button', { name: '템플릿 목록', exact: true }).click();
  await page.getByRole('button', { name: /디자인 가져오기/ }).click();
  await expect(page.getByLabel('분석할 페이지')).toHaveValue('2');
  expect(calls.filter(c => c.path === '/api/template-import').map(c => c.search)).toEqual(['?page=1', '?page=2']);
  expect(errors).toEqual([]);
});

test('grid boundaries snap to 5 mm while Shift is held', async ({ page }) => {
  await mockApi(page);
  await page.goto('/templates');
  await page.getByRole('button', { name: '새 템플릿 만들기' }).click();
  const boundary = page.locator('[data-grid-boundary="cols"][data-boundary-index="0"]').first();
  const box = await boundary.boundingBox();
  const grid = await page.locator('.grid-preview').boundingBox();
  expect(box).not.toBeNull();
  expect(grid).not.toBeNull();
  const before = Number(await page.locator('#cols0').inputValue());
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.keyboard.down('Shift');
  await page.mouse.move(box!.x + box!.width / 2 + grid!.width * 3 / 90, box!.y + box!.height / 2);
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await expect(page.locator('#cols0')).toHaveValue((Math.round((before + 3) / 5) * 5).toFixed(1));
});

test('dragging a column boundary in the second row leaves the other rows alone', async ({ page }) => {
  await mockApi(page);
  await page.goto('/templates');
  await page.getByRole('button', { name: '새 템플릿 만들기' }).click();
  const cells = page.locator('[data-grid-cell]');
  const widths = () => cells.evaluateAll(nodes => nodes.map(node => Math.round(node.getBoundingClientRect().width)));
  const before = await widths();
  const boundary = page.locator('[data-grid-boundary="cols"][data-boundary-index="0"][data-segment-start="1"]');
  const box = (await boundary.boundingBox())!, grid = (await page.locator('.grid-preview').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + grid.width * 10 / 90, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  const after = await widths();
  expect(after.slice(0, 3)).toEqual(before.slice(0, 3));
  expect(after.slice(6)).toEqual(before.slice(6));
  expect(after[3]).toBeCloseTo(grid.width * 40 / 90, -1);
  await expect(page.locator('#tpl-width')).toHaveValue('90');
});

test('changing a cell width keeps other rows and format paste preserves content', async ({ page }) => {
  await mockApi(page);
  await page.goto('/templates');
  await page.getByRole('button', { name: '새 템플릿 만들기' }).click();
  const cells = page.locator('[data-grid-cell]');
  const widths = () => cells.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().width));
  const before = await widths();
  await cells.nth(4).click();
  const width = page.getByRole('spinbutton', { name: '열 너비 mm' });
  await width.fill('40');
  await width.press('Tab');
  await expect(width).toHaveValue('40.0');
  await expect(cells.nth(8)).toHaveAccessibleName(/^3행 3열/);
  const after = await widths();
  expect(after.slice(0, 3)).toEqual(before.slice(0, 3));
  expect(after.slice(6)).toEqual(before.slice(6));
  expect(after[4]).toBeGreaterThan(before[4]);
  await expect(page.locator('#tpl-width')).toHaveValue('90');
  await cells.nth(0).click();
  const font = page.locator('#cell-font');
  await font.fill('12');
  await font.press('Tab');
  await page.getByRole('radio', { name: '가운데' }).press('Space');
  await page.getByRole('button', { name: '서식 복사', exact: true }).click();
  await cells.nth(1).click();
  await page.locator('[data-palette=sku]').click();
  await page.getByRole('button', { name: '서식 붙여넣기' }).click();
  await expect(page.getByLabel('표시 항목')).toHaveValue('sku');
  await expect(font).toHaveValue('12');
  await expect(page.getByRole('radio', { name: '가운데' })).toBeChecked();
});
