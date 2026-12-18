"""Read product rows from an .xlsx or .csv file whose layout is not fixed yet.

The server finds the sheet and header row and returns the cells as text with a suggested
column -> field mapping. The browser lets the user correct the mapping before importing.
"""
import csv
import io
import re
from datetime import date, datetime

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

MAX_XLSX = 10 * 1024 * 1024
MAX_ROWS = 200
MAX_COLS = 40
HEADER_SCAN = 20

# Header aliases, compared after removing spaces and punctuation. Real vendor files will add more.
ALIASES = {
    'sku': ['sku', '품번', '상품코드', '제품코드', '품목코드', '상품번호', '모델명', 'itemcode', 'productcode', 'model'],
    'name': ['name', '상품명', '제품명', '품명', '품목명', '상품이름', 'productname', 'itemname'],
    'price_krw': ['price_krw', '가격', '판매가', '소비자가', '판매가격', '소비자가격', '단가', 'price', '가격원'],
    'spec': ['spec', '재질규격', '규격재질', '규격', '재질', '소재', '사이즈', '용량', 'material', 'size'],
    'origin': ['origin', '원산지', '제조국', '생산국', 'countryoforigin', 'madein'],
    'caution': ['caution', '취급주의', '주의사항', '주의', '경고문구', '경고', 'warning'],
    'age': ['age', '사용연령', '권장연령', '연령', '사용가능연령'],
    'kc': ['kc', 'kc번호', 'kc인증번호', '인증번호', 'kc인증', 'kc certificate'],
    'kc_required': ['kc_required', 'kc대상', 'kc인증대상', 'kc대상여부', '인증대상', '인증대상여부'],
    'invoice_qty': ['invoice_qty', '인보이스수량', '발주수량', '주문수량', '입고수량', '수량', 'qty', 'quantity'],
    'label_qty': ['label_qty', '라벨수량', '출력수량', '인쇄수량', '라벨매수'],
}


class ExcelError(ValueError):
    """Problem with the uploaded workbook that the user can fix."""


def norm(text):
    return re.sub(r'[\s_()/\[\]·.,:-]+', '', str(text).lower())


NORMALIZED = {field: [norm(a) for a in aliases] for field, aliases in ALIASES.items()}


def match_field(header):
    """Best field for a header: exact alias first, then the longest alias contained in it."""
    h = norm(header)
    if not h:
        return None, 0
    for field, aliases in NORMALIZED.items():
        if h in aliases:
            return field, 100
    best, score = None, 0
    for field, aliases in NORMALIZED.items():
        for alias in aliases:
            if len(alias) >= 2 and alias in h and len(alias) > score:
                best, score = field, len(alias)
    return best, score


def cell_text(value):
    if value is None:
        return ''
    if isinstance(value, bool):
        return '예' if value else '아니요'
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    if isinstance(value, (datetime, date)):
        return value.date().isoformat() if isinstance(value, datetime) else value.isoformat()
    return ' '.join(str(value).split())


def suggest(headers):
    """Assign each field to at most one column, strongest match first."""
    candidates = sorted(((score, i, field) for i, h in enumerate(headers) for field, score in [match_field(h)] if field), reverse=True)
    mapping, used = [None]*len(headers), set()
    for score, i, field in candidates:
        if field in used or mapping[i]:
            continue
        mapping[i] = field
        used.add(field)
    return mapping


def sheet_table(ws):
    rows = []
    for row in ws.iter_rows(min_row=1, max_row=min(ws.max_row, MAX_ROWS + HEADER_SCAN + 50), max_col=min(ws.max_column, MAX_COLS), values_only=True):
        rows.append([cell_text(v) for v in row])
    # Merged header cells: only the top-left cell has a value; copy it across the merge.
    for merged in ws.merged_cells.ranges:
        if merged.min_row > len(rows):
            continue
        value = rows[merged.min_row-1][merged.min_col-1] if merged.min_col-1 < len(rows[merged.min_row-1]) else ''
        for r in range(merged.min_row, min(merged.max_row, len(rows))+1):
            for c in range(merged.min_col, min(merged.max_col, MAX_COLS)+1):
                if c-1 < len(rows[r-1]) and not rows[r-1][c-1]:
                    rows[r-1][c-1] = value
    return rows


def find_header(rows):
    best = (0, None)
    for i, row in enumerate(rows[:HEADER_SCAN]):
        found = {match_field(v)[0] for v in row if v} - {None}
        if len(found) > best[0]:
            best = (len(found), i)
    return best


def csv_rows(data):
    """CSV saved by Excel in Korea is often CP949; UTF-8 (with or without BOM) is tried first."""
    for encoding in ('utf-8-sig', 'cp949'):
        try:
            text = data.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    else:
        raise ExcelError('CSV 글자 인코딩을 알 수 없습니다. UTF-8 또는 CP949(엑셀 기본)로 저장해 주세요.')
    try:
        dialect = csv.Sniffer().sniff(text[:4096], delimiters=',;\t')
    except csv.Error:
        dialect = csv.excel
    try:
        rows = [[cell_text(v) for v in row[:MAX_COLS]] for row in csv.reader(io.StringIO(text), dialect)]
    except csv.Error as exc:
        raise ExcelError(f'CSV 형식을 읽을 수 없습니다: {exc}') from exc
    return rows[:MAX_ROWS + HEADER_SCAN + 50]


