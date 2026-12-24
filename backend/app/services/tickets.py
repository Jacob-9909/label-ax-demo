"""Validate improvement request bodies and screenshots."""
import base64
import binascii
import io

from fastapi import HTTPException, Request
from PIL import Image
from pydantic import ValidationError

from app.core.encoding import encoded
from app.schemas.tickets import TicketCreate

MAX_TICKET_IMAGE = 5 * 1024 * 1024
MAX_TICKET_IMAGE_BASE64 = 4 * ((MAX_TICKET_IMAGE + 2) // 3)
TICKET_FIELDS = """t.id,t.user_id,t.kind,t.priority,t.title,t.description,t.status,t.created_at,t.updated_at,
                  (t.screenshot_mime IS NOT NULL) AS has_screenshot"""


async def read_ticket(request: Request):
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > MAX_TICKET_IMAGE_BASE64 + 32 * 1024:
            raise HTTPException(413, '스크린샷은 5MB까지 첨부할 수 있습니다.')
        body.extend(chunk)
    try:
        return TicketCreate.model_validate_json(body)
    except ValidationError as exc:
        raise HTTPException(422, '요청 유형, 제목, 내용을 확인하세요.') from exc


def ticket_screenshot(value):
    if value is None:
        return None, None
    if len(value) > MAX_TICKET_IMAGE_BASE64:
        raise HTTPException(413, '스크린샷은 5MB까지 첨부할 수 있습니다.')
    try:
        data = base64.b64decode(value, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise HTTPException(422, '이미지 데이터를 읽을 수 없습니다.') from exc
    if len(data) > MAX_TICKET_IMAGE:
        raise HTTPException(413, '스크린샷은 5MB까지 첨부할 수 있습니다.')
    try:
        with Image.open(io.BytesIO(data), formats=['PNG', 'JPEG', 'WEBP']) as image:
            if image.width * image.height > 25_000_000 or getattr(image, 'n_frames', 1) != 1:
                raise HTTPException(422, '스크린샷은 2,500만 픽셀 이하의 정지 이미지여야 합니다.')
            mime = Image.MIME[image.format]
            image.load()
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError) as exc:
        raise HTTPException(422, '올바른 PNG, JPEG, WebP 이미지를 첨부하세요.') from exc
    return encoded(data), mime
