"""Forecast next week's order volume from completed weekly SKU totals."""
from dataclasses import dataclass
from datetime import date, timedelta
from io import BytesIO
from itertools import islice
from statistics import linear_regression, mean

import numpy as np
from openpyxl import load_workbook

from app.services.excel_import import ExcelError, cell_text, check_xlsx_size, csv_rows, norm

MAX_ROWS = 20_000
MAX_UPLOAD = 2 * 1024 * 1024
WEEK = timedelta(weeks=1)
HEADERS = ({'주차', '주차시작일', 'week'}, {'sku', '상품코드', '품번'}, {'발주량', '발주수량', 'quantity'})
FACTORS = {'행사여부': 'promotion', '기초재고': 'stock', 'promotion': 'promotion', 'openingstock': 'stock'}


@dataclass(frozen=True)
class Week:
    quantity: int | None
    promotion: int | None
    stock: int | None


def read_history(data, name, today): # try except 너무 많아서, 전처리 단계 필요해보임
    if len(data) > MAX_UPLOAD:
        raise ExcelError('발주 실적 파일은 2MB 이하여야 합니다.')
    if name.lower().endswith('.csv'):
        rows = csv_rows(data, MAX_ROWS + 2)
    elif name.lower().endswith('.xlsx'):
        try:
            check_xlsx_size(data, 20 * 1024 * 1024, '발주 실적 엑셀')
            book = load_workbook(BytesIO(data), read_only=True, data_only=True)
            try:
                sheet = next(sheet for sheet in book.worksheets if sheet.sheet_state == 'visible')
                sheet.reset_dimensions()
                rows = [[cell_text(value) for value in row] for row in islice(
                    sheet.iter_rows(max_col=6, values_only=True), MAX_ROWS + 2)]
            finally:
                book.close()
        except ExcelError:
            raise
        except Exception as exc:
            raise ExcelError('발주 실적 엑셀의 첫 번째 표시 시트를 읽을 수 없습니다.') from exc
    else:
        raise ExcelError('발주 실적은 .csv 또는 .xlsx 파일로 올려 주세요.')
    if len(rows) > MAX_ROWS + 1:
        raise ExcelError('발주 실적은 최대 20,000행까지 읽을 수 있습니다.')
    if not rows or len(rows[0]) < 3 or any(
        norm(value) not in aliases for value, aliases in zip(rows[0], HEADERS)
    ):
        raise ExcelError('첫 줄에 주차 시작일, SKU, 발주량 순으로 열 제목을 입력하세요.')
    columns = {}
    for index, header in enumerate(rows[0][3:], 3):
        if not header:
            continue
        factor = FACTORS.get(norm(header))
        if not factor or factor in columns:
            raise ExcelError('추가 열에는 행사 여부와 기초 재고를 각각 한 번씩 사용할 수 있습니다.')
        columns[factor] = index

    history = {}
    for number, row in enumerate(rows[1:], 2):
        if not any(row):
            continue
        try:
            raw_week, sku, raw_quantity = row[:3]
            week = date.fromisoformat(raw_week)
            quantity = int(raw_quantity) if raw_quantity else None
            if week.isoformat() != raw_week or week.year < 1900 or week.weekday() or not sku or len(sku) > 500:
                raise ValueError
            if quantity is not None and ((today - week).days < 7 or not 0 <= quantity <= 1_000_000):
                raise ValueError
        except (ValueError, OverflowError) as exc:
            raise ExcelError(f'{number}행의 날짜, SKU, 수량을 확인하세요. 완료된 주의 월요일과 정수 수량을 입력해야 합니다.') from exc
        raw = {factor: row[index] for factor, index in columns.items() if index < len(row) and row[index]}
        if any(value for index, value in enumerate(row[3:], 3) if index not in columns.values()):
            raise ExcelError(f'{number}행에 열 이름이 없는 값이 있습니다.')
        promotion = raw.get('promotion')
        promotion_values = {'0':0, '아니요':0, 'false':0, '1':1, '예':1, 'true':1}
        try:
            promotion = promotion_values[promotion.casefold()] if promotion is not None else None
            stock = int(raw['stock']) if 'stock' in raw else None
            if stock is not None and not 0 <= stock <= 1_000_000:
                raise ValueError
        except (ValueError, KeyError) as exc:
            raise ExcelError(f'{number}행의 행사 여부는 0 또는 1, 기초 재고는 0 이상의 정수로 입력하세요.') from exc
        if quantity is None and not raw:
            raise ExcelError(f'{number}행에 발주량 또는 다음 주 행사와 재고 계획을 입력하세요.')
        series = history.setdefault(sku, {})
        if week in series:
            raise ExcelError(f'{number}행에 같은 SKU의 주간 실적이 중복되어 있습니다.')
        series[week] = Week(quantity, promotion, stock)
    latest = max((week for series in history.values() for week, item in series.items()
                  if item.quantity is not None), default=None)
    if latest is None:
        raise ExcelError('발주 실적이 비어 있습니다.')
    for series in history.values():
        if any(week != latest + WEEK for week, item in series.items() if item.quantity is None):
            raise ExcelError('발주량이 빈 계획 행은 마지막 실적의 바로 다음 주에만 넣을 수 있습니다.')
    return history, latest


