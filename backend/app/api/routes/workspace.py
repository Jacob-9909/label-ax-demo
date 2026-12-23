"""The signed-in user's product workspace."""
import base64
import json

from fastapi import APIRouter, HTTPException, Response

from app.core.encoding import encoded
from app.db import database as db
from app.schemas.workspace import Workspace
from app.services.products import check_rows
from app.services.workspace import current_workspace

router = APIRouter()


@router.get('/api/workspace')
def workspace():
    return current_workspace()


@router.get('/api/database')
def database_info():
    result = db.sql("""SELECT json_build_object(
      'columns', (SELECT json_agg(json_build_object('name',column_name,'type',data_type,'nullable',is_nullable) ORDER BY ordinal_position)
                  FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='label_workspace'),
      'template_columns', (SELECT json_agg(json_build_object('name',column_name,'type',data_type,'nullable',is_nullable) ORDER BY ordinal_position)
                  FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='label_templates'),
      'template_count', (SELECT count(*) FROM label_templates WHERE user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND deleted_at IS NULL),
      'source_columns', (SELECT json_agg(json_build_object('name',column_name,'type',data_type,'nullable',is_nullable) ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='label_source_files'),
      'source_count', (SELECT count(*) FROM label_source_files WHERE user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND deleted_at IS NULL),
      'history_counts', (SELECT coalesce(json_object_agg(kind,total),'{}'::json) FROM (SELECT kind,count(*) AS total FROM label_history WHERE actor_id=nullif(current_setting('label.actor_id',true),'')::bigint GROUP BY kind) h),
      'archived_source_count', (SELECT count(*) FROM label_source_files WHERE user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND deleted_at IS NOT NULL),
      'deleted_template_count', (SELECT count(*) FROM label_templates WHERE user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND deleted_at IS NOT NULL),
      'revision', revision, 'product_count', jsonb_array_length(products), 'source_name', source_name,
      'source_bytes', (SELECT sum(octet_length(data)) FROM label_source_files WHERE user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND deleted_at IS NULL), 'updated_at', updated_at)
      FROM label_workspace WHERE user_id=nullif(current_setting('label.actor_id',true),'')::bigint;""")
    return json.loads(result)


@router.get('/api/source.pdf')
def source_pdf(index: int = 0):
    if index < 0 or index >= 10:
        raise HTTPException(404, '저장된 원본 PDF가 없습니다.')
    data = db.sql(f"SELECT coalesce(encode(data,'base64'),'') FROM label_source_files WHERE position={index} AND user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND deleted_at IS NULL;")
    if not data:
        raise HTTPException(404, '저장된 원본 PDF가 없습니다.')
    return Response(base64.b64decode(data), media_type='application/pdf', headers={'Content-Disposition':'inline; filename="source.pdf"'})


@router.put('/api/workspace')
def save_workspace(data: Workspace):
    check_rows(data.rows)
    payload = encoded(json.dumps(data.rows, ensure_ascii=False).encode())
    layout = encoded(data.settings.model_dump_json(exclude_none=True).encode())
    clear = ", source_pdf=NULL, source_name=NULL" if data.clear_source else ""
    replaced = 'now()' if data.clear_source else 'NULL'
    update = f"UPDATE label_workspace SET layout=convert_from(decode('{layout}','base64'),'UTF8')::jsonb, products=convert_from(decode('{payload}','base64'),'UTF8')::jsonb, revision=revision+1, updated_at=now(), replaced_at={replaced}{clear} WHERE user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND revision={data.revision} RETURNING revision"
    out = db.sql(f"WITH changed AS ({update}), removed AS (UPDATE label_source_files SET deleted_at=now() WHERE user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND deleted_at IS NULL AND EXISTS (SELECT 1 FROM changed)) SELECT revision FROM changed;" if data.clear_source else update + ';')
    if not out:
        raise HTTPException(409, '다른 화면에서 작업이 변경되었습니다. 새로고침 후 다시 확인하세요.')
    return {'revision': int(out)}
