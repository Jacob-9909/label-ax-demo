"""Forecast next week's order volume from completed weekly SKU totals."""
import csv
from dataclasses import dataclass
from datetime import date, timedelta
from io import BytesIO, StringIO
from itertools import islice
from statistics import linear_regression, mean

import lightgbm as lgb
import numpy as np
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font, PatternFill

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


def trend(values, window=8):
    recent = values[-window:]
    slope, intercept = linear_regression(range(len(recent)), recent)
    return max(0, slope * len(recent) + intercept)


RIDGE_PENALTIES = (1.0, 0.1, 10.0)
BOOST_ROUNDS = (30, 10, 60)
BACKTEST_WEEKS = 10
MAX_VALIDATION = 8


def ridge_predictions(matrix, target, planned):
    center = matrix.mean(axis=0)
    scale = matrix.std(axis=0)
    scale[scale == 0] = 1
    matrix = (matrix - center) / scale
    gram = matrix.T @ matrix
    rhs = matrix.T @ (target - target.mean())
    query = (planned - center) / scale
    predictions = {}
    for penalty in RIDGE_PENALTIES:
        weights = np.linalg.solve(gram + penalty * np.eye(matrix.shape[1]), rhs)
        predictions[penalty] = max(0, float(target.mean() + query @ weights))
    return predictions


def factors_model(items, names, i):
    # Only the known plan inputs are read from the target week.
    observed = items[max(0, i-26):i]
    matrix = np.array([[getattr(item, name) for name in names] for item in observed], dtype=float)
    target = np.array([item.quantity for item in observed], dtype=float)
    planned = np.array([getattr(items[i], name) for name in names], dtype=float)
    planned = planned.clip(matrix.min(axis=0), matrix.max(axis=0))
    return ridge_predictions(matrix, target, planned)


def boosted_forecasts(items):
    """Fit each rolling origin once, reusing trees across round counts."""
    count = len(items)
    if count < 16:
        return {}
    values = np.asarray([item.quantity for item in items], dtype=float)
    windows = np.lib.stride_tricks.sliding_window_view(values, 4)
    params = {
        'objective': 'regression', 'learning_rate': 0.1, 'num_leaves': 4,
        'max_depth': 2, 'min_data_in_leaf': 3, 'lambda_l2': 1.0,
        'num_threads': 1, 'verbosity': -1, 'force_col_wise': True,
    }
    predictions = {}
    # Each row contains the previous four weeks. The first fit needs eight rows.
    for target in range(max(12, count - BACKTEST_WEEKS - MAX_VALIDATION), count + 1):
        rows = target - 4
        training = lgb.Dataset(windows[:rows], label=values[4:target])
        model = lgb.train(params, training, num_boost_round=max(BOOST_ROUNDS), keep_training_booster=True)
        predictions[target] = {}
        for rounds in BOOST_ROUNDS:
            estimate = model.predict(windows[rows:rows+1], num_iteration=rounds, num_threads=1)[0]
            predictions[target][rounds] = max(0, float(estimate))
    return predictions


ORDER_COLUMNS = ['주차 시작일', 'SKU', '발주량', '행사 여부', '기초 재고']


def sample_rows(sku, today):
    next_week = today - timedelta(days=today.weekday())
    for i in range(24):
        week = next_week - (24 - i) * WEEK
        promotion = int(i % 5 in (1, 3))
        stock = 50 + i * 19 % 85
        noise = (i * 13 % 17) - 8
        yield week, sku, 145 + 70 * promotion - stock // 2 + noise, promotion, stock
    yield next_week, sku, None, 1, 64


def sample_csv(sku, today):
    output = StringIO()
    writer = csv.writer(output)
    writer.writerow(ORDER_COLUMNS)
    writer.writerows(sample_rows(sku, today))
    return output.getvalue().encode('utf-8')


def order_workbook(sku, today):
    book = Workbook()
    orders = book.active
    orders.title = '발주 실적'
    example = book.create_sheet('작성 예시')
    for sheet in book:
        sheet.append(ORDER_COLUMNS)
        sheet.freeze_panes = 'A2'
        for cell, width in zip(sheet[1], (18, 26, 15, 15, 15)):
            sheet.column_dimensions[cell.column_letter].width = width
            cell.font = Font(bold=True, color='FFFFFF')
            cell.fill = PatternFill('solid', fgColor='254662' if cell.column <= 3 else '536C78')
    monday = today - timedelta(days=today.weekday())
    for weeks_ago in range(4, 0, -1):
        orders.append([monday - weeks_ago * WEEK, sku])
        orders.cell(orders.max_row, 3).fill = PatternFill('solid', fgColor='FFF0BA')
    for row in sample_rows(sku, today):
        example.append(row)
    for sheet in book:
        for cell in sheet['B'][1:]:
            cell.data_type = 's'  # SKU codes beginning with "=" are literal text.
            cell.number_format = '@'
    output = BytesIO()
    book.save(output)
    return output.getvalue()


