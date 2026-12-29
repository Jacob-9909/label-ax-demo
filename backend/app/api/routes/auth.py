"""Sign in, first-run setup and sign out."""
import json
import os
import secrets
import time
from collections import defaultdict, deque
from threading import Lock

from fastapi import APIRouter, HTTPException, Request, Response

from app.core.security import COOKIE, issue_session, password_hash, session_digest
from app.db import database as db
from app.schemas.accounts import Login, PasswordChange
from app.services.accounts import create_user

router = APIRouter()

attempts = defaultdict(deque)
attempt_lock = Lock()


@router.get('/api/session')
def session(request: Request):
    return {'user': request.state.user, 'setup': not request.state.user and db.sql('SELECT EXISTS(SELECT 1 FROM label_users);')=='f'}


@router.post('/api/setup')
def setup(data: Login, request: Request, response: Response):
    allow_remote = os.getenv('LABEL_ALLOW_REMOTE_SETUP', '').strip().lower() in ('1', 'true', 'yes')
    if not allow_remote and (request.client.host not in ('127.0.0.1','::1') or request.url.hostname not in ('127.0.0.1','localhost','::1')):
        raise HTTPException(403, '첫 관리자 계정은 서버의 로컬 주소에서 등록하세요.')
    return issue_session(request, response, create_user(data, True, first=True))


def limit_attempts(action):
    with attempt_lock:
        recent = attempts[action]
        now = time.monotonic()
        while recent and recent[0] <= now-60:
            recent.popleft()
        if len(recent) >= 30:
            raise HTTPException(429, '요청이 많습니다. 잠시 후 다시 시도하세요.')
        recent.append(now)


@router.post('/api/register', status_code=204)
def register(data: Login):
    limit_attempts('register')
    create_user(data, False, pending=True)


@router.post('/api/login')
def login(data: Login, request: Request, response: Response):
    limit_attempts('login')
    row = db.sql(f"""SELECT json_build_object('id',id,'username',username,'is_admin',is_admin,'hash',password_hash,'pending',pending_approval)
                  FROM label_users WHERE username='{data.username.lower()}' AND (disabled_at IS NULL OR pending_approval);""")
    user = json.loads(row) if row else {}
    stored = user.pop('hash', '0'*32)
    candidate = password_hash(data.password, stored.split('$')[0])
    if not secrets.compare_digest(stored, candidate):
        raise HTTPException(401, '아이디 또는 비밀번호를 확인하세요.')
    if user.pop('pending', False):
        raise HTTPException(403, '관리자 승인 후 로그인할 수 있습니다.')
    return issue_session(request, response, user, expected_hash=candidate)


@router.post('/api/logout', status_code=204)
def logout(request: Request, response: Response):
    db.sql(f"DELETE FROM label_sessions WHERE digest='{session_digest(request)}';")
    response.delete_cookie(COOKIE)

@router.post('/api/account/password', status_code=204)
def change_password(data: PasswordChange, request: Request):
    user_id = request.state.user['id']
    stored = db.sql(f'SELECT password_hash FROM label_users WHERE id={user_id} AND disabled_at IS NULL;') or ''
    candidate = password_hash(data.current_password, stored.split('$')[0])
    if not secrets.compare_digest(stored, candidate):
        raise HTTPException(400, '현재 비밀번호가 일치하지 않습니다.')
    if data.current_password == data.new_password:
        raise HTTPException(400, '현재 비밀번호와 다른 비밀번호를 입력하세요.')
    replacement = password_hash(data.new_password, secrets.token_hex(16))
    changed = db.sql(f"""WITH changed AS (
      UPDATE label_users SET password_hash='{replacement}'
      WHERE id={user_id} AND disabled_at IS NULL AND password_hash='{candidate}' RETURNING id
    ), revoked AS (
      DELETE FROM label_sessions WHERE user_id IN (SELECT id FROM changed)
        AND digest<>'{session_digest(request)}'
    ) SELECT id FROM changed;""")
    if not changed:
        raise HTTPException(409, '계정 정보가 변경되었습니다. 다시 시도하세요.')
