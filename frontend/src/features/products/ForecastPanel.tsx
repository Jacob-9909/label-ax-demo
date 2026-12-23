import { IconAlertTriangle, IconX } from '@tabler/icons-react';
import { useState, type FormEvent } from 'react';
import { useWorkspace } from '@/features/workspace/WorkspaceProvider';
import { api, errorMessage } from '@/lib/api';
import { download } from '@/lib/browser';
import { ForecastChart } from './ForecastChart';
import { forecastMethodName, useForecastResult, type ForecastData, type ForecastItem } from './stepState';

function describe(item: ForecastItem | undefined) {
  if (item?.quantity != null) {
    const method = forecastMethodName(item.method ?? '');
    const mae = item.mae != null ? ` / 최근 ${item.validation_weeks ?? 4}주 검증 평균 오차 ${item.mae.toLocaleString('ko-KR')}개` : '';
    return `${method} / 연속 ${item.weeks}주${mae}`;
  }
  return item ? '연속 4주 실적 필요' : '실적 파일에 이 상품의 SKU가 없습니다.';
}

function settingLabel(method: string, setting?: number | null) {
  if (setting == null) return '';
  if (method === 'lightgbm') return `트리 ${setting}개`;
  if (method === 'trend') return `최근 최대 ${setting}주`;
  return `규제 강도 ${setting}`;
}

