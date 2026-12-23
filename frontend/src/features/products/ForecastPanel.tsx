import { IconX } from '@tabler/icons-react';
import type { FormEvent } from 'react';
import { useWorkspace } from '@/features/workspace/WorkspaceProvider';
import { api, errorMessage } from '@/lib/api';
import { useForecastResult, type ForecastData, type ForecastItem } from './stepState';

const METHODS: Record<string, string> = { mean: '최근 4주 평균', trend: '선형 추세', seasonal: '52주 전 실적', factors: '행사 및 재고 회귀' };

function describe(item: ForecastItem | undefined) {
  if (item?.quantity != null) {
    const method = METHODS[item.method ?? ''] || item.method;
    const mae = item.mae != null ? ` / 최근 4주 검증 평균 오차 ${item.mae.toLocaleString('ko-KR')}개` : '';
    return `${item.quantity.toLocaleString('ko-KR')}개 / ${method} / 연속 ${item.weeks}주${mae}`;
  }
  return item ? '연속 4주 실적 필요' : '실적 파일에 이 상품의 SKU가 없습니다.';
}

/** 발주량 예측: upload weekly order history and show next week's forecast for this product's SKU. */
export function ForecastPanel({ index, onClose }: { index: number; onClose: () => void }) {
  const ws = useWorkspace();
  const [forecast, setForecast] = useForecastResult();
  const row = ws.rows[index];
  const result = forecast?.revision === ws.revision ? forecast.data : null;
  const item = result?.results.find(entry => entry.sku === String(row.sku).trim());

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (ws.latest().busy) return;
    const body = new FormData(event.currentTarget);
    const inputRevision = ws.latest().revision;
    setForecast(null);
    ws.setMessage('');
    ws.setBusy(true);
    try {
      const data = await (await api('/api/order-forecast', { method: 'POST', body })).json() as ForecastData;
      setForecast({ revision: inputRevision, data });
    } catch (err) {
      ws.setMessage(errorMessage(err));
    } finally {
      ws.setBusy(false);
    }
  };

  return (
    <section className="forecast" aria-labelledby={`forecast-title-${index}`}>
      <div className="forecast-heading">
        <h3 id={`forecast-title-${index}`}>발주량 예측 <small>{row.sku}</small></h3>
        <button type="button" className="btn btn-quiet btn-sm" onClick={onClose}>
          <IconX size={16} stroke={1.75} aria-hidden="true" />닫기
        </button>
      </div>
      <p className="forecast-help">주차 시작일, SKU, 발주량을 넣은 엑셀 또는 CSV를 올리세요. 월요일 기준 주간 합계를 사용하며 발주가 없던 주는 0으로 입력합니다.</p>
      <details className="disclosure forecast-more">
        <summary>행사 및 재고 입력 방법</summary>
        <p>선택 열은 행사 여부(0 또는 1)와 기초 재고입니다. 마지막 실적의 다음 주 행에 계획 값을 넣고 발주량은 비워 두세요.</p>
      </details>
      <form id="forecast-form" className="forecast-form" onSubmit={submit}>
        <div className="field">
          <label htmlFor={`forecast-file-${index}`}>발주 실적</label>
          <input id={`forecast-file-${index}`} type="file" name="file" accept=".xlsx,.csv" required />
        </div>
        <button className="btn" type="submit">다음 주 예측</button>
      </form>
      {result && (
        <p className="forecast-result" role="status">
          <strong>{result.week} 주 예상 발주량</strong> {describe(item)}
        </p>
      )}
    </section>
  );
}
