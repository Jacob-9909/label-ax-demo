"""Operational events and safe error metadata stored in label_events."""
import logging
from contextvars import ContextVar

from starlette.concurrency import run_in_threadpool

from app.core.encoding import encoded
from app.db import database as db

logger = logging.getLogger(__name__)
request_id_var = ContextVar('request_id', default='-')
error_context_var = ContextVar('error_context', default=None)

MAX_ERROR_DETAIL = 240

EVENTS = {
    ('POST', '/api/setup'): 'setup', ('POST', '/api/login'): 'login',
    ('POST', '/api/logout'): 'logout', ('PUT', '/api/workspace'): 'workspace_save',
    ('GET', '/api/source.pdf'): 'source_download',
    ('POST', '/api/import'): 'product_import', ('POST', '/api/import-batch'): 'product_import',
    ('POST', '/api/import-table'): 'table_import', ('POST', '/api/template-import'): 'design_import',
    ('POST', '/api/template-preview'): 'template_preview',
    ('POST', '/api/templates'): 'template_create', ('PUT', '/api/templates/{template_id}'): 'template_save',
    ('DELETE', '/api/templates/{template_id}'): 'template_delete',
    ('POST', '/api/templates/{template_id}/restore'): 'template_restore',
    ('POST', '/api/render'): 'pdf_create',
    ('POST', '/api/preview'): 'pdf_preview',
    ('POST', '/api/preflight'): 'pdf_preflight',
    ('POST', '/api/templates/{template_id}/share'): 'template_share',
    ('POST', '/api/shares/{share_id}/import'): 'template_share_import',
    ('POST', '/api/order-forecast/template'): 'order_template',
    ('POST', '/api/order-forecast'): 'order_forecast',
    ('POST', '/api/tickets'): 'ticket_create',
    ('PATCH', '/api/tickets/{ticket_id}'): 'ticket_status_update',
    ('DELETE', '/api/tickets/{ticket_id}'): 'ticket_delete',
    ('POST', '/api/tickets/{ticket_id}/comments'): 'ticket_comment_create',
    ('DELETE', '/api/tickets/{ticket_id}/comments/{comment_id}'): 'ticket_comment_delete',
    ('POST', '/api/users'): 'user_create',
    ('PATCH', '/api/users/{user_id}'): 'user_update',
}

STATUS_ERROR_CODES = {
    400: 'bad_request',
    401: 'unauthorized',
    403: 'forbidden',
    404: 'not_found',
    409: 'conflict',
    413: 'payload_too_large',
    422: 'validation_error',
    503: 'service_unavailable',
}


def get_request_id():
    return request_id_var.get()


def set_error_context(code, detail=None):
    ctx = error_context_var.get()
    if ctx is not None:
        ctx['code'] = code
        if detail is not None:
            ctx['detail'] = detail
    else:
        error_context_var.set({'code': code, 'detail': detail})


def get_error_context():
    ctx = error_context_var.get()
    return ctx or {}


def sanitize_error_detail(raw, limit=MAX_ERROR_DETAIL):
    if raw is None:
        return None
    if isinstance(raw, (list, tuple)):
        parts = []
        for item in raw:
            if isinstance(item, dict):
                loc = '.'.join(str(x) for x in item.get('loc', ()) if x != 'body')
                msg = str(item.get('msg', '')).replace('Value error, ', '').strip()
                parts.append(f'{loc}: {msg}' if loc else msg)
            else:
                parts.append(str(item))
        text = '; '.join(part for part in parts if part)
    else:
        text = str(raw)
    text = ' '.join(text.split())
    if not text:
        return None
    if len(text) > limit:
        text = text[:limit - 1] + '…'
    return text


def classify_error(status, detail=None, exc=None):
    if status is None or status < 400:
        return None
    if exc is not None:
        return type(exc).__name__
    if status == 503 and isinstance(detail, str) and 'PostgreSQL' in detail:
        return 'db_unavailable'
    if status in STATUS_ERROR_CODES:
        return STATUS_ERROR_CODES[status]
    return 'server_error' if status >= 500 else 'client_error'


def sql_text(value, limit=None):
    if value is None:
        return 'NULL'
    text = str(value).strip()
    if not text:
        return 'NULL'
    if limit is not None:
        text = sanitize_error_detail(text, limit)
        if not text:
            return 'NULL'
    return f"convert_from(decode('{encoded(text.encode('utf-8'))}','base64'),'UTF8')"


def record_event(user_id, event, target, status=None, duration_ms=None, *,
                 method=None, error_code=None, error_detail=None, request_id=None):
    # Values are base64-encoded before being passed to psql; never store request bodies or raw URLs.
    db.sql(f"""BEGIN;
        DELETE FROM label_events WHERE recorded_at < now() - interval '90 days';
        INSERT INTO label_events(user_id,event,target,status,duration_ms,method,error_code,error_detail,request_id)
        VALUES ({user_id or 'NULL'},{sql_text(event, 80)},{sql_text(target, 200)},
                {status if status is not None else 'NULL'},
                {duration_ms if duration_ms is not None else 'NULL'},
                {sql_text(method, 16)},{sql_text(error_code, 80)},
                {sql_text(error_detail, MAX_ERROR_DETAIL)},{sql_text(request_id, 32)});
        COMMIT;""")


async def safe_record_event(*args, **kwargs):
    try:
        await run_in_threadpool(record_event, *args, **kwargs)
    except Exception:
        logger.exception('분석 이벤트 저장 실패 request_id=%s', kwargs.get('request_id') or get_request_id())
