"""Label templates, the 24-hour share box, the trash, previews and design imports."""
import json
import logging
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import ValidationError
from starlette.concurrency import run_in_threadpool

from app.core.encoding import encoded
from app.core.events import get_request_id, set_error_context
from app.db import database as db
from app.db.database import actor_id
from app.db.history import history_insert
from app.schemas.layout import Layout, Template, TemplatePreview, TemplateUpdate
from app.services import label_render, template_import
from app.services.ocr import recognize_image
from app.services.product_import import MAX_PDF

logger = logging.getLogger(__name__)
router = APIRouter()


@router.get('/api/templates')
def templates():
    return json.loads(db.sql("SELECT coalesce(json_agg(t ORDER BY t.vendor, t.name, t.id),'[]'::json) FROM label_templates t WHERE user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND deleted_at IS NULL;"))


@router.delete('/api/templates/{template_id}')
def delete_template(template_id: int, revision: int):
    result = db.sql(f"UPDATE label_templates SET deleted_at=now(), revision=revision+1, updated_at=now() "
                 f"WHERE id={template_id} AND user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND revision={revision} AND deleted_at IS NULL RETURNING id;")
    if not result:
        raise HTTPException(409, '템플릿이 변경됐거나 존재하지 않습니다. 다시 불러와 확인하세요.')
    return {'id': int(result)}


@router.post('/api/templates')
def create_template(data: Template):
    vendor, name, layout = template_values(data)
    result = db.sql(f"INSERT INTO label_templates(vendor,name,layout,user_id) VALUES ({vendor},{name},{layout},nullif(current_setting('label.actor_id',true),'')::bigint) RETURNING row_to_json(label_templates);")
    return json.loads(result)


@router.put('/api/templates/{template_id}')
def update_template(template_id: int, data: TemplateUpdate):
    vendor, name, layout = template_values(data)
    result = db.sql(f"UPDATE label_templates SET vendor={vendor}, name={name}, layout={layout}, revision=revision+1, updated_at=now() WHERE id={template_id} AND user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND revision={data.revision} AND deleted_at IS NULL RETURNING row_to_json(label_templates);")
    if not result:
        raise HTTPException(409, '템플릿이 변경됐거나 존재하지 않습니다. 다시 불러와 확인하세요.')
    return json.loads(result)


def template_values(data):
    vendor, name = data.vendor.strip(), data.name.strip()
    if not vendor or not name:
        raise HTTPException(400, '업체명과 템플릿 이름을 입력하세요.')
    def value(text):
        return "convert_from(decode('" + encoded(text.encode()) + "','base64'),'UTF8')"
    return value(vendor), value(name), value(data.layout.model_dump_json(exclude_none=True)) + '::jsonb'


@router.get('/api/shares')
def shares():
    return json.loads(db.sql("""SELECT coalesce(json_agg(s ORDER BY created_at DESC),'[]'::json) FROM
      (SELECT s.id,s.user_id,u.username,s.vendor,s.name,s.created_at,s.expires_at
       FROM label_template_shares s JOIN label_users u ON u.id=s.user_id
       WHERE s.expires_at>now() AND u.disabled_at IS NULL) s;"""))


@router.post('/api/templates/{template_id}/share')
def share_template(template_id: int):
    owned_template = f"id={template_id} AND user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND deleted_at IS NULL"
    # Read active shares in a new statement after taking the template lock.
    result = db.sql(f"""BEGIN ISOLATION LEVEL READ COMMITTED;
       DO $$ BEGIN PERFORM 1 FROM label_templates WHERE {owned_template} FOR UPDATE; END $$;
       WITH source AS (SELECT id,user_id,vendor,name,layout FROM label_templates WHERE {owned_template}),
       active AS (
         SELECT to_jsonb(s)-'template_id' AS share FROM label_template_shares s JOIN source t ON t.id=s.template_id
         WHERE s.expires_at>statement_timestamp()
       ), created AS (
         INSERT INTO label_template_shares(template_id,user_id,vendor,name,layout,created_at,expires_at)
         SELECT id,user_id,vendor,name,layout,statement_timestamp(),statement_timestamp()+interval '24 hours'
         FROM source WHERE NOT EXISTS (SELECT 1 FROM active)
         RETURNING to_jsonb(label_template_shares)-'template_id' AS share
       )
       SELECT share FROM active UNION ALL SELECT share FROM created;
       COMMIT;""")
    if not result:
        raise HTTPException(404, '템플릿을 찾을 수 없습니다.')
    return json.loads(result)


