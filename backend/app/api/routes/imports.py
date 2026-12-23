"""Product imports (PDF, Excel, CSV), sample files and the order forecast."""
import json
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.responses import Response
from starlette.concurrency import run_in_threadpool

from app.db import database as db
from app.db.history import history_insert
from app.services import excel_import, order_forecast
from app.services.product_import import import_files
from app.services.samples import sample_pdf

router = APIRouter()


@router.get('/api/sample.pdf')
def sample():
    return Response(sample_pdf(),media_type='application/pdf',headers={'Content-Disposition':'attachment; filename="sample_master.pdf"'})


@router.post('/api/import')
async def import_pdf(file: UploadFile = File(...), revision: int = 0):
    return await import_files([file],revision)


@router.post('/api/import-batch')
async def import_batch(files: list[UploadFile] = File(...), revision: int = 0):
    return await import_files(files,revision)


@router.get('/api/sample.xlsx')
def sample_xlsx():
    return Response(excel_import.sample_workbook(), media_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                    headers={'Content-Disposition': 'attachment; filename="sample_products.xlsx"'})


@router.get('/api/sample-products.csv')
def sample_products_csv():
    return Response(excel_import.sample_csv(), media_type='text/csv; charset=utf-8', headers={'Content-Disposition': 'attachment; filename="sample_products.csv"'})


@router.post('/api/import-table')
async def import_table(file: UploadFile = File(...), sheet: str | None = None):
    """Archive the spreadsheet and its analysis before returning the column mapping."""
    name = Path((file.filename or 'products.xlsx').replace('\\', '/')).name
    if not name or len(name) > 255:
        raise HTTPException(400, '파일 이름을 확인하세요.')
    data = await file.read(excel_import.MAX_XLSX + 1)
    try:
        result = await run_in_threadpool(excel_import.read_workbook, data, name, sheet)
    except excel_import.ExcelError as exc:
        raise HTTPException(400, str(exc)) from exc
    await run_in_threadpool(db.sql, history_insert('table_import', result, name=name, data=data) + ';')
    return result


@router.post('/api/order-forecast')
def predict_orders(file: UploadFile = File(...)): # 이 부분은 정해진 바 없음. train data 존재 X, output이 어떻게 나와야 하는 지 상의 필요
    today = datetime.now(ZoneInfo('Asia/Seoul')).date()
    try:
        history, latest = order_forecast.read_history(file.file.read(order_forecast.MAX_UPLOAD + 1), file.filename or '', today)
    except excel_import.ExcelError as exc:
        raise HTTPException(400, str(exc)) from exc
    skus = json.loads(db.sql("""SELECT coalesce(json_agg(DISTINCT p->>'sku'), '[]')
        FROM label_workspace w CROSS JOIN LATERAL jsonb_array_elements(w.products) p
        WHERE w.user_id=nullif(current_setting('label.actor_id',true),'')::bigint
          AND p->>'sku' <> '';"""))
    if not skus:
        raise HTTPException(400, '먼저 상품 마스터를 불러오고 SKU를 확인하세요.')
    return order_forecast.forecast(history, latest, sorted(skus))
