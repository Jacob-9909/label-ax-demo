from datetime import date
from io import BytesIO
import unittest

from openpyxl import Workbook

from label_workspace.excel_import import ExcelError
from label_workspace.order_forecast import WEEK, forecast, read_history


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
        self.assertEqual(forecast(history, latest, ['A', 'B'])['results'], [
            {'sku':'A', 'weeks':56, 'method':'seasonal', 'quantity':10, 'mae':0},
            {'sku':'B', 'weeks':0, 'method':None, 'quantity':None, 'mae':None},
        ])

    def test_plan_must_follow_the_latest_actual_week(self):
        rows = 'week,sku,quantity,promotion\n2025-01-06,A,20,0\n2025-01-20,A,,1'
        with self.assertRaisesRegex(ExcelError, '바로 다음 주'):
            read_history(rows.encode(), 'orders.csv', date(2025, 1, 20))