def weekly_features(values, first_week):
    """Row zero predicts week five from weeks one through four."""
    windows = np.lib.stride_tricks.sliding_window_view(values, 4)
    stats = np.column_stack((
        windows.mean(axis=1), windows.std(axis=1),
        windows[:, -1] - windows[:, -2],
        windows @ np.array([-0.3, -0.1, 0.1, 0.3]),  # least-squares slope over four weeks
    ))
    weeks = [first_week + i * WEEK for i in range(4, len(values) + 1)]
    calendar = np.column_stack((stats, [week.day <= 7 for week in weeks]))
    phase = np.array([week.toordinal() for week in weeks]) * (2 * np.pi / 365.2425)
    annual = np.column_stack((calendar, np.sin(phase), np.cos(phase)))
    return {'weekly': stats, 'calendar': calendar, 'annual': annual}


def rolling_candidates(items, first_week):
    """One-step forecasts keyed by (method, setting), shared across overlapping validation folds."""
    values = [item.quantity for item in items]
    features = weekly_features(values, first_week) if len(items) >= 16 else {}
    boosted = boosted_forecasts(items)
    origins = {}
    for target in range(max(4, len(items) - BACKTEST_WEEKS - MAX_VALIDATION), len(items) + 1):
        past = values[:target]
        candidates = {('trend', window): trend(past, window) for window in (8, 4, 12)
                      if window == 8 or window <= target}
        observed = np.asarray(past, dtype=float)
        for lag in range(1, min(8, target - 8) + 1):
            estimates = ridge_predictions(observed[:-lag, None], observed[lag:], observed[[-lag]])
            for penalty, estimate in estimates.items():
                candidates[f'lag-{lag}', penalty] = estimate
        rows = target - 4
        for method, matrix in features.items():
            if rows < (52 if method == 'annual' else 8):
                continue
            estimates = ridge_predictions(matrix[:rows], observed[4:], matrix[rows])
            for penalty, estimate in estimates.items():
                candidates[method, penalty] = estimate
        for rounds, estimate in boosted.get(target, {}).items():
            candidates['lightgbm', rounds] = estimate
        if target >= 52:
            candidates['seasonal', None] = past[-52]
        origins[target] = candidates
    return origins


def predict_next(items, plan=None, *, origins):
    count = len(items)
    if count < 8:
        estimate = round(trend([item.quantity for item in items])) if count >= 4 else None
        return {'method': 'trend' if count >= 4 else None, 'quantity': estimate, 'mae': None,
                'comparison': [], 'validation_weeks': 0, 'trials': 0}
    validation = MAX_VALIDATION if count >= 24 else 4
    if count >= 56:
        validation = min(validation, count - 52)
    names = []
    last_missing = -1
    if plan and count >= 12:
        names = [name for name in ('promotion', 'stock') if getattr(plan, name) is not None
                 and all(getattr(item, name) is not None for item in items[-12:])]
        if names:
            last_missing = max((i for i, item in enumerate(items)
                                if any(getattr(item, name) is None for name in names)), default=-1)
            validation = min(validation, count - (last_missing + 1) - 8)
    start = count - validation
    # Only candidates available at the first origin have a full validation window.
    folds = [origins[i].copy() for i in range(start, count + 1)]
    if names:
        model_items = items[last_missing+1:] + [plan]
        for i, fold in enumerate(folds, start):
            for penalty, estimate in factors_model(model_items, names, i - last_missing - 1).items():
                fold['factors', penalty] = estimate

    scores = {}
    for key in folds[0]:
        scores[key] = mean(abs(fold[key] - item.quantity)
                           for fold, item in zip(folds[:-1], items[start:]))
    ranked = sorted(scores, key=scores.get)
    winner = ranked[0]
    comparison = []
    seen = set()
    for method, setting in ranked:
        family = method.split('-')[0]
        if family in seen:
            continue
        seen.add(family)
        comparison.append({'method': method, 'setting': setting, 'mae': round(scores[method, setting], 1)})
    return {'method': winner[0], 'setting': winner[1], 'quantity': round(folds[-1][winner]),
            'mae': comparison[0]['mae'], 'comparison': comparison,
            'validation_weeks': validation, 'trials': len(scores)}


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
        count = len(items)
        weeks = [(latest - (count - 1 - i) * WEEK).isoformat() for i in range(count)]
        origins = rolling_candidates(items, latest - (count - 1) * WEEK)
        backtest = []
        backtest_errors = []
        # Past uploads don't identify which planned inputs were available before each target week.
        for i in range(max(4, count - BACKTEST_WEEKS), count):
            past = predict_next(items[:i], origins=origins)
            backtest.append({'week': weeks[i], 'quantity': past['quantity'], 'method': past['method']})
            backtest_errors.append(abs(past['quantity'] - items[i].quantity))
        results.append({
            'sku': sku, 'weeks': count, **predict_next(items, series.get(latest + WEEK), origins=origins),
            'history': [{'week': week, 'quantity': item.quantity} for week, item in zip(weeks[-24:], items[-24:])],
            'backtest': backtest,
            'backtest_mae': round(mean(backtest_errors), 1) if backtest_errors else None,
        })
    return {'week': (latest + WEEK).isoformat(), 'results': results}
