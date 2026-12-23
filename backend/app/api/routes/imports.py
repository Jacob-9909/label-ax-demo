"""Product imports (PDF, Excel, CSV), sample files and the order forecast."""
import json
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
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


@router.post('/api/order-forecast/template')
def order_template(sku: str = Form(..., min_length=1, max_length=500)):
    sku = excel_import.cell_text(sku)
    if not sku or not sku.isprintable():
        raise HTTPException(400, '상품의 SKU를 확인하세요.')
    today = datetime.now(ZoneInfo('Asia/Seoul')).date()
    return Response(order_forecast.order_workbook(sku, today),
                    media_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                    headers={'Content-Disposition': 'attachment; filename="order-template.xlsx"'})


@router.post('/api/order-forecast')
def predict_orders(file: UploadFile | None = File(None), sample_sku: str | None = Form(None, max_length=500)):
    if (file is None) == (sample_sku is None):
        raise HTTPException(400, '발주 실적 파일을 올리거나 샘플 데이터를 선택하세요.')
    stored_skus = json.loads(db.sql("""SELECT coalesce(json_agg(DISTINCT p->>'sku'), '[]')
        FROM label_workspace w CROSS JOIN LATERAL jsonb_array_elements(w.products) p
        WHERE w.user_id=nullif(current_setting('label.actor_id',true),'')::bigint
          AND p->>'sku' <> '';"""))
    skus = sorted({excel_import.cell_text(sku) for sku in stored_skus if sku.strip()})
    if not skus:
        raise HTTPException(400, '먼저 상품 마스터를 불러오고 SKU를 확인하세요.')
    today = datetime.now(ZoneInfo('Asia/Seoul')).date()
    if file is None:
        if sample_sku not in skus:
            raise HTTPException(400, '현재 작업 목록에서 샘플을 실행할 상품을 선택하세요.')
        data, name = order_forecast.sample_csv(sample_sku, today), 'sample-orders.csv'
        skus = [sample_sku]
    else:
        data, name = file.file.read(order_forecast.MAX_UPLOAD + 1), file.filename or ''
    try:
        history, latest = order_forecast.read_history(data, name, today)
    except excel_import.ExcelError as exc:
        raise HTTPException(400, str(exc)) from exc
    return order_forecast.forecast(history, latest, skus)
