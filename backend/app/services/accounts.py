"""Create local accounts."""
import json
import secrets

from fastapi import HTTPException

from app.core.security import password_hash
from app.db import database as db
from app.db.database import actor_id


def create_user(data, admin, first=False, *, pending=False):
    username = data.username.lower()
    hashed = password_hash(data.password, secrets.token_hex(16))
    condition = 'WHERE NOT EXISTS (SELECT 1 FROM label_users)' if first else ''
    if pending:
        condition = 'WHERE EXISTS (SELECT 1 FROM label_users WHERE is_admin AND disabled_at IS NULL)'
    disabled_at = 'now()' if pending else 'NULL'
    event = 'user_register' if pending else 'user_create'
    row = db.sql(f"""BEGIN;
        LOCK TABLE label_users IN SHARE ROW EXCLUSIVE MODE;
        WITH added AS (
          INSERT INTO label_users(username,password_hash,is_admin,disabled_at,pending_approval)
          SELECT '{username}','{hashed}',{admin},{disabled_at},{pending} {condition}
          ON CONFLICT DO NOTHING RETURNING id,username,is_admin
        ), logged AS (
          INSERT INTO label_history(kind,details,actor_id)
          SELECT '{event}',to_jsonb(added),coalesce({actor_id.get() or 'NULL'},id) FROM added
        ) SELECT row_to_json(added) FROM added;
        COMMIT;""")
    if not row:
        raise HTTPException(409, '이미 관리자가 등록되어 있습니다.' if first else '이미 사용 중인 아이디입니다.')
    user = json.loads(row)
    if first:
        db.sql(f"UPDATE label_workspace SET user_id={user['id']} WHERE user_id IS NULL;"
            f"UPDATE label_templates SET user_id={user['id']} WHERE user_id IS NULL;"
            f"UPDATE label_source_files SET user_id={user['id']} WHERE user_id IS NULL;")
    db.sql(f"INSERT INTO label_workspace(id,user_id) VALUES ({user['id']},{user['id']}) ON CONFLICT DO NOTHING;")
    return user
