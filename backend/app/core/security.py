"""Session cookies, the authentication middleware and admin checks."""
import hashlib
import json
import secrets
import time
from urllib.parse import quote

from fastapi import Depends, HTTPException, Request
from fastapi.responses import JSONResponse, RedirectResponse
from starlette.concurrency import run_in_threadpool

from app.core.events import EVENTS, safe_record_event
from app.db import database as db
from app.db.database import actor_id

COOKIE = 'label_session'
PUBLIC = {'/login', '/favicon.ico', '/DemoHangul.woff2', '/api/login', '/api/setup', '/api/session'}
PAGES = ('/', '/labels', '/templates', '/guide', '/account', '/tickets', '/admin')


def is_public(path):
    return path in PUBLIC or path.startswith('/assets/')


def session_digest(request):
    return hashlib.sha256(request.cookies.get(COOKIE, '').encode()).hexdigest()


def find_user(request):
    if not request.cookies.get(COOKIE):
        return None
    row = db.sql(f"""SELECT json_build_object('id',u.id,'username',u.username,'is_admin',u.is_admin)
        FROM label_sessions s JOIN label_users u ON u.id=s.user_id
        WHERE s.digest='{session_digest(request)}' AND s.expires_at>now() AND u.disabled_at IS NULL;""")
    return json.loads(row) if row else None


async def authenticate(request, call_next):
    started = time.monotonic()
    path = request.url.path
    if request.method not in ('GET', 'HEAD', 'OPTIONS'):
        origin = request.headers.get('origin')
        if (origin and origin != str(request.base_url).rstrip('/')) or request.headers.get('sec-fetch-site') in ('cross-site','same-site'):
            return JSONResponse({'detail':'외부 사이트에서 보낸 요청입니다.'}, status_code=403)
    user = None
    public = is_public(path)
    if not public or path == '/api/session':
        try:
            user = await run_in_threadpool(find_user, request)
        except HTTPException as exc:
            return JSONResponse({'detail':exc.detail}, status_code=exc.status_code)
    if not user and not public:
        if path in PAGES:
            target = path + ('?' + request.url.query if request.url.query else '')
            login = '/login' if target == '/' else '/login?next=' + quote(target, safe='/')
            return RedirectResponse(login, status_code=303, headers={'Cache-Control': 'no-store'})
        return JSONResponse({'detail':'로그인이 필요합니다.'}, status_code=401)
    expected_user = request.headers.get('x-label-user')
    if expected_user and (not user or expected_user != str(user['id'])):
        return JSONResponse({'detail':'로그인 계정이 변경됐습니다. 새로고침하세요.'}, status_code=409)
    request.state.user = user
    token = actor_id.set(user['id'] if user else None)
    response = None
    try:
        response = await call_next(request)
    finally:
        route = request.scope.get('route')
        target = getattr(route, 'path', '')
        event = EVENTS.get((request.method, target))
        status = response.status_code if response else 500
        if not event and status >= 500 and target.startswith('/api/') and target != '/api/events':
            event = 'api_error'
        if event:
            current = request.state.user
            await safe_record_event(current['id'] if current else None, event, target, status,
                                    min(round((time.monotonic() - started) * 1000), 2147483647))
        actor_id.reset(token)
    response.headers.setdefault('Cache-Control', 'no-store')
    response.headers['X-Frame-Options'] = 'SAMEORIGIN'
    return response


def require_admin(request: Request):
    if not request.state.user['is_admin']:
        raise HTTPException(403, '관리자만 사용할 수 있습니다.')


admin_only = Depends(require_admin)


def password_hash(password, salt):
    key = hashlib.pbkdf2_hmac('sha256', password.get_secret_value().encode(), bytes.fromhex(salt), 600000)
    return salt + '$' + key.hex()


def issue_session(request, response, user):
    token = secrets.token_urlsafe(32)
    digest = hashlib.sha256(token.encode()).hexdigest()
    created = db.sql(f"""BEGIN;
        DELETE FROM label_sessions WHERE expires_at<=now() OR digest='{session_digest(request)}';
        INSERT INTO label_sessions(digest,user_id,expires_at)
          SELECT '{digest}',id,now()+interval '12 hours' FROM label_users
          WHERE id={user['id']} AND disabled_at IS NULL FOR SHARE RETURNING user_id;
        COMMIT;""")
    if not created:
        raise HTTPException(401, '로그인할 수 없는 계정입니다.')
    response.set_cookie(COOKIE, token, httponly=True, secure=request.url.scheme=='https',
                        samesite='strict', max_age=43200)
    request.state.user = user
    return user
