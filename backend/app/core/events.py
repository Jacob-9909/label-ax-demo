"""Operational events stored in label_events."""
import logging

from starlette.concurrency import run_in_threadpool

from app.db import database as db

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
    db.sql(f"""BEGIN;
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
