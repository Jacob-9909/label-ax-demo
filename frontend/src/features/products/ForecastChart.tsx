import { forecastMethodName, type ForecastPoint } from './stepState';

export function ForecastChart({ series, prediction, backtest = [], backtestMae }: {
  series: ForecastPoint[];
  prediction: ForecastPoint;
  backtest?: ForecastPoint[];
  backtestMae?: number | null;
}) {
  const points = [...series, prediction];
  const last = points.length - 1;
  const middle = Math.round(last / 2);
  const firstWeek = points[0].week;
  const lastWeek = points[last].week;
  const backtestByWeek = new Map(backtest.map(point => [point.week, point]));
  const pastPredictions = series.flatMap((point, index) => {
    const estimate = backtestByWeek.get(point.week);
    return estimate ? [{ ...estimate, index }] : [];
  });
  const maximum = Math.max(4, ...points.map(point => point.quantity), ...pastPredictions.map(point => point.quantity)) / 4;
  const magnitude = 10 ** Math.floor(Math.log10(maximum));
  const step = ([1, 2, 5, 10].find(value => value * magnitude >= maximum) ?? 10) * magnitude;
  const x = (index: number) => 1 + 98 * index / last;
  const y = (quantity: number) => 98 - 96 * quantity / (4 * step);
  const coordinates = points.map((point, index) => `${x(index)},${y(point.quantity)}`);
  const format = new Intl.NumberFormat('ko-KR');
  const description = `${firstWeek}부터 ${series[series.length - 1].week}까지 실제 발주량, ${lastWeek} 예측 ${format.format(prediction.quantity)}개`
    + (pastPredictions.length ? `, 최근 ${pastPredictions.length}주 사전 예측을 같은 주차에 비교` : '');

  return (
    <figure className="forecast-chart">
      <figcaption className="forecast-legend">
        <span className="forecast-key-actual">실제 발주량</span>
        {!!pastPredictions.length && <span className="forecast-key-backtest">
          최근 {pastPredictions.length}주 사전 예측{backtestMae != null && ` (평균 오차 ${format.format(backtestMae)}개)`}
        </span>}
        <span className="forecast-key-prediction">다음 주 예측</span>
      </figcaption>
      <div className="forecast-chart-grid">
        <div className="forecast-chart-scale" aria-hidden="true">
          {[4, 3, 2, 1, 0].map(tick => <span key={tick}>{format.format(tick * step)}</span>)}
        </div>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={description}>
          {[4, 3, 2, 1, 0].map(tick => (
            <line key={tick} className="forecast-grid-line" x1="0" x2="100" y1={y(tick * step)} y2={y(tick * step)} />
          ))}
          <polyline className="forecast-chart-actual" points={coordinates.slice(0, last).join(' ')} />
          <polyline className="forecast-chart-prediction" points={coordinates.slice(-2).join(' ')} />
          {pastPredictions.length > 1 && <polyline className="forecast-chart-backtest"
            points={pastPredictions.map(point => `${x(point.index)},${y(point.quantity)}`).join(' ')} />}
          {points.map((point, index) => {
            const isPrediction = index === last;
            const estimated = backtestByWeek.get(point.week);
            const comparison = estimated ? ` / 사전 예측 ${format.format(estimated.quantity)}개` : '';
            return (
              <line key={point.week} className={isPrediction ? 'forecast-dot forecast-dot-prediction' : 'forecast-dot'}
                x1={x(index)} x2={x(index)} y1={y(point.quantity)} y2={y(point.quantity) + 0.01}>
                <title>{point.week} {isPrediction ? '다음 주 예측' : '실제'} {format.format(point.quantity)}개{comparison}</title>
              </line>
            );
          })}
          {pastPredictions.map(point => (
            <line key={point.week} className="forecast-dot forecast-dot-backtest"
              x1={x(point.index)} x2={x(point.index)} y1={y(point.quantity)} y2={y(point.quantity) + 0.01}>
              <title>{point.week} 실제 {format.format(series[point.index].quantity)}개 / 사전 예측 {format.format(point.quantity)}개{point.method && ` / ${forecastMethodName(point.method)}`}</title>
            </line>
          ))}
        </svg>
        <div className="forecast-chart-dates" aria-hidden="true">
          <span>{firstWeek.slice(5).replace('-', '.')}</span>
          {last !== 1 && <span className="forecast-chart-mid-date" style={{ left: `${x(middle)}%` }}>{points[middle].week.slice(5).replace('-', '.')}</span>}
          <strong>{lastWeek.slice(5).replace('-', '.')}</strong>
        </div>
      </div>
    </figure>
  );
}
