"""Account administration."""
import json

from fastapi import APIRouter, HTTPException, Request

from app.core.security import admin_only
from app.db import database as db
from app.db.database import actor_id
from app.schemas.accounts import NewUser, Status
from app.services.accounts import create_user

router = APIRouter()


@router.get('/api/users', dependencies=[admin_only])
def users():
    return json.loads(db.sql("""SELECT coalesce(json_agg(u ORDER BY pending_approval DESC,id),'[]') FROM
      (SELECT id,username,is_admin,pending_approval,disabled_at IS NULL AS active FROM label_users) u;"""))


@router.post('/api/users', dependencies=[admin_only])
def add_user(data: NewUser):
    return create_user(data, data.is_admin)


@router.patch('/api/users/{user_id}', dependencies=[admin_only])
def change_status(user_id: int, data: Status, request: Request):
    if request.state.user['id']==user_id:
        raise HTTPException(409, '본인 계정은 비활성화할 수 없습니다.')
    change = 'NULL' if data.active else 'now()'
    action = 'user_enable' if data.active else 'user_disable'
    result = db.sql(f"""BEGIN;
        LOCK TABLE label_users IN SHARE ROW EXCLUSIVE MODE;
        WITH changed AS (
          UPDATE label_users SET disabled_at={change}, pending_approval=false WHERE id={user_id}
            AND (disabled_at IS NOT NULL)={data.active}
            AND EXISTS(SELECT 1 FROM label_users WHERE id={actor_id.get()} AND disabled_at IS NULL AND is_admin)
          RETURNING id,username
        ), revoked AS (
          DELETE FROM label_sessions WHERE user_id IN (SELECT id FROM changed)
        ) INSERT INTO label_history(kind,details) SELECT '{action}',to_jsonb(changed) FROM changed RETURNING id;
        COMMIT;""")
    if not result:
        raise HTTPException(409, '계정 상태가 변경되었습니다. 새로고침하세요.')
    return {'active':data.active}
