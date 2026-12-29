"""Session cookies, the authentication middleware and admin checks."""
import hashlib
import json
import logging
import secrets
import time
from urllib.parse import quote

from fastapi import Depends, HTTPException, Request
from fastapi.responses import JSONResponse, RedirectResponse
from starlette.concurrency import run_in_threadpool

from app.core.events import (EVENTS, classify_error, error_context_var, get_error_context,
                             request_id_var, safe_record_event, sanitize_error_detail,
                             set_error_context)
from app.db import database as db
from app.db.database import actor_id

logger = logging.getLogger(__name__)
COOKIE = 'label_session'
PUBLIC = {'/', '/login', '/favicon.ico', '/DemoHangul.woff2', '/api/login', '/api/setup',
          '/api/session', '/api/health', '/api/register'}
PAGES = ('/products', '/labels', '/templates', '/archive', '/guide', '/account', '/tickets', '/admin')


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


def _finish(response, request_id):
    response.headers.setdefault('Cache-Control', 'no-store')
    response.headers['X-Frame-Options'] = 'SAMEORIGIN'
    response.headers['X-Request-Id'] = request_id
    return response


def _elapsed_ms(started):
    return min(round((time.monotonic() - started) * 1000), 2147483647)


async def authenticate(request, call_next):
    started = time.monotonic()
    request_id = secrets.token_hex(6)
    req_token = request_id_var.set(request_id)
    err_token = error_context_var.set({})
    request.state.request_id = request_id
    path = request.url.path
    try:
        if request.method not in ('GET', 'HEAD', 'OPTIONS'):
            origin = request.headers.get('origin')
            if (origin and origin != str(request.base_url).rstrip('/')) or request.headers.get('sec-fetch-site') in ('cross-site', 'same-site'):
                detail = '외부 사이트에서 보낸 요청입니다.'
                if path.startswith('/api/'):
                    await safe_record_event(None, 'csrf_blocked', path[:200], 403, _elapsed_ms(started),
                                            method=request.method, error_code='forbidden',
                                            error_detail=detail, request_id=request_id)
                return _finish(JSONResponse({'detail': detail}, status_code=403), request_id)
        user = None
        public = is_public(path)
        if not public or path == '/api/session':
            try:
                user = await run_in_threadpool(find_user, request)
            except HTTPException as exc:
                logger.error('인증 DB 조회 실패 request_id=%s method=%s path=%s detail=%s',
                             request_id, request.method, path, exc.detail)
                return _finish(JSONResponse({'detail': exc.detail, 'request_id': request_id},
                                            status_code=exc.status_code), request_id)
        if not user and not public:
            if path in PAGES:
                target = path + ('?' + request.url.query if request.url.query else '')
                login = '/login?next=' + quote(target, safe='/')
                return _finish(RedirectResponse(login, status_code=303), request_id)
            return _finish(JSONResponse({'detail': '로그인이 필요합니다.'}, status_code=401), request_id)
        expected_user = request.headers.get('x-label-user')
        if expected_user and (not user or expected_user != str(user['id'])):
            detail = '로그인 계정이 변경됐습니다. 새로고침하세요.'
            if path.startswith('/api/'):
                await safe_record_event(user['id'] if user else None, 'account_mismatch', path[:200], 409,
                                        _elapsed_ms(started), method=request.method, error_code='conflict',
                                        error_detail=detail, request_id=request_id)
            return _finish(JSONResponse({'detail': detail}, status_code=409), request_id)
        request.state.user = user
        token = actor_id.set(user['id'] if user else None)
        response = None
        unhandled = None
        try:
            response = await call_next(request)
        except Exception as exc:
            unhandled = exc
            set_error_context(type(exc).__name__, f'{type(exc).__name__}: {exc}')
            logger.exception('요청 처리 실패 request_id=%s method=%s path=%s',
                             request_id, request.method, path)
            response = JSONResponse({'detail': '서버 내부 오류가 발생했습니다.', 'request_id': request_id},
                                    status_code=500)
        finally:
            route = request.scope.get('route')
            target = getattr(route, 'path', '')
            event = EVENTS.get((request.method, target))
            status = response.status_code if response else 500
            if not event and status >= 500 and target.startswith('/api/') and target != '/api/events':
                event = 'api_error'
            if event:
                current = request.state.user
                ctx = get_error_context()
                error_code = None
                error_detail = None
                if status >= 400:
                    raw_detail = ctx.get('detail')
                    error_detail = sanitize_error_detail(raw_detail)
                    error_code = ctx.get('code') or classify_error(status, raw_detail, unhandled)
                if status >= 500 and unhandled is None:
                    logger.error('서버 오류 응답 request_id=%s method=%s target=%s status=%s code=%s detail=%s',
                                 request_id, request.method, target, status, error_code, error_detail)
                await safe_record_event(current['id'] if current else None, event, target, status,
                                        _elapsed_ms(started), method=request.method,
                                        error_code=error_code, error_detail=error_detail,
                                        request_id=request_id)
            actor_id.reset(token)
        return _finish(response, request_id)
    finally:
        error_context_var.reset(err_token)
        request_id_var.reset(req_token)


def require_admin(request: Request):
    if not request.state.user['is_admin']:
        raise HTTPException(403, '관리자만 사용할 수 있습니다.')


admin_only = Depends(require_admin)


def password_hash(password, salt):
    key = hashlib.pbkdf2_hmac('sha256', password.get_secret_value().encode(), bytes.fromhex(salt), 600000)
    return salt + '$' + key.hex()


def issue_session(request, response, user, *, expected_hash=None):
    token = secrets.token_urlsafe(32)
    digest = hashlib.sha256(token.encode()).hexdigest()
    password_filter = f" AND password_hash='{expected_hash}'" if expected_hash else ''
    created = db.sql(f"""BEGIN;
        DELETE FROM label_sessions WHERE expires_at<=now() OR digest='{session_digest(request)}';
        INSERT INTO label_sessions(digest,user_id,expires_at)
          SELECT '{digest}',id,now()+interval '12 hours' FROM label_users
          WHERE id={user['id']} AND disabled_at IS NULL{password_filter} FOR SHARE RETURNING user_id;
        COMMIT;""")
    if not created:
        raise HTTPException(401, '로그인할 수 없는 계정입니다.')
    response.set_cookie(COOKIE, token, httponly=True, secure=request.url.scheme=='https',
                        samesite='strict', max_age=43200)
    request.state.user = user
    return user
