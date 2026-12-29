"""Draft archive and recent activity."""
import base64
import json
from urllib.parse import quote

from fastapi import APIRouter, HTTPException, Query, Request, Response
from starlette.concurrency import run_in_threadpool

from app.db import database as db
from app.db.history import history_insert

router = APIRouter()


@router.post('/api/draft-history', status_code=204) # 해석 필요, draft history
async def save_draft_history(request: Request):
    body = bytearray()
    async for chunk in request.stream():
        body.extend(chunk)
        if len(body) > 8 * 1024 * 1024:
            raise HTTPException(413, '작업 초안이 너무 큽니다.')
    try:
        draft = json.loads(body)
        if not isinstance(draft, dict) or type(draft.get('revision')) is not int or draft['revision'] < 0:
            raise ValueError
        query = history_insert('draft', draft, revision=draft['revision'])
    except (ValueError, OverflowError, RecursionError) as exc:
        raise HTTPException(400, '작업 초안 형식이 올바르지 않습니다.') from exc
    await run_in_threadpool(db.sql, query + ';')


@router.get('/api/activity')
def activity(request: Request, user_id: int | None = None):
    if not request.state.user['is_admin']:
        user_id = request.state.user['id']
    condition = '' if user_id is None else f'WHERE h.actor_id={user_id}'
    return json.loads(db.sql(f"""SELECT coalesce(json_agg(a ORDER BY id DESC),'[]') FROM
        (SELECT h.id,h.kind,h.recorded_at,u.username,
          coalesce(h.name,h.details->>'name',h.details->>'username') AS target
         FROM label_history h LEFT JOIN label_users u ON u.id=h.actor_id
         {condition} ORDER BY h.id DESC LIMIT 100) a;"""))

@router.get('/api/print-archive')
def print_archive(request: Request, before: int | None = Query(default=None, gt=0)):
    owner = request.state.user['id']
    cursor = f'AND id<{before}' if before else ''
    return json.loads(db.sql(f"""SELECT coalesce(json_agg(item ORDER BY id DESC),'[]') FROM
      (SELECT id,name,recorded_at,details->>'row_count' AS products,details->>'labels' AS labels,
        coalesce(nullif(details->>'product_name',''),details->'skus'->>0) AS product_name,
        coalesce(details->>'product_image' LIKE 'data:image/png;base64,%',false) AS has_image
       FROM label_history WHERE actor_id={owner} AND kind='print' AND data IS NOT NULL
         AND deleted_at IS NULL {cursor} ORDER BY id DESC LIMIT 24) item;"""))


@router.get('/api/print-archive/{item_id}/image')
def print_image(item_id: int, request: Request):
    owner = request.state.user['id']
    image = db.sql(f"""SELECT split_part(details->>'product_image',',',2) FROM label_history
      WHERE id={item_id} AND actor_id={owner} AND kind='print' AND deleted_at IS NULL
        AND details->>'product_image' LIKE 'data:image/png;base64,%';""")
    if not image:
        raise HTTPException(404, '상품 이미지가 없습니다.')
    try:
        content = base64.b64decode(image, validate=True)
    except ValueError as exc:
        raise HTTPException(404, '상품 이미지가 없습니다.') from exc
    return Response(content, media_type='image/png', headers={'Cache-Control': 'private, no-store'})


@router.get('/api/print-archive/{item_id}/pdf')
def archived_pdf(item_id: int, request: Request):
    owner = request.state.user['id']
    row = db.sql(f"""SELECT json_build_object('name',name,'pdf',encode(data,'base64')) FROM label_history
      WHERE id={item_id} AND actor_id={owner} AND kind='print' AND data IS NOT NULL AND deleted_at IS NULL;""")
    if not row:
        raise HTTPException(404, '저장된 PDF를 찾을 수 없습니다.')
    item = json.loads(row)
    filename = quote(item['name'] or 'labels.pdf', safe='')
    return Response(base64.b64decode(item['pdf']), media_type='application/pdf', headers={
        'Content-Disposition': f"attachment; filename*=UTF-8''{filename}", 'Cache-Control': 'private, no-store',
    })
