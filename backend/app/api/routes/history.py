"""Draft archive and recent activity."""
import json

from fastapi import APIRouter, HTTPException, Request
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
