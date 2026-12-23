"""Read the signed-in user's saved workspace."""
import json

from fastapi import HTTPException

from app.db import database as db
from app.schemas.workspace import PrintJob


def current_workspace():
    result = db.sql("SELECT json_build_object('revision',revision,'rows',products,'settings',layout,'source_name',source_name,'sources',(SELECT coalesce(json_agg(json_build_object('index',position,'name',name) ORDER BY position),'[]'::json) FROM label_source_files WHERE user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND deleted_at IS NULL),'updated_at',updated_at) FROM label_workspace WHERE user_id=nullif(current_setting('label.actor_id',true),'')::bigint;")
    return json.loads(result)


def saved_print(job, index=None):
    if job.rows is not None or job.settings is not None or index is None:
        current = current_workspace()
        rows = current['rows']
    else:
        # Fetch just one row for a per-product PDF, keeping revision and data in the same read.
        position = min(index, 200)
        result = db.sql(f"""SELECT json_build_object('revision',revision,'settings',layout,'row',products->{position})
            FROM label_workspace WHERE user_id=nullif(current_setting('label.actor_id',true),'')::bigint;""")
        current = json.loads(result)
        rows = [current['row']] if current['row'] is not None else []
    if (current['revision'] != job.revision
            or job.rows is not None and current['rows'] != job.rows
            or job.settings is not None and current['settings'] != job.settings.model_dump(exclude_none=True)):
        raise HTTPException(409, '저장된 데이터와 화면이 다릅니다. 저장 후 다시 시도하세요.')
    if index is not None:
        if 'rows' in current:
            rows = rows[index:index+1]
        if not rows:
            raise HTTPException(404, '상품을 찾을 수 없습니다.')
    return PrintJob(revision=job.revision, rows=rows, settings=current['settings'])