/** 발주량 예측: upload weekly order history and show next week's forecast for this product's SKU. */
export function ForecastPanel({ index, onClose }: { index: number; onClose: () => void }) {
  const ws = useWorkspace();
  const [useSample, setUseSample] = useState(false);
  const [progress, setProgress] = useState('');
  const predicting = !!progress;
  const [forecast, setForecast] = useForecastResult();
  const row = ws.rows[index];
  const sku = String(row.sku).trim().replace(/\s+/g, ' ');
  const result = forecast?.revision === ws.revision && (!forecast.sampleSku || forecast.sampleSku === sku) ? forecast.data : null;
  const item = result?.results.find(entry => entry.sku === sku);

  const downloadTemplate = async () => {
    try {
      const response = await api('/api/order-forecast/template', { method: 'POST', body: new URLSearchParams({ sku }) });
      const file = await response.blob();
      download('발주실적_양식.xlsx', file, file.type);
    } catch (err) {
      ws.setMessage(errorMessage(err));
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (ws.latest().busy) return;
    const body = useSample ? new FormData() : new FormData(event.currentTarget);
    if (useSample) body.set('sample_sku', sku);
    const inputRevision = ws.latest().revision;
    setForecast(null);
    ws.setMessage('');
    ws.setBusy(true);
    const started = performance.now();
    setProgress(useSample ? '24주 샘플 실적으로 발주량을 예측하고 있습니다.' : '파일의 주간 실적을 읽고 상품별 발주량을 예측하고 있습니다.');
    try {
      const data = await (await api('/api/order-forecast', { method: 'POST', body })).json() as ForecastData;
      const prediction = data.results.find(entry => entry.sku === sku);
      if (prediction?.quantity != null) {
        // Show the completed steps using the server's measurements, within a 3.5 s minimum.
        const stages = [
          `연속 ${prediction.weeks}주 실적을 확인했습니다.`,
          prediction.trials
            ? `AutoML이 ${prediction.trials}개 조합을 최근 ${prediction.validation_weeks}주 실적으로 비교했습니다.`
            : '주간 실적에서 발주량의 변화 추세를 계산했습니다.',
          `${forecastMethodName(prediction.method ?? '')} 모델로 예측한 결과를 표시합니다.`,
        ];
        for (const [i, message] of stages.entries()) {
          const remaining = 3500 - (performance.now() - started);
          if (remaining <= 0) break;
          setProgress(message);
          await new Promise(resolve => window.setTimeout(resolve, remaining / (stages.length - i)));
        }
      }
      setForecast({ revision: inputRevision, data, sampleSku: useSample ? sku : undefined });
    } catch (err) {
      ws.setMessage(errorMessage(err));
    } finally {
      setProgress('');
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
      <div className="forecast-inputs">
        <div className="forecast-help">
          <button type="button" className="btn btn-sm" onClick={downloadTemplate}>엑셀 양식 다운로드</button>
          <p>첫 시트에 최근 4주 날짜와 SKU가 채워져 있습니다. 노란 칸에 발주량을 입력한 뒤 저장해 첨부하세요. 두 번째 시트는 작성 예시입니다.</p>
          <dl className="forecast-columns">
            <dt>필수</dt><dd>주차 시작일, SKU, 발주량</dd>
            <dt>선택</dt><dd>행사 여부, 기초 재고</dd>
          </dl>
          <p>직접 만든 엑셀(.xlsx)이나 CSV도 위 열 순서로 올릴 수 있습니다. 월요일 기준 연속 4주 이상, 발주가 없던 주는 0으로 입력하세요.</p>
        </div>
        <details className="disclosure forecast-more">
          <summary>입력 예시와 다음 주 계획</summary>
          <p>예시 <code>2026-03-02, {sku}, 120, 1, 35</code></p>
          <p>행사가 있으면 1, 없으면 0을 입력하세요. 기초 재고는 주 시작 시점의 재고 수량입니다.</p>
          <p>다음 주 계획이 있으면 마지막 실적 바로 다음 주 행에 행사 여부나 기초 재고를 입력하고 발주량은 비워 두세요.</p>
        </details>
        <form id="forecast-form" className="forecast-form" onSubmit={submit} aria-busy={predicting}>
          <div className="field" hidden={useSample}>
            <label htmlFor={`forecast-file-${index}`}>발주 실적</label>
            <input id={`forecast-file-${index}`} type="file" name="file" accept=".xlsx,.csv" disabled={useSample} required={!useSample} />
          </div>
          <label className="check forecast-sample">
            <input type="checkbox" checked={useSample} onChange={event => setUseSample(event.target.checked)} />샘플 데이터 사용
          </label>
          <button className="btn btn-primary" type="submit">{predicting ? '예측 중…' : '다음 주 예측'}</button>
        </form>
        {useSample && <p className="forecast-help">이 상품의 24주 샘플 실적과 다음 주 행사 및 재고 계획으로 예측합니다.</p>}
      </div>
      {predicting && (
        <div className="forecast-progress" role="status">
          <span className="spinner" aria-hidden="true" />
          <p>{progress}</p>
        </div>
      )}
      {result && (
        <div className="forecast-result">
          <div className="forecast-result-summary" role="status">
            <p>{forecast?.sampleSku ? '샘플 / ' : ''}{result.week} 주 예상 발주량</p>
            {item?.quantity != null && <strong className="forecast-quantity">{item.quantity.toLocaleString('ko-KR')}개</strong>}
            <p>{describe(item)}</p>
            {item?.quantity != null && (
              <p className="forecast-caution">
                <IconAlertTriangle size={17} stroke={1.75} aria-hidden="true" />
                <span>예측값은 실제 수요와 다를 수 있습니다. 발주 전에 재고와 행사 일정을 확인하세요.</span>
              </p>
            )}
          </div>
          {item?.quantity != null && !!item.history?.length && (
            <ForecastChart series={item.history} backtest={item.backtest} backtestMae={item.backtest_mae}
              prediction={{ week: result.week, quantity: item.quantity }} />
          )}
          {!!item?.comparison?.length && (
            <details className="disclosure forecast-more">
              <summary>모델별 검증 오차</summary>
              {!!item.trials && <p>AutoML이 {item.trials}개 조합을 시간순으로 검증했습니다. 모델별로 평균 절대오차가 가장 작은 설정을 표시합니다.</p>}
              <dl className="forecast-comparison">
                {item.comparison.map(candidate => (
                  <div key={candidate.method}>
                    <dt>
                      {forecastMethodName(candidate.method)}{candidate.method === item.method && ' (선택)'}
                      {candidate.setting != null && <small>{settingLabel(candidate.method, candidate.setting)}</small>}
                    </dt>
                    <dd>{candidate.mae.toLocaleString('ko-KR')}개</dd>
                  </div>
                ))}
              </dl>
            </details>
          )}
        </div>
      )}
    </section>
  );
}
