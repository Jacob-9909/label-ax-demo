"""Local accounts for the shared label workspace."""
import hashlib
import logging
import json
import secrets
import time
from collections import deque
from threading import Lock
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse, RedirectResponse
from pydantic import BaseModel, Field, SecretStr
from starlette.concurrency import run_in_threadpool

from .database import actor_id, sql
from .paths import WEB_PAGES, WEB_STATIC

router = APIRouter()
COOKIE = 'label_session'
PUBLIC = {'/login', '/accounts.js', '/accounts.css', '/style.css', '/favicon.ico',
          '/DemoHangul.woff2', '/api/login', '/api/setup', '/api/session'}
attempts = deque()
attempt_lock = Lock()
logger = logging.getLogger(__name__)

EVENTS = {
    ('POST', '/api/setup'): 'setup', ('POST', '/api/login'): 'login',
    ('POST', '/api/logout'): 'logout', ('PUT', '/api/workspace'): 'workspace_save',
    ('POST', '/api/import'): 'product_import', ('POST', '/api/import-batch'): 'product_import',
    ('POST', '/api/import-table'): 'table_import', ('POST', '/api/template-import'): 'design_import',
    ('POST', '/api/templates'): 'template_create', ('PUT', '/api/templates/{template_id}'): 'template_save',
    ('DELETE', '/api/templates/{template_id}'): 'template_delete',
    ('POST', '/api/templates/{template_id}/restore'): 'template_restore',
    ('POST', '/api/render'): 'pdf_create',
    ('POST', '/api/preflight'): 'pdf_preflight',
    ('POST', '/api/templates/{template_id}/share'): 'template_share',
    ('POST', '/api/shares/{share_id}/import'): 'template_share_import',
    ('POST', '/api/order-forecast'): 'order_forecast',
    ('POST', '/api/tickets'): 'ticket_create',
    ('PATCH', '/api/tickets/{ticket_id}'): 'ticket_status_update',
    ('DELETE', '/api/tickets/{ticket_id}'): 'ticket_delete',
}


def record_event(user_id, event, target, status=None, duration_ms=None):
    # Values come from fixed route and screen names, never request bodies or URLs.
    sql(f"""BEGIN;
        DELETE FROM label_events WHERE recorded_at < now() - interval '90 days';
        INSERT INTO label_events(user_id,event,target,status,duration_ms)
        VALUES ({user_id or 'NULL'},'{event}','{target}',{status if status is not None else 'NULL'},
                {duration_ms if duration_ms is not None else 'NULL'});
        COMMIT;""")


async def safe_record_event(*args):
    try:
        await run_in_threadpool(record_event, *args)
    except Exception:
        logger.exception('분석 이벤트 저장 실패')


def session_digest(request):
    return hashlib.sha256(request.cookies.get(COOKIE, '').encode()).hexdigest()


