from datetime import date
from io import BytesIO
import unittest

from openpyxl import Workbook

from app.services.excel_import import ExcelError
from app.services.order_forecast import WEEK, Week, boosted_forecasts, forecast, read_history, sample_csv


class OrderForecastTest(unittest.TestCase):
    def test_xlsx_uses_known_promotion_and_stock_for_next_week(self):
        book = Workbook()
        book.active.append(['주차 시작일', 'SKU', '발주량', '기초 재고', '행사 여부'])
        start = date(2025, 1, 6)
        for i in range(20):
            stock, promotion = 10 + 20 * (i % 3), int(i % 4 == 0)
            for sku in ('0001', '0002'):
                book.active.append([start + i * WEEK, sku, 50 + promotion * 80 - stock, stock, promotion])
        book.active.append([start + 20 * WEEK, '0001', None, 10, 1])
        book.active.append([start + 20 * WEEK, '0002', None, 50, 0])
        file = BytesIO()
        book.save(file)
        history, latest = read_history(file.getvalue(), 'orders.xlsx', start + 20 * WEEK)
        high, low = forecast(history, latest, ['0001', '0002'])['results']
        self.assertEqual((high['method'], low['method']), ('factors', 'factors'))
        self.assertGreater(high['quantity'], 100)
        self.assertLess(low['quantity'], 10)
        self.assertLess(high['mae'], 10)

    def test_csv_selects_seasonal_when_it_matches_held_out_weeks(self):
        start = date(2024, 1, 1)
        rows = ['week,sku,quantity'] + [f'{start + i * WEEK},A,{100 if i % 52 in (1,3) else 10}' for i in range(56)]
        history, latest = read_history('\n'.join(rows).encode(), 'orders.csv', start + 56 * WEEK)
        seasonal, missing = forecast(history, latest, ['A', 'B'])['results']
        self.assertEqual((seasonal['weeks'], seasonal['method'], seasonal['quantity'], seasonal['mae']), (56, 'seasonal', 10, 0))
        self.assertEqual(len(seasonal['history']), 24)
        self.assertEqual(seasonal['history'][-1], {'week': latest.isoformat(), 'quantity': 100})
        self.assertIsNone(missing['quantity'])
        self.assertEqual(missing['history'], [])

    def test_annual_features_need_a_full_year_before_validation(self):
        start = date(2025, 1, 6)
        series = {start + i * WEEK: Week(100 + i % 7, None, None) for i in range(64)}
        for count in (63, 64):
            result, = forecast({'A': series}, start + (count - 1) * WEEK, ['A'])['results']
            methods = {entry['method'] for entry in result['comparison']}
            self.assertEqual('annual' in methods, count == 64)

    def test_sample_applies_the_same_model_selection_to_weekly_history(self):
        today = date(2026, 12, 23)
        data = sample_csv('SKU, 001', today)
        history, latest = read_history(data, 'sample.csv', today)
        result = forecast(history, latest, ['SKU, 001'])
        self.assertEqual(result['week'], '2026-12-21')
        item, = result['results']
        self.assertEqual(len(item['history']), 24)
        self.assertEqual((item['method'], item['setting'], item['quantity'], item['mae']), ('factors', 0.1, 185, 3.7))
        self.assertEqual((item['validation_weeks'], item['trials']), (8, 39))
        self.assertEqual(item['comparison'][0]['mae'], min(entry['mae'] for entry in item['comparison']))
        self.assertEqual([entry['method'] for entry in item['comparison']], ['factors', 'lag-5', 'weekly', 'calendar', 'lightgbm', 'trend'])
        self.assertEqual(item['backtest'][-1]['method'], 'lag-5')
        self.assertIn('lightgbm', [point['method'] for point in item['backtest']])
        self.assertEqual(item['backtest_mae'], 19.4)

    def test_automl_replays_selection_without_observing_later_weeks(self):
        today = date(2026, 12, 23)
        history, latest = read_history(sample_csv('A', today), 'sample.csv', today)
        result, = forecast(history, latest, ['A'])['results']
        for point in result['backtest']:
            target = date.fromisoformat(point['week'])
            earlier = {week: row for week, row in history['A'].items() if week < target}
            replay, = forecast({'A': earlier}, target - WEEK, ['A'])['results']
            self.assertEqual((point['method'], point['quantity']), (replay['method'], replay['quantity']))

    def test_boosting_uses_only_completed_weeks_at_each_origin(self):
        items = [Week((i * 37) % 100, None, None) for i in range(30)]
        predictions = boosted_forecasts(items)
        self.assertEqual(boosted_forecasts(items[:15]), {})
        for target in (16, 20, 29):
            self.assertAlmostEqual(predictions[target], boosted_forecasts(items[:target])[target])

    def test_backtest_predicts_each_week_from_its_own_prior_history(self):
        start = date(2026, 1, 5)
        weeks = [start + i * WEEK for i in range(14)]
        series = {week: Week(i * 10, None, None) for i, week in enumerate(weeks)}
        original, = forecast({'A': series}, weeks[-1], ['A'])['results']
        self.assertEqual([point['week'] for point in original['backtest']], [week.isoformat() for week in weeks[4:]])
        self.assertEqual([point['quantity'] for point in original['backtest'][:2]], [40, 50])
        series[weeks[4]] = Week(400, 1, 40)
        recalculated, = forecast({'A': series}, weeks[-1], ['A'])['results']
        self.assertEqual([point['quantity'] for point in recalculated['backtest'][:2]], [40, 338])
        short_series = {week: series[week] for week in weeks[:5]}
        partial, = forecast({'A': short_series}, weeks[4], ['A'])['results']
        self.assertEqual(partial['backtest'], [{'week': weeks[4].isoformat(), 'quantity': 40, 'method': 'trend'}])

    def test_plan_must_follow_the_latest_actual_week(self):
        rows = 'week,sku,quantity,promotion\n2025-01-06,A,20,0\n2025-01-20,A,,1'
        with self.assertRaisesRegex(ExcelError, '바로 다음 주'):
            read_history(rows.encode(), 'orders.csv', date(2025, 1, 20))