def read_workbook(data, name, sheet=None):
    lower = name.lower()
    if not lower.endswith(('.xlsx', '.xlsm', '.csv')):
        raise ExcelError('.xlsx 또는 .csv 파일만 읽을 수 있습니다. .xls 파일은 엑셀에서 .xlsx로 다시 저장해 주세요.')
    if len(data) > MAX_XLSX:
        raise ExcelError('파일은 10MB 이하여야 합니다.')
    if lower.endswith('.csv'):
        return table_result(name, 'CSV', ['CSV'], csv_rows(data))
    try:
        wb = load_workbook(io.BytesIO(data), data_only=True)
    except Exception as exc:
        raise ExcelError('엑셀 파일을 열 수 없습니다. 암호가 없는 .xlsx 파일인지 확인하세요.') from exc
    try:
        sheets = [ws.title for ws in wb.worksheets if ws.sheet_state == 'visible'][:20]
        if not sheets:
            raise ExcelError('보이는 시트가 없습니다.')
        if sheet is not None and sheet not in sheets:
            raise ExcelError('선택한 시트를 찾을 수 없습니다.')
        scored = []
        for title in ([sheet] if sheet else sheets):
            rows = sheet_table(wb[title])
            score, header = find_header(rows)
            scored.append((score, -sheets.index(title), title, rows, header))
        score, _, title, rows, header = max(scored)
    finally:
        wb.close()
    return table_result(name, title, sheets, rows)


def table_result(name, title, sheets, rows):
    score, header = find_header(rows)
    if score < 2:
        where = 'CSV 파일' if title == 'CSV' else f"'{title}' 시트"
        raise ExcelError(f"{where}에서 상품명, 품번 같은 열 제목을 찾지 못했습니다. 위쪽 {HEADER_SCAN}줄 안에 열 제목 줄이 있어야 합니다.")
    headers = rows[header]
    width = max((i+1 for i, h in enumerate(headers) if h), default=0)
    body = [r[:width] + ['']*(width-len(r[:width])) for r in rows[header+1:]]
    body = [r for r in body if any(r)]
    skipped = max(0, len(body) - MAX_ROWS)
    body = body[:MAX_ROWS]
    mapping = suggest(headers[:width])
    columns = [{'index': i, 'letter': get_column_letter(i+1), 'header': headers[i], 'field': mapping[i],
                'samples': [r[i] for r in body if r[i]][:3]} for i in range(width)]
    return {'file': name, 'sheet': title, 'sheets': sheets, 'header_row': header+1, 'columns': columns, 'rows': body, 'skipped': skipped}


SAMPLE_HEADERS = ['No', '품번', '상품명', '판매가', '재질/규격', '원산지', '사용연령', '주의사항', 'KC 대상', 'KC 인증번호', '발주수량', '라벨수량', '비고']
SAMPLE_ROWS = [
    [1, 'GD-2601-KR', '윈터 베어 아크릴 키링', 12000, '아크릴, 스틸 / 45x60mm', '대한민국', '14세 이상', '화기 주의, 보호 필름 제거 후 사용', 'N', '', 120, 120, ''],
    [2, 'GD-2602-KR', '코지 코튼 에코백 (아이보리)', 24000, '면 100% (10수) / 360x400mm', '대한민국', '14세 이상', '찬물 단독 손세탁 권장', 'N', '', 80, 80, '신규'],
    [3, 'GD-2603-KR', '세라믹 머그컵 350ml', 18000, '도자기제 / 350ml', '대한민국', '14세 이상', '급격한 온도 변화 주의', 'N', '', 100, 100, ''],
    [4, 'GD-2607-KR', '스노우맨 봉제 키링', 15000, '폴리에스터 / 100mm', '중국', '3세 이상', '작은 부품 삼킴 주의', 'Y', 'CB061R1234-5678', 50, 50, '완구 KC'],
    [5, 'GD-2608-KR', '윈터 데스크 캘린더', 9800, '종이 / 150x120mm', '대한민국', '', '모서리에 베이지 않도록 주의', 'N', '', 200, 180, '수량 재확인'],
]


def sample_csv():
    """The same sample as CSV, as Excel in Korea saves it (UTF-8 with BOM)."""
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(SAMPLE_HEADERS)
    writer.writerows(SAMPLE_ROWS)
    return ('\ufeff' + out.getvalue()).encode('utf-8')


def sample_workbook():
    """Vendor-style sheet: title and notes above the header, Korean headers, numbers as numbers."""
    wb = Workbook()
    ws = wb.active
    ws.title = '상품정보'
    ws['A1'] = '굿즈컴퍼니 상품 정보 (2026 겨울 입고)'
    ws['A1'].font = Font(bold=True, size=14)
    ws['A2'] = '작성일 2026-12-15 / 담당 김라벨'
    headers, rows = SAMPLE_HEADERS, SAMPLE_ROWS
    fill = PatternFill('solid', fgColor='DCE6F5')
    for c, h in enumerate(headers, 1):
        cell = ws.cell(row=4, column=c, value=h)
        cell.font, cell.fill, cell.alignment = Font(bold=True), fill, Alignment(horizontal='center')
    for r, values in enumerate(rows, 5):
        for c, v in enumerate(values, 1):
            ws.cell(row=r, column=c, value=v)
        ws.cell(row=r, column=4).number_format = '#,##0'
    for c, w in enumerate([5, 14, 28, 10, 28, 10, 10, 30, 8, 18, 10, 10, 12], 1):
        ws.column_dimensions[get_column_letter(c)].width = w
    notes = wb.create_sheet('작성 안내')
    notes['A1'] = '상품정보 시트의 4번째 줄이 열 제목입니다.'
    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()