def trend(values):
    recent = values[-8:]
    slope, intercept = linear_regression(range(len(recent)), recent)
    return max(0, slope * len(recent) + intercept)


def factors_model(items, names, i): # 회귀 모델을 사용하는 게 아니라서, 수정 필요
    # Fit only earlier weeks. The current row contributes known inputs, never its quantity.
    observed = items[max(0, i-26):i]
    matrix = np.array([[getattr(item, name) for name in names] for item in observed], dtype=float)
    target = np.array([item.quantity for item in observed], dtype=float)
    planned = np.array([getattr(items[i], name) for name in names], dtype=float)
    planned = planned.clip(matrix.min(axis=0), matrix.max(axis=0))
    center = matrix.mean(axis=0)
    scale = matrix.std(axis=0)
    scale[scale == 0] = 1
    matrix = (matrix - center) / scale
    weights = np.linalg.solve(matrix.T @ matrix + np.eye(len(names)), matrix.T @ (target - target.mean()))
    return max(0, float(target.mean() + ((planned - center) / scale) @ weights))


def forecast(history, latest, products):
    results = []
    for sku in products:
        items = []
        series = history.get(sku, {})
        week = latest
        while week in series and len(items) < 104:
            items.append(series[week])
            week -= WEEK
        items.reverse()
        values = [item.quantity for item in items]
        count = len(values)
        estimate, method = None, None
        error = None
        if count >= 4:
            estimate, method = mean(values[-4:]), 'mean'
        if count >= 8:
            candidates = {'mean': lambda i: mean(values[i-4:i]), 'trend': lambda i: trend(values[:i])}
            if count >= 56:
                candidates['seasonal'] = lambda i: values[i-52]
            plan = series.get(latest + WEEK)
            if plan:
                model_items = items[-30:]
                # Use the last uninterrupted run with all selected inputs, plus next week's plan.
                names = [name for name in ('promotion', 'stock') if getattr(plan, name) is not None
                         and all(getattr(item, name) is not None for item in model_items[-12:])]
                if names and count >= 12:
                    last_missing = max((i for i, item in enumerate(model_items)
                                        if any(getattr(item, name) is None for name in names)), default=-1)
                    model_items = model_items[last_missing+1:]
                    model_items.append(plan)
                    offset = count + 1 - len(model_items)
                    candidates['factors'] = lambda i: factors_model(model_items, names, i - offset)
            # Compare the same four one-week predictions for all eligible methods.
            errors = {name: mean(abs(values[i] - predict(i)) for i in range(count-4, count))
                      for name, predict in candidates.items()}
            method = min(errors, key=errors.get)
            estimate, error = candidates[method](count), round(errors[method], 1)
        results.append({'sku': sku, 'weeks': count, 'method': method,
                        'quantity': round(estimate) if estimate is not None else None, 'mae': error})
    return {'week': (latest + WEEK).isoformat(), 'results': results}
