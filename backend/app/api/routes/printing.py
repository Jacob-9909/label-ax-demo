"""Preflight checks, print PDFs and single-label previews."""
from fastapi import APIRouter, HTTPException
from fastapi.responses import Response

from app.db import database as db
from app.db.history import history_insert
from app.schemas.workspace import PreflightJob, PreviewJob, PrintJob, RenderJob
from app.services.label_render import output_pdf, validate_print
from app.services.workspace import saved_print

router = APIRouter()


@router.post('/api/preflight')
def preflight(job: PreflightJob):
    saved = saved_print(job)
    if len(set(job.indices)) != len(job.indices) or any(i < 0 or i >= len(saved.rows) for i in job.indices):
        raise HTTPException(400, '선택한 상품을 확인하세요.')
    selected = [saved.rows[i] for i in job.indices]
    counts = validate_print(PrintJob(revision=job.revision, rows=selected, settings=saved.settings))
    errors = []
    for row in selected:
        try:
            sample = {**row, 'invoice_qty': '1', 'label_qty': '1'}
            output_pdf(PrintJob(revision=job.revision, rows=[sample], settings=saved.settings))
        except HTTPException as exc:
            if exc.status_code != 400:
                raise
            errors.append(exc.detail)
    return {'errors': errors, 'count': sum(counts)}


@router.post('/api/render')
def render_pdf(job: RenderJob):
    filename = job.filename
    job = saved_print(job, job.index)
    pdf = output_pdf(job)
    quantities = {}
    for row in job.rows:
        key = str(row.get('template_id') or ('custom' if row.get('layout') else 'default'))
        quantities[key] = quantities.get(key, 0) + int(row['label_qty'])
    representative = next((row for row in job.rows if row.get('image')), job.rows[0])
    db.sql(history_insert('print', {'row_count':len(job.rows), 'template_labels':quantities,
        'labels':sum(quantities.values()), 'skus':[row['sku'] for row in job.rows],
        'product_name':representative.get('name'), 'product_image':representative.get('image')},
        name=filename, data=pdf, revision=job.revision) + ';')
    return Response(pdf,media_type='application/pdf',headers={'Content-Disposition':'attachment; filename="labels.pdf"'})


@router.post('/api/preview')
def preview_pdf(job: PreviewJob):
    saved = saved_print(job, job.index)
    row = {**saved.rows[0], 'invoice_qty': '1', 'label_qty': '1'}
    pdf = output_pdf(PrintJob(revision=job.revision, rows=[row], settings=saved.settings))
    return Response(pdf, media_type='application/pdf', headers={'Content-Disposition': 'inline; filename="label-preview.pdf"'})
