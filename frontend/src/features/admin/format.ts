/** Formatting and chart helpers shared by the admin dashboard. */

export const count = (value: number) => Number(value).toLocaleString('ko-KR');

const dateTimeFormat = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
export const dateTime = (value: string) => dateTimeFormat.format(new Date(value));

export const ms = (value: number | null | undefined) => (value == null ? '기록 없음' : count(value) + ' ms');

/** "2026-01-05" → "01/05" for chart axes. */
export const shortDay = (day: string) => day.slice(5).replace('-', '/');

const FEATURE_NAMES: Record<string, string> = {
  workspace_save: '작업 저장', product_import: 'PDF 상품 가져오기', table_import: '엑셀 / CSV 열 분석',
  design_import: '템플릿 가져오기', template_create: '템플릿 등록', template_save: '템플릿 저장',
  template_delete: '템플릿 삭제', template_restore: '템플릿 복원', template_preview: '템플릿 미리보기',
  pdf_preview: '라벨 미리보기', pdf_create: '인쇄용 PDF 생성', pdf_preflight: '사전 검수',
  template_share: '템플릿 공유', template_share_import: '공유 템플릿 가져오기',
  api_error: '기타 API 오류', order_forecast: '발주량 예측', ticket_create: '개선 요청 등록',
  ticket_status_update: '개선 요청 상태 변경', ticket_delete: '개선 요청 삭제',
};
export const featureName = (event: string) => (Object.hasOwn(FEATURE_NAMES, event) ? FEATURE_NAMES[event] : event);

/** Series colours for accounts and work types, in rank order. */
export const CHART_COLORS = Array.from({ length: 8 }, (_, i) => `var(--chart-${i + 1})`);
/** "기타" (other accounts / other work) */
export const OTHER_COLOR = 'var(--color-ink-subtle)';

/** Monotone cubic path through the points (flat at local extrema, no overshoot). */
export function smoothPath(points: [number, number][]) {
  const [[firstX, firstY], ...rest] = points;
  const slopes = rest.map(([x, y], i) => (y - points[i][1]) / (x - points[i][0]));
  const tangents = points.map((_, i) => {
    const left = slopes[i - 1];
    const right = slopes[i];
    if (left === undefined || right === undefined) return left ?? right ?? 0;
    return left * right <= 0 ? 0 : (2 * left * right) / (left + right);
  });
  let path = `M ${firstX} ${firstY}`;
  rest.forEach(([x, y], i) => {
    const [previousX, previousY] = points[i];
    const dx = (x - previousX) / 3;
    path += ` C ${previousX + dx} ${previousY + dx * tangents[i]}, ${x - dx} ${y - dx * tangents[i + 1]}, ${x} ${y}`;
  });
  return path;
}

export const EMPTY_TEXT = '조회 기간에 기록된 작업이 없습니다.';
