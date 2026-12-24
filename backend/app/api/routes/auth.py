"""Sign in, first-run setup and sign out."""
import json
import os
import secrets
import time
from collections import deque
from threading import Lock

from fastapi import APIRouter, HTTPException, Request, Response

from app.core.security import COOKIE, issue_session, password_hash, session_digest
from app.db import database as db
from app.schemas.accounts import Login
from app.services.accounts import create_user

router = APIRouter()

attempts = deque()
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


@router.post('/api/login')
def login(data: Login, request: Request, response: Response):
    with attempt_lock:
        now = time.monotonic()
        while attempts and attempts[0] <= now-60:
            attempts.popleft()
        if len(attempts) >= 30:
            raise HTTPException(429, '로그인 요청이 많습니다. 잠시 후 다시 시도하세요.')
        attempts.append(now)
    row = db.sql(f"""SELECT json_build_object('id',id,'username',username,'is_admin',is_admin,'hash',password_hash)
                  FROM label_users WHERE username='{data.username.lower()}' AND disabled_at IS NULL;""")
    user = json.loads(row) if row else {}
    stored = user.pop('hash', '0'*32)
    candidate = password_hash(data.password, stored.split('$')[0])
    if not secrets.compare_digest(stored, candidate):
        raise HTTPException(401, '아이디 또는 비밀번호를 확인하세요.')
    return issue_session(request, response, user)


@router.post('/api/logout', status_code=204)
def logout(request: Request, response: Response):
    db.sql(f"DELETE FROM label_sessions WHERE digest='{session_digest(request)}';")
    response.delete_cookie(COOKIE)
