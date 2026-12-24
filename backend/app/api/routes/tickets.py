"""Improvement requests and bug reports."""
import base64
import json

from fastapi import APIRouter, Depends, HTTPException, Request, Response

from app.core.encoding import encoded
from app.core.security import admin_only
from app.db import database as db
from app.schemas.tickets import TicketCommentCreate, TicketCreate, TicketUpdate
from app.services.tickets import TICKET_FIELDS, read_ticket, ticket_screenshot

router = APIRouter()


@router.get('/api/tickets')
def list_tickets():
    return json.loads(db.sql(f"""SELECT coalesce(json_agg(ticket ORDER BY id DESC),'[]'::json)
        FROM (SELECT {TICKET_FIELDS},u.username,
                     coalesce((SELECT json_agg(json_build_object(
                                'id',c.id,'ticket_id',c.ticket_id,'user_id',c.user_id,
                                'username',cu.username,'body',c.body,'created_at',c.created_at) ORDER BY c.id)
                               FROM label_ticket_comments c JOIN label_users cu ON cu.id=c.user_id
                               WHERE c.ticket_id=t.id),'[]'::json) AS comments
              FROM label_tickets t
              JOIN label_users u ON u.id=t.user_id) ticket;"""))


@router.post('/api/tickets', status_code=201)
def create_ticket(request: Request, data: TicketCreate = Depends(read_ticket)):
    title, description = data.title.strip(), data.description.strip()
    if not title or not description or '\x00' in title + description:
        raise HTTPException(422, '제목과 내용을 확인하세요.')
    title, description = encoded(title.encode()), encoded(description.encode())
    screenshot, mime = ticket_screenshot(data.screenshot)
    image_values = f"decode('{screenshot}','base64'),'{mime}'" if screenshot else "NULL,NULL"
    return json.loads(db.sql(f"""WITH inserted AS (
        INSERT INTO label_tickets AS t(user_id,kind,priority,title,description,screenshot,screenshot_mime)
        VALUES ({request.state.user['id']},'{data.kind}','{data.priority}',
                convert_from(decode('{title}','base64'),'UTF8'),
                convert_from(decode('{description}','base64'),'UTF8'),{image_values})
        RETURNING {TICKET_FIELDS})
        SELECT row_to_json(inserted) FROM inserted;"""))


@router.get('/api/tickets/{ticket_id}/screenshot')
def get_ticket_screenshot(ticket_id: int):
    row = db.sql(f"""SELECT json_build_array(screenshot_mime,encode(screenshot,'base64'))
        FROM label_tickets WHERE id={ticket_id} AND screenshot IS NOT NULL;""")
    if not row:
        raise HTTPException(404, '스크린샷을 찾을 수 없습니다.')
    mime, data = json.loads(row)
    return Response(base64.b64decode(data), media_type=mime, headers={'X-Content-Type-Options':'nosniff'})


@router.patch('/api/tickets/{ticket_id}', dependencies=[admin_only])
def update_ticket(ticket_id: int, data: TicketUpdate):
    updates = ['updated_at=now()']
    checks = [f'id={ticket_id}']
    if data.status is not None and data.previous_status is not None:
        updates.append(f"status='{data.status}'")
        checks.append(f"status='{data.previous_status}'")
    if data.priority is not None and data.previous_priority is not None:
        updates.append(f"priority='{data.priority}'")
        checks.append(f"priority='{data.previous_priority}'")
    row = db.sql(f"""WITH updated AS (UPDATE label_tickets AS t SET {','.join(updates)}
        WHERE {' AND '.join(checks)}
          AND EXISTS (SELECT 1 FROM label_users
                      WHERE id=nullif(current_setting('label.actor_id',true),'')::bigint
                        AND disabled_at IS NULL AND is_admin)
        RETURNING {TICKET_FIELDS}) SELECT row_to_json(updated) FROM updated;""")
    if not row:
        raise HTTPException(409, '티켓이 변경됐습니다. 목록을 새로고침하세요.')
    return json.loads(row)


@router.delete('/api/tickets/{ticket_id}')
def delete_ticket(ticket_id: int):
    deleted = db.sql(f"""DELETE FROM label_tickets t
        WHERE t.id={ticket_id}
          AND EXISTS (SELECT 1 FROM label_users u
                      WHERE u.id=nullif(current_setting('label.actor_id',true),'')::bigint
                        AND u.disabled_at IS NULL AND (u.is_admin OR u.id=t.user_id))
        RETURNING t.id;""")
    if not deleted:
        raise HTTPException(404, '개선 요청을 찾을 수 없거나 삭제 권한이 없습니다.')
    return {'id': ticket_id}


@router.post('/api/tickets/{ticket_id}/comments', status_code=201)
def create_comment(ticket_id: int, request: Request, data: TicketCommentCreate):
    body = data.body.strip()
    if not body or '\x00' in body:
        raise HTTPException(422, '댓글 내용을 확인하세요.')
    encoded_body = encoded(body.encode())
    row = db.sql(f"""WITH inserted AS (
        INSERT INTO label_ticket_comments(ticket_id,user_id,body)
        SELECT t.id,{request.state.user['id']},convert_from(decode('{encoded_body}','base64'),'UTF8')
        FROM label_tickets t WHERE t.id={ticket_id}
        RETURNING id,ticket_id,user_id,body,created_at)
        SELECT json_build_object('id',i.id,'ticket_id',i.ticket_id,'user_id',i.user_id,
                                 'username',u.username,'body',i.body,'created_at',i.created_at)
        FROM inserted i JOIN label_users u ON u.id=i.user_id;""")
    if not row:
        raise HTTPException(404, '개선 요청을 찾을 수 없습니다. 목록을 새로고침하세요.')
    return json.loads(row)


@router.delete('/api/tickets/{ticket_id}/comments/{comment_id}')
def delete_comment(ticket_id: int, comment_id: int):
    deleted = db.sql(f"""DELETE FROM label_ticket_comments c
        WHERE c.id={comment_id} AND c.ticket_id={ticket_id}
          AND EXISTS (SELECT 1 FROM label_users u
                      WHERE u.id=nullif(current_setting('label.actor_id',true),'')::bigint
                        AND u.disabled_at IS NULL AND (u.is_admin OR u.id=c.user_id))
        RETURNING c.id;""")
    if not deleted:
        raise HTTPException(404, '댓글을 찾을 수 없거나 삭제 권한이 없습니다.')
    return {'id': comment_id}