def find_user(request):
    if not request.cookies.get(COOKIE):
        return None
    row = sql(f"""SELECT json_build_object('id',u.id,'username',u.username,'is_admin',u.is_admin)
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
    if path not in PUBLIC or path == '/api/session':
        try:
            user = await run_in_threadpool(find_user, request)
        except HTTPException as exc:
            return JSONResponse({'detail':exc.detail}, status_code=exc.status_code)
    if not user and path not in PUBLIC:
        if path in ('/', '/guide', '/account', '/tickets', '/admin'):
            return RedirectResponse('/login', status_code=303)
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
    response.headers['Cache-Control'] = 'no-store'
    response.headers['X-Frame-Options'] = 'SAMEORIGIN'
    return response


def require_admin(request: Request):
    if not request.state.user['is_admin']:
        raise HTTPException(403, '관리자만 사용할 수 있습니다.')


admin_only = Depends(require_admin)


class Login(BaseModel):
    username: str = Field(pattern=r'^[a-zA-Z0-9_.-]{3,32}$')
    password: SecretStr = Field(min_length=10, max_length=128)


class NewUser(Login):
    is_admin: bool = False


class Status(BaseModel):
    active: bool


def password_hash(password, salt):
    key = hashlib.pbkdf2_hmac('sha256', password.get_secret_value().encode(), bytes.fromhex(salt), 600000)
    return salt + '$' + key.hex()


def create_user(data, admin, first=False):
    username = data.username.lower()
    hashed = password_hash(data.password, secrets.token_hex(16))
    condition = 'WHERE NOT EXISTS (SELECT 1 FROM label_users)' if first else ''
    row = sql(f"""BEGIN;
        LOCK TABLE label_users IN SHARE ROW EXCLUSIVE MODE;
        WITH added AS (
          INSERT INTO label_users(username,password_hash,is_admin)
          SELECT '{username}','{hashed}',{admin} {condition}
          ON CONFLICT DO NOTHING RETURNING id,username,is_admin
        ), logged AS (
          INSERT INTO label_history(kind,details,actor_id)
          SELECT 'user_create',to_jsonb(added),coalesce({actor_id.get() or 'NULL'},id) FROM added
        ) SELECT row_to_json(added) FROM added;
        COMMIT;""")
    if not row:
        raise HTTPException(409, '이미 관리자가 등록되어 있습니다.' if first else '이미 사용 중인 아이디입니다.')
    user = json.loads(row)
    if first:
        sql(f"UPDATE label_workspace SET user_id={user['id']} WHERE user_id IS NULL;"
            f"UPDATE label_templates SET user_id={user['id']} WHERE user_id IS NULL;"
            f"UPDATE label_source_files SET user_id={user['id']} WHERE user_id IS NULL;")
    sql(f"INSERT INTO label_workspace(id,user_id) VALUES ({user['id']},{user['id']}) ON CONFLICT DO NOTHING;")
    return user


def issue_session(request, response, user):
    token = secrets.token_urlsafe(32)
    digest = hashlib.sha256(token.encode()).hexdigest()
    created = sql(f"""BEGIN;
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


@router.get('/api/events', dependencies=[admin_only])
def events():
    return json.loads(sql("""SELECT coalesce(json_agg(e ORDER BY id DESC),'[]') FROM
        (SELECT id,recorded_at,user_id,event,target,status,duration_ms FROM label_events
         WHERE recorded_at >= now() - interval '90 days' ORDER BY id DESC LIMIT 1000) e;"""))


def workspace_page(request: Request, filename: str):
    """Render the same service navigation on every authenticated page."""
    html = (WEB_PAGES / filename).read_text(encoding='utf-8')
    user = request.state.user
    entries = []
    if user:
        for path, title, icon in (
            ('/', '작업실', ''),
            ('/tickets', '개선 요청', 'i-ticket'),
            ('/guide', '이용 가이드', 'i-book-2'),
            ('/admin', '관리자 현황', 'i-layout-dashboard'),
            ('/account', '내 계정', 'i-user-circle'),
        ):
            classes = f' class="with-icon {icon}"' if icon else ''
            current = ' aria-current="page"' if path == request.url.path else ''
            if path == '/admin' and not user['is_admin']:
                entries.append(f'<button type="button"{classes} popovertarget="admin-access-note">{title}</button>')
            else:
                entries.append(f'<a href="{path}"{classes}{current}>{title}</a>')
        html = html.replace('<!-- admin-access-note -->', (
            '<div id="admin-access-note" popover role="status">관리자 계정에서만 관리자 현황을 열 수 있습니다.</div>'
            if not user['is_admin'] else ''
        ))
    if not user:
        html = html.replace('<nav class="top-nav service-menu"', '<nav hidden class="top-nav service-menu"')
    html = html.replace('<!-- service-menu -->', '\n      '.join(entries))
    return HTMLResponse(html, headers={'Cache-Control':'no-store'})


@router.get('/admin', dependencies=[admin_only])
def admin_page(request: Request):
    return workspace_page(request, 'admin.html')


@router.get('/admin.js', dependencies=[admin_only])
def admin_script():
    return FileResponse(WEB_STATIC / 'js' / 'admin.js')


@router.get('/api/admin/usage', dependencies=[admin_only])
def admin_usage(response: Response, days: Literal['7', '30', '90'] = '30',
                user_id: int | None = Query(default=None, ge=1, le=9223372036854775807)):
    response.headers['Cache-Control'] = 'no-store'
    days = int(days)
    account_filter = f' AND user_id={user_id}' if user_id is not None else ''
    actor_filter = f' AND actor_id={user_id}' if user_id is not None else ''
    return json.loads(sql(f"""
      WITH days AS (SELECT (now() AT TIME ZONE 'Asia/Seoul')::date - n AS day
                    FROM generate_series(0,{days - 1}) n),
      cutoff AS (SELECT min(day)::timestamp AT TIME ZONE 'Asia/Seoul' AS since FROM days),
      period_events AS (
        SELECT id,recorded_at,user_id,event,status,duration_ms,
               (recorded_at AT TIME ZONE 'Asia/Seoul')::date AS day
        FROM label_events
        WHERE recorded_at >= ((now() AT TIME ZONE 'Asia/Seoul')::date - {min(90,max(2*days,30))-1})::timestamp
                             AT TIME ZONE 'Asia/Seoul'
          AND event NOT IN ('setup','login','logout')
      ),
      usage AS (SELECT * FROM period_events,cutoff WHERE recorded_at >= since{account_filter}),
      previous AS (
        SELECT (SELECT coalesce(sum((details->>'labels')::numeric),0) FROM label_history,cutoff
                WHERE kind='print' AND recorded_at >= since-interval '{days} days' AND recorded_at < since
                AND jsonb_typeof(details->'labels')='number'{actor_filter}) AS labels,
               count(*) AS calls,count(DISTINCT user_id) FILTER (WHERE status BETWEEN 200 AND 299) AS active_users
        FROM period_events,cutoff WHERE recorded_at < since AND day >= (SELECT min(day) FROM days)-{days}{account_filter}
      ),
      calendar_bounds AS (
        SELECT max(day) AS last_day,(max(day)-interval '1 year')::date+1 AS first_day FROM days
      ),
      year_prints AS (
        SELECT actor_id,(recorded_at AT TIME ZONE 'Asia/Seoul')::date AS day,
               (details->>'labels')::numeric AS labels,details->'template_labels' AS breakdown
        FROM label_history,calendar_bounds WHERE kind='print'
          AND recorded_at>=first_day::timestamp AT TIME ZONE 'Asia/Seoul'
          AND jsonb_typeof(details->'labels')='number'{actor_filter}
      ),
      prints AS (SELECT year_prints.* FROM year_prints,cutoff WHERE day>=since AT TIME ZONE 'Asia/Seoul'),
      calendar AS (
        SELECT first_day+n AS day,coalesce(sum(labels),0) AS labels
        FROM calendar_bounds CROSS JOIN LATERAL generate_series(0,last_day-first_day) n
        LEFT JOIN year_prints ON year_prints.day=first_day+n
        GROUP BY first_day+n
      ),
      template_usage AS (
        SELECT key AS template_key,t.vendor,t.name,sum(value::numeric) AS labels
        FROM prints CROSS JOIN LATERAL jsonb_each_text(breakdown)
        LEFT JOIN label_templates t ON t.id::text=key AND t.user_id=prints.actor_id
        GROUP BY key,t.vendor,t.name ORDER BY labels DESC,key LIMIT 10
      ),
      hourly AS (
        SELECT extract(isodow FROM day) AS weekday,
               extract(hour FROM recorded_at AT TIME ZONE 'Asia/Seoul') AS hour,count(*) AS calls
        FROM usage GROUP BY 1,2
      ),
      latest_errors AS (
        SELECT recorded_at,u.username,event,status,duration_ms,usage.id AS id
        FROM usage LEFT JOIN label_users u ON u.id=usage.user_id
        WHERE status>=400 ORDER BY recorded_at DESC,id DESC LIMIT 20
      ),
      chart_accounts AS (
        SELECT user_id FROM usage WHERE user_id IS NOT NULL
        GROUP BY user_id ORDER BY count(*) DESC,user_id LIMIT 8
      ),
      account_days AS (
        SELECT usage.day,chart_accounts.user_id,count(*) AS calls
        FROM usage LEFT JOIN chart_accounts ON chart_accounts.user_id=usage.user_id
        GROUP BY usage.day,chart_accounts.user_id
      ),
      recent_mix AS (
        SELECT event,count(*) FILTER (WHERE day >= (now() AT TIME ZONE 'Asia/Seoul')::date - 6) AS week,
               count(*) AS month
        FROM period_events
        WHERE day >= (now() AT TIME ZONE 'Asia/Seoul')::date - 29{account_filter}
        GROUP BY event
      ),
      features AS (
        SELECT event,count(*) AS calls,count(*) FILTER (WHERE status BETWEEN 200 AND 299) AS succeeded,
               count(*) FILTER (WHERE status >= 400) AS failed,
               count(*) FILTER (WHERE status >= 500) AS server_errors,
               percentile_disc(0.95) WITHIN GROUP (ORDER BY duration_ms) AS p95,
               percentile_disc(0.5) WITHIN GROUP (ORDER BY duration_ms) AS median
        FROM usage GROUP BY event
      ),
      daily AS (
        SELECT days.day,count(usage.id) AS calls,
               count(DISTINCT user_id) FILTER (WHERE status BETWEEN 200 AND 299) AS active_users,
               coalesce((SELECT sum(labels) FROM prints WHERE prints.day=days.day),0) AS labels,
               count(usage.id) FILTER (WHERE status BETWEEN 200 AND 299) AS succeeded,
               count(usage.id) FILTER (WHERE status >= 400) AS failed
        FROM days LEFT JOIN usage USING (day) GROUP BY days.day
      ),
      users AS (
        SELECT u.id,u.username,count(*) AS calls,count(*) FILTER (WHERE status BETWEEN 200 AND 299) AS succeeded,
               count(*) FILTER (WHERE status >= 400) AS failed,max(recorded_at) AS last_at,
               count(*) FILTER (WHERE status BETWEEN 200 AND 299 AND event IN ('product_import','table_import')) AS imports,
               count(*) FILTER (WHERE status BETWEEN 200 AND 299 AND event IN ('design_import','template_create','template_save','template_share','template_share_import')) AS template_actions,
               count(*) FILTER (WHERE status BETWEEN 200 AND 299 AND event='pdf_create') AS pdfs,
               count(*) FILTER (WHERE status BETWEEN 200 AND 299 AND event='order_forecast') AS forecasts
        FROM period_events JOIN label_users u ON u.id=period_events.user_id CROSS JOIN cutoff
        WHERE recorded_at >= since
        GROUP BY u.id,u.username ORDER BY calls DESC,u.username LIMIT 50
      ),
      recent AS (
        SELECT recorded_at,u.username,event,status,duration_ms,usage.id AS id
        FROM usage LEFT JOIN label_users u ON u.id=usage.user_id
        ORDER BY recorded_at DESC,id DESC LIMIT 30
      )
      SELECT json_build_object(
        'range_start',(SELECT min(day) FROM days),'range_end',(SELECT max(day) FROM days),
        'accounts',(SELECT coalesce(json_agg(a ORDER BY username),'[]')
                    FROM (SELECT id,username,disabled_at IS NULL AS active FROM label_users) a),
        'enabled_accounts',(SELECT count(*) FROM label_users WHERE disabled_at IS NULL
                            {f'AND id={user_id}' if user_id is not None else ''}),
        'active_users',(SELECT count(DISTINCT user_id) FROM usage WHERE status BETWEEN 200 AND 299),
        'calls',(SELECT count(*) FROM usage),
        'failed',(SELECT count(*) FROM usage WHERE status >= 400),
        'labels',(SELECT coalesce(sum(labels),0) FROM prints),
        'untracked_labels',(SELECT coalesce(sum(labels),0) FROM prints WHERE breakdown IS NULL),
        'template_usage',(SELECT coalesce(json_agg(template_usage ORDER BY labels DESC,template_key),'[]') FROM template_usage),
        'previous',(SELECT row_to_json(previous) FROM previous WHERE {days}<90),
        'hourly',(SELECT coalesce(json_agg(hourly),'[]') FROM hourly),
        'errors',(SELECT coalesce(json_agg(latest_errors ORDER BY recorded_at DESC,id DESC),'[]') FROM latest_errors),
        'checked_at',now(),
        'last_hour',(SELECT json_build_object('calls',count(*),'server_errors',count(*) FILTER (WHERE status>=500))
                     FROM usage WHERE recorded_at >= now()-interval '1 hour'),
        'last_pdf',(SELECT max(recorded_at) FROM usage WHERE event='pdf_create' AND status BETWEEN 200 AND 299),
        'p95',(SELECT percentile_disc(0.95) WITHIN GROUP (ORDER BY duration_ms) FROM usage),
        'templates',(SELECT count(*) FROM label_templates WHERE deleted_at IS NULL{account_filter}),
        'open_tickets',(SELECT count(*) FROM label_tickets WHERE status<>'deployed'{account_filter}),
        'account_days',(SELECT coalesce(json_agg(account_days ORDER BY day,user_id),'[]') FROM account_days),
        'recent_mix',(SELECT coalesce(json_agg(recent_mix ORDER BY month DESC,event),'[]') FROM recent_mix),
        'features',(SELECT coalesce(json_agg(features ORDER BY calls DESC,event),'[]') FROM features),
        'daily',(SELECT json_agg(daily ORDER BY day) FROM daily),
        'label_calendar',(SELECT json_agg(calendar ORDER BY day) FROM calendar),
        'users',(SELECT coalesce(json_agg(users ORDER BY calls DESC,username),'[]') FROM users),
        'recent',(SELECT coalesce(json_agg(recent ORDER BY recorded_at DESC,id DESC),'[]') FROM recent));
    """))


@router.get('/login')
@router.get('/account')
def account_page(request: Request):
    return workspace_page(request, 'accounts.html')


@router.get('/accounts.js')
def account_script():
    return FileResponse(WEB_STATIC / 'js' / 'accounts.js')


@router.get('/accounts.css')
def account_css():
    return FileResponse(WEB_STATIC / 'css' / 'accounts.css')


@router.get('/api/session')
def session(request: Request):
    return {'user': request.state.user, 'setup': not request.state.user and sql('SELECT EXISTS(SELECT 1 FROM label_users);')=='f'}


@router.post('/api/setup')
def setup(data: Login, request: Request, response: Response):
    if request.client.host not in ('127.0.0.1','::1') or request.url.hostname not in ('127.0.0.1','localhost','::1'):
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
    row = sql(f"""SELECT json_build_object('id',id,'username',username,'is_admin',is_admin,'hash',password_hash)
                  FROM label_users WHERE username='{data.username.lower()}' AND disabled_at IS NULL;""")
    user = json.loads(row) if row else {}
    stored = user.pop('hash', '0'*32)
    candidate = password_hash(data.password, stored.split('$')[0])
    if not secrets.compare_digest(stored, candidate):
        raise HTTPException(401, '아이디 또는 비밀번호를 확인하세요.')
    return issue_session(request, response, user)


@router.post('/api/logout', status_code=204)
def logout(request: Request, response: Response):
    sql(f"DELETE FROM label_sessions WHERE digest='{session_digest(request)}';")
    response.delete_cookie(COOKIE)


@router.get('/api/users', dependencies=[admin_only])
def users():
    return json.loads(sql("""SELECT coalesce(json_agg(u ORDER BY id),'[]') FROM
      (SELECT id,username,is_admin,disabled_at IS NULL AS active FROM label_users) u;"""))


@router.post('/api/users', dependencies=[admin_only])
def add_user(data: NewUser):
    return create_user(data, data.is_admin)


@router.patch('/api/users/{user_id}', dependencies=[admin_only])
def change_status(user_id: int, data: Status, request: Request):
    if request.state.user['id']==user_id:
        raise HTTPException(409, '본인 계정은 비활성화할 수 없습니다.')
    change = 'NULL' if data.active else 'now()'
    action = 'user_enable' if data.active else 'user_disable'
    result = sql(f"""BEGIN;
        LOCK TABLE label_users IN SHARE ROW EXCLUSIVE MODE;
        WITH changed AS (
          UPDATE label_users SET disabled_at={change} WHERE id={user_id}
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


@router.get('/api/trash')
def trash():
    return json.loads(sql("""SELECT coalesce(json_agg(t ORDER BY deleted_at DESC),'[]') FROM
        (SELECT id,revision,vendor,name,deleted_at FROM label_templates WHERE user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND deleted_at IS NOT NULL) t;"""))


@router.post('/api/templates/{template_id}/restore')
def restore(template_id: int, revision: int):
    result = sql(f"""UPDATE label_templates SET deleted_at=NULL,revision=revision+1,updated_at=now()
         WHERE id={template_id} AND user_id={actor_id.get()} AND revision={revision} AND deleted_at IS NOT NULL RETURNING id;""")
    if not result:
        raise HTTPException(409, '템플릿 상태가 변경되었습니다. 새로고침하세요.')
    return {'id':template_id}


@router.get('/api/activity')
def activity(request: Request, user_id: int | None = None):
    if not request.state.user['is_admin']:
        user_id = request.state.user['id']
    condition = '' if user_id is None else f'WHERE h.actor_id={user_id}'
    return json.loads(sql(f"""SELECT coalesce(json_agg(a ORDER BY id DESC),'[]') FROM
        (SELECT h.id,h.kind,h.recorded_at,u.username,
          coalesce(h.name,h.details->>'name',h.details->>'username') AS target
         FROM label_history h LEFT JOIN label_users u ON u.id=h.actor_id
         {condition} ORDER BY h.id DESC LIMIT 100) a;"""))