@router.post('/api/shares/{share_id}/import')
def import_share(share_id: int):
    result = db.sql(f"""INSERT INTO label_templates(user_id,vendor,name,layout)
       SELECT nullif(current_setting('label.actor_id',true),'')::bigint,vendor,name,layout
       FROM label_template_shares s JOIN label_users u ON u.id=s.user_id
       WHERE s.id={share_id} AND s.expires_at>now() AND u.disabled_at IS NULL
       RETURNING row_to_json(label_templates);""")
    if not result:
        raise HTTPException(404, '공유 기간이 끝났거나 템플릿이 없습니다.')
    return json.loads(result)


@router.delete('/api/shares/{share_id}')
def close_share(share_id: int):
    result = db.sql(f"""UPDATE label_template_shares SET expires_at=now() WHERE id={share_id}
       AND user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND expires_at>now()
       RETURNING id;""")
    if not result:
        raise HTTPException(404, '공유 중인 템플릿을 찾을 수 없습니다.')
    return {'id':int(result)}


@router.get('/api/trash')
def trash():
    return json.loads(db.sql("""SELECT coalesce(json_agg(t ORDER BY deleted_at DESC),'[]') FROM
        (SELECT id,revision,vendor,name,deleted_at FROM label_templates WHERE user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND deleted_at IS NOT NULL) t;"""))


@router.post('/api/templates/{template_id}/restore')
def restore(template_id: int, revision: int):
    result = db.sql(f"""UPDATE label_templates SET deleted_at=NULL,revision=revision+1,updated_at=now()
         WHERE id={template_id} AND user_id={actor_id.get()} AND revision={revision} AND deleted_at IS NOT NULL RETURNING id;""")
    if not result:
        raise HTTPException(409, '템플릿 상태가 변경되었습니다. 새로고침하세요.')
    return {'id':template_id}


@router.post('/api/template-preview')
def template_preview(job: TemplatePreview):
    """Render a template draft with one product without saving it. Overflows are marked, not rejected."""
    return label_render.template_preview(job)


@router.get('/api/sample-design.pdf')
def sample_design(kind: Literal['grid', 'free', 'scan'] = 'grid'):
    names = {'grid': 'label-design-grid.pdf', 'free': 'label-design-free.pdf', 'scan': 'label-design-scan.pdf'}
    return Response(template_import.sample_design(kind), media_type='application/pdf', headers={'Content-Disposition': f'attachment; filename="{names[kind]}"'})


@router.post('/api/template-import')
async def template_import_file(file: UploadFile = File(...), page: int = 1):
    """Archive the design source and analysis, then return the template draft."""
    name = Path((file.filename or 'design.pdf').replace('\\', '/')).name
    if not name or len(name) > 255:
        raise HTTPException(400, '파일 이름을 확인하세요.')
    data = await file.read(MAX_PDF + 1)
    if len(data) > MAX_PDF:
        raise HTTPException(400, '디자인 파일은 20MB 이하여야 합니다.')
    try:
        result = await run_in_threadpool(template_import.analyze, data, name, recognize_image, page)
    except template_import.DesignError as exc:
        set_error_context('design_parse_error', str(exc))
        raise HTTPException(400, str(exc)) from exc
    except Exception as exc:
        logger.exception('디자인 파일 분석 실패 request_id=%s', get_request_id())
        set_error_context(type(exc).__name__, f'디자인 파일 분석 실패: {exc}')
        raise HTTPException(500, f'디자인 파일을 분석하지 못했습니다: {exc}') from exc
    try:
        layout = Layout.model_validate(result['template']['layout'])
    except ValidationError as exc:
        raise HTTPException(422, '템플릿 초안을 만들지 못했습니다: ' + exc.errors()[0]['msg'].replace('Value error, ', '')) from exc
    check = template_preview(TemplatePreview(layout=layout))
    result['steps'].append({'title': '인쇄 검사', 'status': 'warn' if check['warnings'] else 'ok',
                            'detail': ('예시 상품으로 그렸을 때 ' + ', '.join(w['message'] for w in check['warnings'])) if check['warnings'] else '예시 상품으로 실제 PDF를 그려 글자 넘침이 없는지 확인했습니다.'})
    result['source_image'] = 'data:image/png;base64,' + encoded(result['source_image'])
    result['preview'] = check['image']
    await run_in_threadpool(db.sql, history_insert('design_import', result, name=name, data=data) + ';')
    return result
