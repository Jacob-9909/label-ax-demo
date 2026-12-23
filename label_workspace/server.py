"""Label workspace API, product imports, and PDF rendering."""
import base64
import binascii
from datetime import datetime
from zoneinfo import ZoneInfo
import io
import json
import re
import sys
import tempfile
from pathlib import Path

import fitz
import numpy as np
from PIL import Image, ImageDraw
from fastapi import Depends, FastAPI, File, HTTPException, Request, UploadFile
from starlette.concurrency import run_in_threadpool
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field, ValidationError, model_validator
from typing import Literal

from .paths import PDF_DEMO, WEB_STATIC
sys.path.insert(0, str(PDF_DEMO))
from .label_ocr import recognize_image  # noqa: E402
from backend.pdf_engine import font_path  # noqa: E402
from . import template_import  # noqa: E402
from . import excel_import  # noqa: E402
from . import accounts, order_forecast
from .database import sql

MAX_PDF = 20 * 1024 * 1024
MAX_BATCH = 40 * 1024 * 1024
KEYS = ['sku', 'name', 'price_krw', 'spec', 'origin', 'caution', 'age', 'kc', 'invoice_qty', 'label_qty', 'kc_required']
LABEL_COPY = 'label_copy'
SAMPLES = [
    ['GD-2601-KR','윈터 베어 아크릴 키링','12000','아크릴, 스틸 / 45x60mm','대한민국','화기 주의, 보호 필름 제거 후 사용','14세 이상','','120','120','아니요'],
    ['GD-2602-KR','코지 코튼 에코백 (아이보리)','24000','면 100% / 360x400mm','대한민국','찬물 단독 손세탁 권장','14세 이상','','80','80','아니요'],
    ['GD-2603-KR','세라믹 머그컵 350ml','18000','도자기제 / 350ml','대한민국','급격한 온도 변화 주의','14세 이상','','100','100','아니요'],
    ['GD-2604-KR','홀로그램 리무버블 스티커팩','6500','PET / 6매입','대한민국','직사광선 및 습기 보관 피함','','','150','150','아니요'],
    ['GD-2605-KR','스노우 글로브 마그넷','15000','레진, 자석 / 50x50mm','중국','파손 주의','14세 이상','','60','55','아니요'],
    ['GD-2606-KR','데일리 패브릭 파우치','19500','폴리에스터 100% / 180x130mm','베트남','표백제 사용 금지','14세 이상','','90','90','아니요'],
]
app = FastAPI()
app.include_router(accounts.router)
app.middleware('http')(accounts.authenticate)


def encoded(value):
    return base64.b64encode(value).decode('ascii')


def init_db():
    sql('''BEGIN;
      SELECT pg_advisory_xact_lock(74191523);
      CREATE TABLE IF NOT EXISTS label_workspace (
      id integer PRIMARY KEY CHECK (id = 1), revision integer NOT NULL DEFAULT 0,
      products jsonb NOT NULL DEFAULT '[]', source_name text, source_pdf bytea,
      updated_at timestamptz NOT NULL DEFAULT now());
      ALTER TABLE label_workspace ADD COLUMN IF NOT EXISTS layout jsonb NOT NULL DEFAULT '{"width":90,"height":52,"font_size":9}';
      INSERT INTO label_workspace(id) VALUES (1) ON CONFLICT DO NOTHING;
      CREATE TABLE IF NOT EXISTS label_templates (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, vendor text NOT NULL,
        name text NOT NULL, layout jsonb NOT NULL, revision integer NOT NULL DEFAULT 0,
        updated_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE IF NOT EXISTS label_source_files (
        position integer PRIMARY KEY CHECK (position >= 0), name text NOT NULL, data bytea NOT NULL);
      INSERT INTO label_source_files(position,name,data)
      SELECT 0,coalesce(source_name,'document.pdf'),source_pdf FROM label_workspace
      WHERE id=1 AND source_pdf IS NOT NULL AND NOT EXISTS (SELECT 1 FROM label_source_files)
      ON CONFLICT DO NOTHING;
      ALTER TABLE label_templates ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
      ALTER TABLE label_source_files ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
      ALTER TABLE label_source_files ADD COLUMN IF NOT EXISTS id bigint GENERATED ALWAYS AS IDENTITY;
      ALTER TABLE label_workspace ADD COLUMN IF NOT EXISTS replaced_at timestamptz;
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='label_source_files'::regclass
                   AND contype='p' AND conkey=ARRAY[(SELECT attnum FROM pg_attribute
                     WHERE attrelid='label_source_files'::regclass AND attname='position')]) THEN
          ALTER TABLE label_source_files DROP CONSTRAINT label_source_files_pkey, ADD PRIMARY KEY (id);
        END IF;
      END $$;
      CREATE TABLE IF NOT EXISTS label_history (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        kind text NOT NULL, workspace_revision integer, details jsonb NOT NULL,
        name text, data bytea, recorded_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz);
      CREATE TABLE IF NOT EXISTS label_users (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, username text NOT NULL UNIQUE,
        password_hash text NOT NULL, is_admin boolean NOT NULL, disabled_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now());
      ALTER TABLE label_workspace DROP CONSTRAINT IF EXISTS label_workspace_id_check;
      ALTER TABLE label_workspace ADD COLUMN IF NOT EXISTS user_id bigint REFERENCES label_users(id);
      ALTER TABLE label_templates ADD COLUMN IF NOT EXISTS user_id bigint REFERENCES label_users(id);
      ALTER TABLE label_source_files ADD COLUMN IF NOT EXISTS user_id bigint REFERENCES label_users(id);
      UPDATE label_workspace SET user_id=(SELECT id FROM label_users WHERE is_admin ORDER BY id LIMIT 1) WHERE user_id IS NULL;
      UPDATE label_templates SET user_id=(SELECT id FROM label_users WHERE is_admin ORDER BY id LIMIT 1) WHERE user_id IS NULL;
      UPDATE label_source_files SET user_id=(SELECT id FROM label_users WHERE is_admin ORDER BY id LIMIT 1) WHERE user_id IS NULL;
      UPDATE label_workspace SET id=user_id WHERE user_id IS NOT NULL AND id<>user_id;
      INSERT INTO label_workspace(id,user_id) SELECT id,id FROM label_users ON CONFLICT DO NOTHING;
      CREATE UNIQUE INDEX IF NOT EXISTS label_workspace_user ON label_workspace(user_id);
      DROP INDEX IF EXISTS label_source_active_position;
      CREATE UNIQUE INDEX IF NOT EXISTS label_source_active_position ON label_source_files(user_id,position) WHERE deleted_at IS NULL;
      CREATE TABLE IF NOT EXISTS label_template_shares (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        user_id bigint NOT NULL REFERENCES label_users(id), vendor text NOT NULL, name text NOT NULL,
        layout jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
        expires_at timestamptz NOT NULL DEFAULT now()+interval '24 hours');
      CREATE TABLE IF NOT EXISTS label_tickets (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        user_id bigint NOT NULL REFERENCES label_users(id),
        kind text NOT NULL CHECK (kind IN ('bug','improvement')),
        title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
        description text NOT NULL CHECK (char_length(description) BETWEEN 1 AND 4000),
        status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','planned','deployed')),
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now());
      ALTER TABLE label_tickets ADD COLUMN IF NOT EXISTS screenshot bytea,
        ADD COLUMN IF NOT EXISTS screenshot_mime text;
      CREATE TABLE IF NOT EXISTS label_sessions (
        digest text PRIMARY KEY, user_id bigint NOT NULL REFERENCES label_users(id),
        expires_at timestamptz NOT NULL);
      CREATE INDEX IF NOT EXISTS label_sessions_user ON label_sessions(user_id);
      CREATE TABLE IF NOT EXISTS label_events (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        recorded_at timestamptz NOT NULL DEFAULT now(),
        user_id bigint REFERENCES label_users(id),
        event text NOT NULL, target text NOT NULL,
        status integer, duration_ms integer);
      CREATE INDEX IF NOT EXISTS label_events_recorded_at ON label_events(recorded_at);
      DELETE FROM label_events WHERE recorded_at < now() - interval '90 days';
      ALTER TABLE label_history ADD COLUMN IF NOT EXISTS actor_id bigint REFERENCES label_users(id);
      ALTER TABLE label_history ALTER COLUMN actor_id SET DEFAULT nullif(current_setting('label.actor_id', true),'')::bigint;
      CREATE INDEX IF NOT EXISTS label_history_actor ON label_history(actor_id,id DESC);
      CREATE OR REPLACE FUNCTION label_archive_previous() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_TABLE_NAME = 'label_workspace' THEN
          INSERT INTO label_history(kind,workspace_revision,details,deleted_at)
          VALUES ('workspace',OLD.revision,to_jsonb(OLD)-'source_pdf' ||
            jsonb_build_object('source_ids',(SELECT jsonb_agg(id ORDER BY position) FROM label_source_files WHERE user_id=OLD.user_id AND deleted_at IS NULL)),
            NEW.replaced_at);
        ELSE
          INSERT INTO label_history(kind,details,deleted_at)
          VALUES (CASE WHEN NEW.deleted_at IS NOT NULL THEN 'template_delete'
                       WHEN OLD.deleted_at IS NOT NULL THEN 'template_restore'
                       ELSE 'template' END, to_jsonb(OLD), NEW.deleted_at);
        END IF;
        RETURN NEW;
      END $$;
      CREATE OR REPLACE TRIGGER label_workspace_history BEFORE UPDATE ON label_workspace FOR EACH ROW EXECUTE FUNCTION label_archive_previous();
      CREATE OR REPLACE TRIGGER label_template_history BEFORE UPDATE ON label_templates FOR EACH ROW EXECUTE FUNCTION label_archive_previous();
      CREATE OR REPLACE FUNCTION label_created() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        INSERT INTO label_history(kind,details)
        VALUES ('template_create',jsonb_build_object('id',NEW.id,'name',NEW.name,'vendor',NEW.vendor));
        RETURN NEW;
      END $$;
      CREATE OR REPLACE TRIGGER label_template_created AFTER INSERT ON label_templates
        FOR EACH ROW EXECUTE FUNCTION label_created();
      CREATE OR REPLACE FUNCTION label_require_soft_delete() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'Set deleted_at instead of deleting label records';
      END $$;
      CREATE OR REPLACE TRIGGER label_source_no_delete BEFORE DELETE ON label_source_files FOR EACH ROW EXECUTE FUNCTION label_require_soft_delete();
      CREATE OR REPLACE TRIGGER label_template_no_delete BEFORE DELETE ON label_templates FOR EACH ROW EXECUTE FUNCTION label_require_soft_delete();
      COMMENT ON COLUMN label_users.id IS '사용자 번호';
      COMMENT ON COLUMN label_users.username IS '로그인 아이디';
      COMMENT ON COLUMN label_users.password_hash IS '비밀번호 해시';
      COMMENT ON COLUMN label_users.is_admin IS '관리자 여부';
      COMMENT ON COLUMN label_users.disabled_at IS '비활성화 시각';
      COMMENT ON COLUMN label_users.created_at IS '계정 생성 시각';
      COMMENT ON COLUMN label_sessions.digest IS '세션 식별값 해시';
      COMMENT ON COLUMN label_sessions.user_id IS '사용자 번호';
      COMMENT ON COLUMN label_sessions.expires_at IS '세션 만료 시각';
      COMMENT ON COLUMN label_workspace.id IS '작업 공간 번호';
      COMMENT ON COLUMN label_workspace.user_id IS '소유자 번호';
      COMMENT ON COLUMN label_workspace.revision IS '작업 버전';
      COMMENT ON COLUMN label_workspace.products IS '상품 목록';
      COMMENT ON COLUMN label_workspace.source_name IS '원본 파일 이름';
      COMMENT ON COLUMN label_workspace.source_pdf IS '기존 원본 PDF';
      COMMENT ON COLUMN label_workspace.updated_at IS '수정 시각';
      COMMENT ON COLUMN label_workspace.layout IS '기본 라벨 설정';
      COMMENT ON COLUMN label_workspace.replaced_at IS '작업 교체 시각';
      COMMENT ON COLUMN label_templates.id IS '템플릿 번호';
      COMMENT ON COLUMN label_templates.user_id IS '소유자 번호';
      COMMENT ON COLUMN label_templates.vendor IS '업체 이름';
      COMMENT ON COLUMN label_templates.name IS '템플릿 이름';
      COMMENT ON COLUMN label_templates.layout IS '라벨 디자인 설정';
      COMMENT ON COLUMN label_templates.revision IS '수정 버전';
      COMMENT ON COLUMN label_templates.updated_at IS '수정 시각';
      COMMENT ON COLUMN label_templates.deleted_at IS '삭제 시각';
      COMMENT ON COLUMN label_source_files.id IS '원본 파일 번호';
      COMMENT ON COLUMN label_source_files.user_id IS '소유자 번호';
      COMMENT ON COLUMN label_source_files.position IS '파일 순서';
      COMMENT ON COLUMN label_source_files.name IS '파일 이름';
      COMMENT ON COLUMN label_source_files.data IS '파일 내용';
      COMMENT ON COLUMN label_source_files.deleted_at IS '삭제 시각';
      COMMENT ON COLUMN label_history.id IS '이력 번호';
      COMMENT ON COLUMN label_history.kind IS '작업 종류';
      COMMENT ON COLUMN label_history.workspace_revision IS '작업 버전';
      COMMENT ON COLUMN label_history.details IS '작업 내용';
      COMMENT ON COLUMN label_history.name IS '파일 이름';
      COMMENT ON COLUMN label_history.data IS '파일 내용';
      COMMENT ON COLUMN label_history.recorded_at IS '기록 시각';
      COMMENT ON COLUMN label_history.deleted_at IS '삭제 시각';
      COMMENT ON COLUMN label_history.actor_id IS '작업자 번호';
      COMMENT ON COLUMN label_template_shares.id IS '공유 번호';
      COMMENT ON COLUMN label_template_shares.user_id IS '공유한 사용자 번호';
      COMMENT ON COLUMN label_template_shares.vendor IS '업체 이름';
      COMMENT ON COLUMN label_template_shares.name IS '템플릿 이름';
      COMMENT ON COLUMN label_template_shares.layout IS '공유한 디자인 복사본';
      COMMENT ON COLUMN label_template_shares.created_at IS '공유 시작 시각';
      COMMENT ON COLUMN label_template_shares.expires_at IS '공유 종료 시각';
      COMMIT;''')


@app.on_event('startup')
def startup():
    init_db()


@app.get('/')
def index(request: Request):
    return accounts.workspace_page(request, 'index.html')


@app.get('/guide')
def guide(request: Request):
    return accounts.workspace_page(request, 'guide.html')


@app.get('/tickets')
def ticket_page(request: Request):
    return accounts.workspace_page(request, 'tickets.html')


@app.get('/tickets.js')
def ticket_script():
    return FileResponse(WEB_STATIC / 'js' / 'tickets.js')


MAX_TICKET_IMAGE = 5 * 1024 * 1024
MAX_TICKET_IMAGE_BASE64 = 4 * ((MAX_TICKET_IMAGE + 2) // 3)
TICKET_FIELDS = """t.id,t.user_id,t.kind,t.title,t.description,t.status,t.created_at,t.updated_at,
                  (t.screenshot_mime IS NOT NULL) AS has_screenshot"""


class TicketCreate(BaseModel):
    kind: Literal['bug', 'improvement']
    title: str = Field(min_length=1, max_length=120)
    description: str = Field(min_length=1, max_length=4000)
    screenshot: str | None = None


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



class TicketUpdate(BaseModel):
    status: Literal['open', 'in_progress', 'planned', 'deployed']
    previous_status: Literal['open', 'in_progress', 'planned', 'deployed']


@app.get('/api/tickets')
def list_tickets():
    return json.loads(sql(f"""SELECT coalesce(json_agg(ticket ORDER BY id DESC),'[]'::json)
        FROM (SELECT {TICKET_FIELDS},u.username FROM label_tickets t
              JOIN label_users u ON u.id=t.user_id) ticket;"""))


@app.post('/api/tickets', status_code=201)
def create_ticket(request: Request, data: TicketCreate = Depends(read_ticket)):
    title, description = data.title.strip(), data.description.strip()
    if not title or not description or '\x00' in title + description:
        raise HTTPException(422, '제목과 내용을 확인하세요.')
    title, description = encoded(title.encode()), encoded(description.encode())
    screenshot, mime = ticket_screenshot(data.screenshot)
    image_values = f"decode('{screenshot}','base64'),'{mime}'" if screenshot else "NULL,NULL"
    return json.loads(sql(f"""WITH inserted AS (
        INSERT INTO label_tickets AS t(user_id,kind,title,description,screenshot,screenshot_mime)
        VALUES ({request.state.user['id']},'{data.kind}',
                convert_from(decode('{title}','base64'),'UTF8'),
                convert_from(decode('{description}','base64'),'UTF8'),{image_values})
        RETURNING {TICKET_FIELDS})
        SELECT row_to_json(inserted) FROM inserted;"""))


@app.get('/api/tickets/{ticket_id}/screenshot')
def get_ticket_screenshot(ticket_id: int):
    row = sql(f"""SELECT json_build_array(screenshot_mime,encode(screenshot,'base64'))
        FROM label_tickets WHERE id={ticket_id} AND screenshot IS NOT NULL;""")
    if not row:
        raise HTTPException(404, '스크린샷을 찾을 수 없습니다.')
    mime, data = json.loads(row)
    return Response(base64.b64decode(data), media_type=mime, headers={'X-Content-Type-Options':'nosniff'})


@app.patch('/api/tickets/{ticket_id}', dependencies=[accounts.admin_only])
def update_ticket(ticket_id: int, data: TicketUpdate):
    row = sql(f"""WITH updated AS (UPDATE label_tickets AS t SET status='{data.status}',updated_at=now()
        WHERE id={ticket_id} AND status='{data.previous_status}'
          AND EXISTS (SELECT 1 FROM label_users
                      WHERE id=nullif(current_setting('label.actor_id',true),'')::bigint
                        AND disabled_at IS NULL AND is_admin)
        RETURNING {TICKET_FIELDS}) SELECT row_to_json(updated) FROM updated;""")
    if not row:
        raise HTTPException(409, '티켓이 변경됐습니다. 목록을 새로고침하세요.')
    return json.loads(row)


@app.delete('/api/tickets/{ticket_id}', dependencies=[accounts.admin_only])
def delete_ticket(ticket_id: int):
    deleted = sql(f"""DELETE FROM label_tickets WHERE id={ticket_id}
        AND EXISTS (SELECT 1 FROM label_users
                    WHERE id=nullif(current_setting('label.actor_id',true),'')::bigint
                      AND disabled_at IS NULL AND is_admin)
        RETURNING id;""")
    if not deleted:
        raise HTTPException(404, '개선 요청을 찾을 수 없습니다. 목록을 새로고침하세요.')
    return {'id': ticket_id}


@app.get('/favicon.ico', include_in_schema=False)
def favicon():
    return FileResponse(WEB_STATIC / 'assets' / 'favicon.ico', media_type='image/x-icon')


@app.get('/DemoHangul.woff2')
def webfont():
    return FileResponse(PDF_DEMO / 'assets/DemoHangul.woff2', media_type='font/woff2')


@app.get('/FONT-LICENSE.txt')
def font_license():
    return FileResponse(PDF_DEMO / 'assets/FONT-LICENSE.txt', media_type='text/plain')


@app.get('/style.css')
def stylesheet():
    return FileResponse(WEB_STATIC / 'css' / 'style.css', headers={'Cache-Control': 'no-store'})


@app.get('/guide.js')
def guide_javascript():
    return FileResponse(WEB_STATIC / 'js' / 'guide.js', headers={'Cache-Control': 'no-store'})


@app.get('/grid.js')
def grid_javascript():
    return FileResponse(WEB_STATIC / 'js' / 'grid.js', headers={'Cache-Control': 'no-store'})


@app.get('/geometry.js')
def geometry_javascript():
    return FileResponse(WEB_STATIC / 'js' / 'geometry.js', headers={'Cache-Control': 'no-store'})


@app.get('/studio.js')
def studio_javascript():
    return FileResponse(WEB_STATIC / 'js' / 'studio.js', headers={'Cache-Control': 'no-store'})


@app.get('/design-import.js')
def design_import_javascript():
    return FileResponse(WEB_STATIC / 'js' / 'design-import.js', headers={'Cache-Control': 'no-store'})


@app.get('/table-import.js')
def table_import_javascript():
    return FileResponse(WEB_STATIC / 'js' / 'table-import.js', headers={'Cache-Control': 'no-store'})


@app.get('/app.js')
def javascript():
    return FileResponse(WEB_STATIC / 'js' / 'app.js', headers={'Cache-Control': 'no-store'})


@app.get('/api/workspace')
def workspace():
    result = sql("SELECT json_build_object('revision',revision,'rows',products,'settings',layout,'source_name',source_name,'sources',(SELECT coalesce(json_agg(json_build_object('index',position,'name',name) ORDER BY position),'[]'::json) FROM label_source_files WHERE user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND deleted_at IS NULL),'updated_at',updated_at) FROM label_workspace WHERE user_id=nullif(current_setting('label.actor_id',true),'')::bigint;")
    return json.loads(result)


@app.get('/api/database')
def database_info():
    result = sql("""SELECT json_build_object(
      'columns', (SELECT json_agg(json_build_object('name',column_name,'type',data_type,'nullable',is_nullable) ORDER BY ordinal_position)
                  FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='label_workspace'),
      'template_columns', (SELECT json_agg(json_build_object('name',column_name,'type',data_type,'nullable',is_nullable) ORDER BY ordinal_position)
                  FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='label_templates'),
      'template_count', (SELECT count(*) FROM label_templates WHERE user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND deleted_at IS NULL),
      'source_columns', (SELECT json_agg(json_build_object('name',column_name,'type',data_type,'nullable',is_nullable) ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='label_source_files'),
      'source_count', (SELECT count(*) FROM label_source_files WHERE user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND deleted_at IS NULL),
      'history_counts', (SELECT coalesce(json_object_agg(kind,total),'{}'::json) FROM (SELECT kind,count(*) AS total FROM label_history WHERE actor_id=nullif(current_setting('label.actor_id',true),'')::bigint GROUP BY kind) h),
      'archived_source_count', (SELECT count(*) FROM label_source_files WHERE user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND deleted_at IS NOT NULL),
      'deleted_template_count', (SELECT count(*) FROM label_templates WHERE user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND deleted_at IS NOT NULL),
      'revision', revision, 'product_count', jsonb_array_length(products), 'source_name', source_name,
      'source_bytes', (SELECT sum(octet_length(data)) FROM label_source_files WHERE user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND deleted_at IS NULL), 'updated_at', updated_at)
      FROM label_workspace WHERE user_id=nullif(current_setting('label.actor_id',true),'')::bigint;""")
    return json.loads(result)


@app.get('/api/source.pdf')
def source_pdf(index: int = 0):
    if index < 0 or index >= 10:
        raise HTTPException(404, '저장된 원본 PDF가 없습니다.')
    data = sql(f"SELECT coalesce(encode(data,'base64'),'') FROM label_source_files WHERE position={index} AND user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND deleted_at IS NULL;")
    if not data:
        raise HTTPException(404, '저장된 원본 PDF가 없습니다.')
    return Response(base64.b64decode(data), media_type='application/pdf', headers={'Content-Disposition':'inline; filename="source.pdf"'})


class LabelElement(BaseModel):
    key: Literal['name', 'sku', 'price_krw', 'spec', 'origin', 'age', 'kc', 'caution', 'label_copy', 'static']
    label: str = Field(default='', max_length=80)
    text: str = Field(default='', max_length=200)
    x: float = Field(ge=0, le=190)
    y: float = Field(ge=0, le=130)
    width: float = Field(gt=0, le=190)
    height: float = Field(gt=0, le=130)
    align: Literal['left', 'center', 'right'] = 'left'


class GridCell(BaseModel):
    row: int = Field(ge=0, le=7)
    col: int = Field(ge=0, le=7)
    row_span: int = Field(default=1, ge=1, le=8)
    col_span: int = Field(default=1, ge=1, le=8)
    key: Literal['empty', 'name', 'sku', 'price_krw', 'spec', 'origin', 'age', 'kc', 'caution', 'label_copy', 'static'] = 'empty'
    label: str = Field(default='', max_length=80)
    text: str = Field(default='', max_length=200)
    align: Literal['left', 'center', 'right'] = 'left'
    font_size: float | None = Field(default=None, ge=1, le=18)


class LabelGrid(BaseModel):
    rows: list[float] = Field(min_length=1, max_length=8)
    cols: list[float] = Field(min_length=1, max_length=8)
    cells: list[GridCell] = Field(min_length=1, max_length=64)

    @model_validator(mode='after')
    def valid_grid(self):
        if any(not 1 <= n <= 190 for n in self.rows + self.cols):
            raise ValueError('행 높이와 열 너비는 1mm 이상이어야 합니다.')
        occupied=set()
        for cell in self.cells:
            if cell.row+cell.row_span>len(self.rows) or cell.col+cell.col_span>len(self.cols):
                raise ValueError('셀 병합 범위가 격자를 벗어났습니다.')
            for row in range(cell.row,cell.row+cell.row_span):
                for col in range(cell.col,cell.col+cell.col_span):
                    if (row,col) in occupied: raise ValueError('병합된 셀이 겹칩니다.')
                    occupied.add((row,col))
        if len(occupied)!=len(self.rows)*len(self.cols):
            raise ValueError('격자에 빈 영역이 있습니다.')
        return self


class Layout(BaseModel):
    width: float = Field(gt=0, le=190)
    height: float = Field(gt=0, le=130)
    font_size: float = Field(ge=1, le=18)
    elements: list[LabelElement] | None = Field(default=None, min_length=1, max_length=20)
    grid: LabelGrid | None = None

    @model_validator(mode='after')
    def elements_fit(self):
        if self.grid is not None and self.elements is not None:
            raise ValueError('격자와 자유 배치는 함께 사용할 수 없습니다.')
        if self.grid is not None and (abs(sum(self.grid.rows)-self.height)>0.01 or abs(sum(self.grid.cols)-self.width)>0.01):
            raise ValueError('행 높이와 열 너비의 합이 라벨 크기와 같아야 합니다.')
        if self.elements:
            for element in self.elements:
                if element.x + element.width > self.width + 0.001 or element.y + element.height > self.height + 0.001:
                    raise ValueError('항목이 라벨 영역을 벗어났습니다.')
            for index, a in enumerate(self.elements):
                for b in self.elements[index+1:]:
                    if a.x < b.x+b.width-0.001 and b.x < a.x+a.width-0.001 and a.y < b.y+b.height-0.001 and b.y < a.y+a.height-0.001:
                        raise ValueError('항목 영역이 서로 겹칩니다.')
        return self


class Template(BaseModel):
    vendor: str = Field(min_length=1, max_length=100)
    name: str = Field(min_length=1, max_length=100)
    layout: Layout


class TemplateUpdate(Template):
    revision: int = Field(ge=0)


def template_values(data):
    vendor, name = data.vendor.strip(), data.name.strip()
    if not vendor or not name:
        raise HTTPException(400, '업체명과 템플릿 이름을 입력하세요.')
    def value(text):
        return "convert_from(decode('" + encoded(text.encode()) + "','base64'),'UTF8')"
    return value(vendor), value(name), value(data.layout.model_dump_json(exclude_none=True)) + '::jsonb'


def history_insert(kind, details, *, name=None, data=None, revision=None, when=None):
    def text_value(value):
        return f"convert_from(decode('{encoded(value.encode())}','base64'),'UTF8')"

    payload = text_value(json.dumps(details, ensure_ascii=False, allow_nan=False))
    filename = text_value(name) if name else 'NULL'
    blob = f"decode('{encoded(data)}','base64')" if data is not None else 'NULL'
    revision = 'NULL' if revision is None else int(revision)
    values = f"'{kind}',{revision},{payload}::jsonb,{filename},{blob}"
    query = "INSERT INTO label_history(kind,workspace_revision,details,name,data)"
    return f"{query} SELECT {values} WHERE {when}" if when else f"{query} VALUES ({values})"


@app.post('/api/draft-history', status_code=204) # 해석 필요, draft history
async def save_draft_history(request: Request):
    body = bytearray()
    async for chunk in request.stream():
        body.extend(chunk)
        if len(body) > 8 * 1024 * 1024:
            raise HTTPException(413, '작업 초안이 너무 큽니다.')
    try:
        draft = json.loads(body)
        if not isinstance(draft, dict) or type(draft.get('revision')) is not int or draft['revision'] < 0:
            raise ValueError
        query = history_insert('draft', draft, revision=draft['revision'])
    except (ValueError, OverflowError, RecursionError) as exc:
        raise HTTPException(400, '작업 초안 형식이 올바르지 않습니다.') from exc
    await run_in_threadpool(sql, query + ';')


@app.get('/api/templates')
def templates():
    return json.loads(sql("SELECT coalesce(json_agg(t ORDER BY t.vendor, t.name, t.id),'[]'::json) FROM label_templates t WHERE user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND deleted_at IS NULL;"))


@app.delete('/api/templates/{template_id}')
def delete_template(template_id: int, revision: int):
    result = sql(f"UPDATE label_templates SET deleted_at=now(), revision=revision+1, updated_at=now() "
                 f"WHERE id={template_id} AND user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND revision={revision} AND deleted_at IS NULL RETURNING id;")
    if not result:
        raise HTTPException(409, '템플릿이 변경됐거나 존재하지 않습니다. 다시 불러와 확인하세요.')
    return {'id': int(result)}


@app.post('/api/templates')
def create_template(data: Template):
    vendor, name, layout = template_values(data)
    result = sql(f"INSERT INTO label_templates(vendor,name,layout,user_id) VALUES ({vendor},{name},{layout},nullif(current_setting('label.actor_id',true),'')::bigint) RETURNING row_to_json(label_templates);")
    return json.loads(result)


@app.put('/api/templates/{template_id}')
def update_template(template_id: int, data: TemplateUpdate):
    vendor, name, layout = template_values(data)
    result = sql(f"UPDATE label_templates SET vendor={vendor}, name={name}, layout={layout}, revision=revision+1, updated_at=now() WHERE id={template_id} AND user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND revision={data.revision} AND deleted_at IS NULL RETURNING row_to_json(label_templates);")
    if not result:
        raise HTTPException(409, '템플릿이 변경됐거나 존재하지 않습니다. 다시 불러와 확인하세요.')
    return json.loads(result)


@app.get('/api/shares')
def shares():
    return json.loads(sql("""SELECT coalesce(json_agg(s ORDER BY created_at DESC),'[]'::json) FROM
      (SELECT s.id,s.user_id,u.username,s.vendor,s.name,s.created_at,s.expires_at
       FROM label_template_shares s JOIN label_users u ON u.id=s.user_id
       WHERE s.expires_at>now() AND u.disabled_at IS NULL) s;"""))


@app.post('/api/templates/{template_id}/share') # 이 부분에서 비효율이 발생하는 건 아닌지?
def share_template(template_id: int):
    result = sql(f"""INSERT INTO label_template_shares(user_id,vendor,name,layout)
       SELECT user_id,vendor,name,layout FROM label_templates WHERE id={template_id}
       AND user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND deleted_at IS NULL
       RETURNING row_to_json(label_template_shares);""")
    if not result:
        raise HTTPException(404, '템플릿을 찾을 수 없습니다.')
    return json.loads(result)


@app.post('/api/shares/{share_id}/import')
def import_share(share_id: int):
    result = sql(f"""INSERT INTO label_templates(user_id,vendor,name,layout)
       SELECT nullif(current_setting('label.actor_id',true),'')::bigint,vendor,name,layout
       FROM label_template_shares s JOIN label_users u ON u.id=s.user_id
       WHERE s.id={share_id} AND s.expires_at>now() AND u.disabled_at IS NULL
       RETURNING row_to_json(label_templates);""")
    if not result:
        raise HTTPException(404, '공유 기간이 끝났거나 템플릿이 없습니다.')
    return json.loads(result)


@app.delete('/api/shares/{share_id}')
def close_share(share_id: int):
    result = sql(f"""UPDATE label_template_shares SET expires_at=now() WHERE id={share_id}
       AND user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND expires_at>now()
       RETURNING id;""")
    if not result:
        raise HTTPException(404, '공유 중인 템플릿을 찾을 수 없습니다.')
    return {'id':int(result)}


class Workspace(BaseModel):
    revision: int = Field(ge=0)
    rows: list[dict]
    settings: Layout = Layout(width=90, height=52, font_size=9)
    clear_source: bool = False


def check_rows(rows):
    if len(rows) > 200:
        raise HTTPException(400, '상품은 최대 200개까지 가능합니다.')
    for row in rows:
        if not isinstance(row, dict) or any(not isinstance(row.get(k, ''), str) or len(row.get(k, '')) > 500 for k in [*KEYS, LABEL_COPY]):
            raise HTTPException(400, '상품 정보 형식 또는 길이가 올바르지 않습니다.')
        if 'layout' in row:
            try: Layout.model_validate(row['layout'])
            except ValidationError as exc: raise HTTPException(400, '라벨 구성을 확인하세요: ' + exc.errors()[0]['msg']) from exc
        if ('source_index' in row or 'source_page' in row) and (type(row.get('source_index')) is not int or not 0 <= row['source_index'] < 10 or type(row.get('source_page')) is not int or not 1 <= row['source_page'] <= 20):
            raise HTTPException(400, '원본 문서 정보가 올바르지 않습니다.')
        if ('template_id' in row or 'template_revision' in row) and (type(row.get('template_id')) is not int or row['template_id'] < 1 or type(row.get('template_revision')) is not int or row['template_revision'] < 0):
            raise HTTPException(400, '적용한 템플릿 정보가 올바르지 않습니다.')
        image = row.get('image', '')
        if not isinstance(image, str) or len(image) > 1200000 or (image and not image.startswith('data:image/png;base64,')):
            raise HTTPException(400, '이미지 형식 또는 크기가 올바르지 않습니다.')


@app.put('/api/workspace')
def save_workspace(data: Workspace):
    check_rows(data.rows)
    payload = encoded(json.dumps(data.rows, ensure_ascii=False).encode())
    layout = encoded(data.settings.model_dump_json(exclude_none=True).encode())
    clear = ", source_pdf=NULL, source_name=NULL" if data.clear_source else ""
    replaced = 'now()' if data.clear_source else 'NULL'
    update = f"UPDATE label_workspace SET layout=convert_from(decode('{layout}','base64'),'UTF8')::jsonb, products=convert_from(decode('{payload}','base64'),'UTF8')::jsonb, revision=revision+1, updated_at=now(), replaced_at={replaced}{clear} WHERE user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND revision={data.revision} RETURNING revision"
    out = sql(f"WITH changed AS ({update}), removed AS (UPDATE label_source_files SET deleted_at=now() WHERE user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND deleted_at IS NULL AND EXISTS (SELECT 1 FROM changed)) SELECT revision FROM changed;" if data.clear_source else update + ';')
    if not out:
        raise HTTPException(409, '다른 화면에서 작업이 변경되었습니다. 새로고침 후 다시 확인하세요.')
    return {'revision': int(out)}


@app.post('/api/order-forecast')
def predict_orders(file: UploadFile = File(...)): # 이 부분은 정해진 바 없음. train data 존재 X, output이 어떻게 나와야 하는 지 상의 필요
    today = datetime.now(ZoneInfo('Asia/Seoul')).date()
    try:
        history, latest = order_forecast.read_history(file.file.read(order_forecast.MAX_UPLOAD + 1), file.filename or '', today)
    except excel_import.ExcelError as exc:
        raise HTTPException(400, str(exc)) from exc
    skus = json.loads(sql("""SELECT coalesce(json_agg(DISTINCT p->>'sku'), '[]')
        FROM label_workspace w CROSS JOIN LATERAL jsonb_array_elements(w.products) p
        WHERE w.user_id=nullif(current_setting('label.actor_id',true),'')::bigint
          AND p->>'sku' <> '';"""))
    if not skus:
        raise HTTPException(400, '먼저 상품 마스터를 불러오고 SKU를 확인하세요.')
    return order_forecast.forecast(history, latest, sorted(skus))


def sample_image(index):
    colors = ['#d7c6b6','#e6ddc7','#d5e6e4','#e6d4eb','#cbdcf3','#e1d5cc']
    image = Image.new('RGB', (180, 160), colors[index])
    draw = ImageDraw.Draw(image)
    if index == 0:
        draw.ellipse((45,35,135,130),fill='#8e6f59'); draw.ellipse((38,24,75,61),fill='#8e6f59'); draw.ellipse((105,24,142,61),fill='#8e6f59'); draw.ellipse((70,70,77,77),fill='white'); draw.ellipse((103,70,110,77),fill='white')
    elif index == 1:
        draw.rounded_rectangle((48,50,132,140),radius=8,fill='#faf8ef'); draw.arc((66,15,114,80),180,360,fill='#9b8b71',width=6)
    elif index == 2:
        draw.rounded_rectangle((43,45,119,130),radius=12,fill='white'); draw.arc((95,53,151,110),270,90,fill='white',width=10)
    elif index == 3:
        draw.rounded_rectangle((42,28,135,135),radius=10,fill='#fff8fd'); draw.polygon([(89,39),(100,65),(128,68),(106,86),(112,115),(89,99),(65,115),(72,86),(51,68),(79,65)],fill='#a77fc0')
    elif index == 4:
        draw.ellipse((46,22,134,110),fill='#eef7ff',outline='#789dc9',width=5); draw.rectangle((58,109,122,132),fill='#6c85ad'); draw.polygon([(65,100),(87,55),(114,100)],fill='#89b8a6')
    else:
        draw.rounded_rectangle((39,47,141,130),radius=12,fill='#f6f0e8'); draw.line((46,63,134,63),fill='#9c8c80',width=4)
    out = io.BytesIO(); image.save(out, format='PNG'); return out.getvalue()


def sample_pdf():
    doc = fitz.open()
    for i, values in enumerate(SAMPLES):
        page = doc.new_page(width=595, height=842)
        page.insert_font(fontname='korean', fontfile=str(font_path()))
        page.insert_text((42, 48), 'LABEL MASTER / SAMPLE', fontname='helv', fontsize=18)
        page.insert_image(fitz.Rect(400,80,550,213),stream=sample_image(i))
        for n,(key,value) in enumerate(zip(KEYS,values)):
            page.insert_text((45, 100+n*36), f'{key}: {value}', fontname='korean', fontsize=12)
    data=doc.tobytes(garbage=4,deflate=True); doc.close(); return data


@app.get('/api/sample.pdf')
def sample():
    return Response(sample_pdf(),media_type='application/pdf',headers={'Content-Disposition':'attachment; filename="sample_master.pdf"'})


def extract_pdf(data, records=None):
    if len(data) > MAX_PDF: raise HTTPException(400, 'PDF는 20MB 이하여야 합니다.')
    try:
        doc = fitz.open(stream=data, filetype='pdf')
        if not doc.is_pdf or doc.needs_pass or not 1 <= len(doc) <= 20: raise ValueError('invalid')
    except Exception as exc:
        raise HTTPException(400, '암호가 없는 1~20페이지 PDF를 선택하세요.') from exc
    rows=[]; modes=[]
    try:
        for page in doc:
            if page.rect.is_empty or page.rect.width * page.rect.height > 2000000:
                raise HTTPException(400, '페이지 크기가 너무 큽니다.')
            text=page.get_text('text')
            mode='텍스트'; lines=[]; dropped=0
            if len(text.strip()) < 20:
                pix=page.get_pixmap(matrix=fitz.Matrix(1.5,1.5),colorspace=fitz.csRGB,alpha=False) #
                image=np.frombuffer(pix.samples,dtype=np.uint8).reshape(pix.height,pix.width,3) # 이 두 줄은 pdf 전처리 단계인가?
                try: lines,dropped=recognize_image(image); text='\n'.join(line['text'] for line in lines)
                except Exception as exc: raise HTTPException(422, f'OCR 처리에 실패했습니다: {exc}') from exc
                mode='OCR'
            if records is not None:
                records.append({'page':page.number+1,'mode':mode,'text':text,'lines':lines,'dropped':dropped})
            row={key:'' for key in KEYS}
            for line in text.splitlines():
                match=re.match(r'^\s*([a-z_]+)\s*[:：]\s*(.*?)\s*$',line,re.I)
                if match and match.group(1).lower() in row: row[match.group(1).lower()]=match.group(2).strip()
            if not row['sku'] and not row['name']: # 인식 기준 정의 필요
                raise HTTPException(422, f'{page.number+1}페이지에서 상품 정보를 찾지 못했습니다. 샘플 PDF의 필드 형식을 확인하세요.')
            row['image']=''
            images=page.get_images(full=True)
            if images and all(rect.width * rect.height < page.rect.width * page.rect.height / 2 for rect in page.get_image_rects(images[0][0])):
                try:
                    raw=doc.extract_image(images[0][0])['image']
                    im=Image.open(io.BytesIO(raw)); im.thumbnail((350,350)); out=io.BytesIO(); im.convert('RGB').save(out,format='PNG'); row['image']='data:image/png;base64,'+encoded(out.getvalue())
                except Exception: pass
            rows.append(row); modes.append(mode)
    finally: doc.close()
    return rows,modes


async def import_files(files, revision): # 파일 개수 더 많아져도 상관없는건지?
    if not 1 <= len(files) <= 10:
        raise HTTPException(400, 'PDF는 한 번에 1~10개까지 선택할 수 있습니다.')
    if revision < 0:
        raise HTTPException(400, '작업 버전이 올바르지 않습니다.')
    all_rows=[]; all_modes=[]; sources=[]; total=0; extraction=[]
    for index,file in enumerate(files):
        name=Path((file.filename or 'document.pdf').replace('\\','/')).name
        if not name or len(name)>255:
            raise HTTPException(400, 'PDF 파일 이름을 확인하세요.')
        data=await file.read(MAX_PDF+1); total+=len(data)
        if len(data)>MAX_PDF or total>MAX_BATCH:
            raise HTTPException(400, 'PDF는 파일당 20MB, 전체 40MB 이하여야 합니다.')
        try:
            records=[]
            rows,modes=await run_in_threadpool(extract_pdf,data,records)
        except HTTPException as exc:
            raise HTTPException(exc.status_code, f'{name}: {exc.detail}') from exc
        extraction.append({'name':name,'pages':records})
        for page,row in enumerate(rows,1):
            row['source_index']=index; row['source_page']=page
        all_rows.extend(rows); all_modes.extend(modes); sources.append((name,data))
        check_rows(all_rows)
    return await run_in_threadpool(save_import, all_rows, all_modes, sources, extraction, revision)


def save_import(all_rows, all_modes, sources, extraction, revision):
    payload=encoded(json.dumps(all_rows,ensure_ascii=False).encode())
    first_name=encoded(sources[0][0].encode())
    values=','.join(f"({index},convert_from(decode('{encoded(name.encode())}','base64'),'UTF8'),decode('{encoded(data)}','base64'))" for index,(name,data) in enumerate(sources))
    log = history_insert('product_import', {'files':extraction}, revision=revision+1,
                         when='EXISTS (SELECT 1 FROM changed_revision)')
    query=f"""BEGIN;
      CREATE TEMP TABLE changed_revision (revision integer) ON COMMIT DROP;
      WITH changed AS (UPDATE label_workspace SET products=convert_from(decode('{payload}','base64'),'UTF8')::jsonb,
        source_name=convert_from(decode('{first_name}','base64'),'UTF8'),source_pdf=NULL,
        revision=revision+1,updated_at=now(),replaced_at=now() WHERE user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND revision={int(revision)} RETURNING revision)
      INSERT INTO changed_revision SELECT revision FROM changed;
      UPDATE label_source_files SET deleted_at=now() WHERE user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND deleted_at IS NULL AND EXISTS (SELECT 1 FROM changed_revision);
      INSERT INTO label_source_files(position,name,data,user_id) SELECT v.position,v.name,v.data,nullif(current_setting('label.actor_id',true),'')::bigint FROM (VALUES {values}) AS v(position,name,data)
        WHERE EXISTS (SELECT 1 FROM changed_revision);
      {log};
      SELECT revision FROM changed_revision;
      COMMIT;"""
    out=sql(query)
    if not out: raise HTTPException(409,'다른 화면에서 작업이 변경되었습니다. 새로고침 후 다시 확인하세요.')
    return {'rows':all_rows,'modes':all_modes,'sources':[{'index':i,'name':name} for i,(name,_) in enumerate(sources)],'revision':int(out)}


@app.post('/api/import')
async def import_pdf(file: UploadFile = File(...), revision: int = 0):
    return await import_files([file],revision)


@app.post('/api/import-batch')
async def import_batch(files: list[UploadFile] = File(...), revision: int = 0):
    return await import_files(files,revision)


class PrintJob(Workspace):
    pass


class SavedPrintRequest(BaseModel):
    revision: int = Field(ge=0)
    # Older clients may still send the saved workspace as a consistency check.
    rows: list[dict] | None = Field(default=None, max_length=200)
    settings: Layout | None = None


class RenderJob(SavedPrintRequest):
    filename: str = Field(default='labels.pdf', max_length=255)
    index: int | None = Field(default=None, ge=0)


def is_label_number(value):
    return value.isascii() and value.isdecimal()


def validate_print(job):
    check_rows(job.rows)
    if not job.rows: raise HTTPException(400,'상품이 없습니다.')
    counts=[]; seen=set()
    for r in job.rows:
        if any(not r.get(k,'').strip() for k in ['sku','name','price_krw','spec','origin','caution','age']) or r.get('kc_required') not in ('예','아니요') or (r['kc_required']=='예' and not r.get('kc','').strip()): raise HTTPException(400,'필수 정보와 KC 대상 여부를 확인하세요.')
        if r['sku'] in seen or not r['sku'].isascii() or not is_label_number(r['price_krw']): raise HTTPException(400,'SKU 또는 가격을 확인하세요.')
        seen.add(r['sku'])
        if not is_label_number(r.get('invoice_qty','')) or not is_label_number(r.get('label_qty','')) or int(r['invoice_qty']) != int(r['label_qty']) or int(r['label_qty']) < 1: raise HTTPException(400,'인보이스와 라벨 수량을 확인하세요.')
        counts.append(int(r['label_qty']))
    if sum(counts)>1000: raise HTTPException(400,'최대 1,000장까지 생성할 수 있습니다.')
    return counts


MM = 72/25.4
SHEET_MARGIN = 10*MM
SHEET_GAP = 3*MM
ALIGN = {'left': 0, 'center': 1, 'right': 2}
FIELD_NAMES = {'name': '상품명', 'sku': 'SKU', 'price_krw': '가격', 'spec': '규격 / 재질', 'origin': '원산지', 'age': '사용 연령', 'kc': 'KC 번호', 'caution': '주의사항', LABEL_COPY: '추가 문구', 'static': '고정 문구'}
_overflow_font = None


def sheet_grid(layout): # A4 를 원하지 않을 수 있음
    """Label size in points and how many labels fit on one A4 page."""
    width=layout.width*MM; height=layout.height*MM
    columns=int((595-2*SHEET_MARGIN+SHEET_GAP)//(width+SHEET_GAP)); lines=int((842-2*SHEET_MARGIN+SHEET_GAP)//(height+SHEET_GAP))
    return width, height, columns, lines


def slot_value(key, text, r):
    value = text if key == 'static' else r.get(key, '')
    if key == 'price_krw' and is_label_number(value): value = f'{int(value):,}원'
    return value


def default_text(r): # 기본 규격은 문의 후 수정 필요
    price = r.get('price_krw', '')
    parts=[r.get('name', ''),f"규격 / 재질: {r.get('spec', '')}",f"원산지: {r.get('origin', '')}  |  사용 연령: {r.get('age', '')}"]
    if r.get('kc_required')=='예': parts.append('KC 번호: '+r.get('kc', ''))
    parts += ['주의: '+r.get('caution', ''),f"{int(price):,}원  |  {r.get('sku', '')}" if is_label_number(price) else f"{price}  |  {r.get('sku', '')}"]
    if r.get(LABEL_COPY):
        parts.append(r[LABEL_COPY])
    return '\n'.join(parts)


def show_overflow(page, box, content, size, align):
    """Preview only: mark a box whose text does not fit and draw the part that does."""
    global _overflow_font
    page.draw_rect(box, color=(.82,.16,.16), fill=(1,.9,.9), fill_opacity=.6, width=.8)
    if _overflow_font is None: _overflow_font = fitz.Font(fontfile=str(font_path()))
    writer = fitz.TextWriter(page.rect)
    try: writer.fill_textbox(box, content, font=_overflow_font, fontsize=size, lineheight=1.2, align=align, warn=None)
    except Exception: return
    writer.write_text(page, color=(.62,.1,.1))


def draw_label(page, rect, layout, r, strict=True):
    """Draw one label. Strict mode stops at the first overflow; otherwise overflows are marked and returned."""
    issues = []
    sku = r.get('sku', '')
    def place(box, content, size, align, problem, issue):
        if page.insert_textbox(box, content, fontname='korean', fontsize=size, lineheight=1.2, align=align) >= 0: return
        if strict: raise HTTPException(400, problem)
        issues.append(issue); show_overflow(page, box, content, size, align)
    x, y = rect.x0, rect.y0
    page.draw_rect(rect,color=(.72,.75,.8),width=.4,dashes='[2 2] 0')
    if layout.grid is not None:
        for index, cell in enumerate(layout.grid.cells):
            gx=x+sum(layout.grid.cols[:cell.col])*MM
            gy=y+sum(layout.grid.rows[:cell.row])*MM
            gw=sum(layout.grid.cols[cell.col:cell.col+cell.col_span])*MM
            gh=sum(layout.grid.rows[cell.row:cell.row+cell.row_span])*MM
            box=fitz.Rect(gx,gy,gx+gw,gy+gh)
            page.draw_rect(box,color=(.55,.58,.62),width=.4)
            value=slot_value(cell.key, cell.text, r)
            if cell.key=='empty' or (not value and cell.key!='static'): continue
            content=cell.label+value
            if not content: continue
            px, py = (min(MM, (length-MM)/3) for length in (gw, gh))
            place(box+(px,py,-px,-py), content, cell.font_size or layout.font_size, ALIGN[cell.align],
                  f"{sku}의 {cell.row+1}행 {cell.col+1}열에 글자가 들어가지 않습니다. 셀을 키우거나 글자 크기를 줄여 주세요.",
                  {'kind': 'cell', 'index': index, 'message': f'{cell.row+1}행 {cell.col+1}열에 글자가 들어가지 않습니다.'})
    elif layout.elements is None:
        place(rect + (4*MM,3*MM,-4*MM,-3*MM), default_text(r), layout.font_size, 0,
              f"{sku}의 글자가 라벨에 들어가지 않습니다. 크기를 키우거나 글자 크기를 줄여 주세요.",
              {'kind': 'label', 'index': None, 'message': '글자가 라벨에 들어가지 않습니다.'})
    else:
        for index, element in enumerate(layout.elements):
            value = slot_value(element.key, element.text, r)
            if not value and element.key != 'static': continue
            content = element.label + value
            if not content: continue
            box=fitz.Rect(x+element.x*MM,y+element.y*MM,x+(element.x+element.width)*MM,y+(element.y+element.height)*MM)
            place(box, content, layout.font_size, ALIGN[element.align],
                  f"{sku}의 {element.key} 항목에 글자가 들어가지 않습니다. 항목 크기를 키우거나 글자 크기를 줄여 주세요.",
                  {'kind': 'element', 'index': index, 'message': f'{FIELD_NAMES[element.key]} 블록에 글자가 들어가지 않습니다.'})
    return issues


def new_sheet(doc):
    page=doc.new_page(width=595,height=842); page.insert_font(fontname='korean',fontfile=str(font_path()))
    return page


def output_pdf(job):
    counts=validate_print(job)
    doc=fitz.open()
    try:
        for r,count in zip(job.rows,counts):
            layout=Layout.model_validate(r.get('layout',job.settings.model_dump(exclude_none=True)))
            slots = layout.grid.cells if layout.grid else layout.elements
            if slots is not None and r['kc_required']=='예' and not any(item.key=='kc' for item in slots):
                raise HTTPException(400, f"{r['sku']}의 템플릿에 KC 번호 항목을 추가하세요.")
            if slots is not None and r.get(LABEL_COPY) and not any(item.key == LABEL_COPY for item in slots):
                raise HTTPException(400, f"{r['sku']}의 템플릿에 추가 문구 항목을 배치하세요.")
            width, height, columns, lines = sheet_grid(layout)
            if not columns or not lines:
                raise HTTPException(400,f"{r['sku']}의 라벨 규격이 A4 인쇄 영역을 벗어납니다.")
            for pos in range(count):
                slot=pos%(columns*lines)
                if slot==0: page=new_sheet(doc)
                x=SHEET_MARGIN+(slot%columns)*(width+SHEET_GAP); y=SHEET_MARGIN+(slot//columns)*(height+SHEET_GAP)
                draw_label(page, fitz.Rect(x,y,x+width,y+height), layout, r)
        return doc.tobytes(garbage=4,deflate=True)
    finally:
        doc.close()


class TemplatePreview(BaseModel):
    layout: Layout
    row: dict[str, str] = Field(default_factory=dict)
    view: Literal['label', 'sheet'] = 'label'
    format: Literal['png', 'pdf'] = 'png'


@app.post('/api/template-preview')
def template_preview(job: TemplatePreview):
    """Render a template draft with one product without saving it. Overflows are marked, not rejected."""
    if len(job.row) > 30 or any(len(key) > 40 or len(value) > 500 for key, value in job.row.items()):
        raise HTTPException(400, '미리보기 상품 정보가 올바르지 않습니다.')
    row = {key: job.row.get(key, '') for key in [*KEYS, LABEL_COPY]} if job.row else dict(zip(KEYS, SAMPLES[0]))
    layout = job.layout
    width, height, columns, lines = sheet_grid(layout)
    if not columns or not lines:
        raise HTTPException(400, '라벨 규격이 A4 인쇄 영역을 벗어납니다.')
    doc = fitz.open()
    try:
        page = new_sheet(doc)
        count = columns*lines if job.view == 'sheet' else 1
        issues = []
        for slot in range(count):
            x=SHEET_MARGIN+(slot%columns)*(width+SHEET_GAP); y=SHEET_MARGIN+(slot//columns)*(height+SHEET_GAP)
            found = draw_label(page, fitz.Rect(x,y,x+width,y+height), layout, row, strict=False)
            if slot == 0: issues = found
        slots = layout.grid.cells if layout.grid else layout.elements
        if slots is not None and row.get('kc_required') == '예' and not any(item.key == 'kc' for item in slots):
            issues.append({'kind': 'layout', 'index': None, 'message': 'KC 대상 상품입니다. KC 번호 항목이 없으면 출력할 수 없습니다.'})
        if job.format == 'pdf':
            return Response(doc.tobytes(garbage=4, deflate=True), media_type='application/pdf', headers={'Content-Disposition': 'inline; filename="template-preview.pdf"'})
        if job.view == 'label':
            clip = fitz.Rect(SHEET_MARGIN, SHEET_MARGIN, SHEET_MARGIN+width, SHEET_MARGIN+height) + (-2*MM, -2*MM, 2*MM, 2*MM)
            scale = max(2, min(8, 1600/clip.width))
        else:
            clip, scale = page.rect, 1.6
        png = page.get_pixmap(matrix=fitz.Matrix(scale, scale), clip=clip, alpha=False).tobytes('png')
    finally:
        doc.close()
    return {'image': 'data:image/png;base64,' + encoded(png), 'warnings': issues, 'columns': columns, 'lines': lines}


def saved_print(job, index=None):
    if job.rows is not None or job.settings is not None or index is None:
        current = workspace()
        rows = current['rows']
    else:
        # Fetch just one row for a per-product PDF, keeping revision and data in the same read.
        position = min(index, 200)
        result = sql(f"""SELECT json_build_object('revision',revision,'settings',layout,'row',products->{position})
            FROM label_workspace WHERE user_id=nullif(current_setting('label.actor_id',true),'')::bigint;""")
        current = json.loads(result)
        rows = [current['row']] if current['row'] is not None else []
    if (current['revision'] != job.revision
            or job.rows is not None and current['rows'] != job.rows
            or job.settings is not None and current['settings'] != job.settings.model_dump(exclude_none=True)):
        raise HTTPException(409, '저장된 데이터와 화면이 다릅니다. 저장 후 다시 시도하세요.')
    if index is not None:
        if 'rows' in current:
            rows = rows[index:index+1]
        if not rows:
            raise HTTPException(404, '상품을 찾을 수 없습니다.')
    return PrintJob(revision=job.revision, rows=rows, settings=current['settings'])


class PreflightJob(SavedPrintRequest):
    indices: list[int] = Field(min_length=1, max_length=200)


@app.post('/api/preflight')
def preflight(job: PreflightJob):
    saved = saved_print(job)
    if len(set(job.indices)) != len(job.indices) or any(i < 0 or i >= len(saved.rows) for i in job.indices):
        raise HTTPException(400, '선택한 상품을 확인하세요.')
    selected = [saved.rows[i] for i in job.indices]
    counts = validate_print(PrintJob(revision=job.revision, rows=selected, settings=saved.settings))
    errors = []
    for row in selected:
        try:
            sample = {**row, 'invoice_qty': '1', 'label_qty': '1'}
            output_pdf(PrintJob(revision=job.revision, rows=[sample], settings=saved.settings))
        except HTTPException as exc:
            if exc.status_code != 400:
                raise
            errors.append(exc.detail)
    return {'errors': errors, 'count': sum(counts)}


@app.post('/api/render')
def render_pdf(job: RenderJob):
    filename = job.filename
    job = saved_print(job, job.index)
    pdf = output_pdf(job)
    quantities = {}
    for row in job.rows:
        key = str(row.get('template_id') or ('custom' if row.get('layout') else 'default'))
        quantities[key] = quantities.get(key, 0) + int(row['label_qty'])
    sql(history_insert('print', {'row_count':len(job.rows), 'template_labels':quantities,
        'labels':sum(quantities.values()), 'skus':[row['sku'] for row in job.rows]},
        name=filename, data=pdf, revision=job.revision) + ';')
    return Response(pdf,media_type='application/pdf',headers={'Content-Disposition':'attachment; filename="labels.pdf"'})


class PreviewJob(SavedPrintRequest):
    index: int = Field(ge=0)


@app.post('/api/preview')
def preview_pdf(job: PreviewJob):
    saved = saved_print(job, job.index)
    row = {**saved.rows[0], 'invoice_qty': '1', 'label_qty': '1'}
    pdf = output_pdf(PrintJob(revision=job.revision, rows=[row], settings=saved.settings))
    return Response(pdf, media_type='application/pdf', headers={'Content-Disposition': 'inline; filename="label-preview.pdf"'})


@app.get('/api/sample-design.pdf')
def sample_design(kind: Literal['grid', 'free', 'scan'] = 'grid'):
    names = {'grid': 'label-design-grid.pdf', 'free': 'label-design-free.pdf', 'scan': 'label-design-scan.pdf'}
    return Response(template_import.sample_design(kind), media_type='application/pdf', headers={'Content-Disposition': f'attachment; filename="{names[kind]}"'})


@app.post('/api/template-import')
async def template_import_file(file: UploadFile = File(...)):
    """Archive the design source and analysis, then return the template draft."""
    name = Path((file.filename or 'design.pdf').replace('\\', '/')).name
    if not name or len(name) > 255:
        raise HTTPException(400, '파일 이름을 확인하세요.')
    data = await file.read(MAX_PDF + 1)
    if len(data) > MAX_PDF:
        raise HTTPException(400, '디자인 파일은 20MB 이하여야 합니다.')
    try:
        result = await run_in_threadpool(template_import.analyze, data, name, recognize_image)
    except template_import.DesignError as exc:
        raise HTTPException(400, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(422, f'디자인 파일을 분석하지 못했습니다: {exc}') from exc
    try:
        layout = Layout.model_validate(result['template']['layout'])
    except ValidationError as exc:
        raise HTTPException(422, '템플릿 초안을 만들지 못했습니다: ' + exc.errors()[0]['msg'].replace('Value error, ', '')) from exc
    check = template_preview(TemplatePreview(layout=layout))
    result['steps'].append({'title': '인쇄 검사', 'status': 'warn' if check['warnings'] else 'ok',
                            'detail': ('예시 상품으로 그렸을 때 ' + ', '.join(w['message'] for w in check['warnings'])) if check['warnings'] else '예시 상품으로 실제 PDF를 그려 글자 넘침이 없는지 확인했습니다.'})
    result['source_image'] = 'data:image/png;base64,' + encoded(result['source_image'])
    result['preview'] = check['image']
    await run_in_threadpool(sql, history_insert('design_import', result, name=name, data=data) + ';')
    return result


@app.get('/api/sample.xlsx')
def sample_xlsx():
    return Response(excel_import.sample_workbook(), media_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                    headers={'Content-Disposition': 'attachment; filename="sample_products.xlsx"'})


@app.get('/api/sample-products.csv')
def sample_products_csv():
    return Response(excel_import.sample_csv(), media_type='text/csv; charset=utf-8', headers={'Content-Disposition': 'attachment; filename="sample_products.csv"'})


@app.post('/api/import-table')
async def import_table(file: UploadFile = File(...), sheet: str | None = None):
    """Archive the spreadsheet and its analysis before returning the column mapping."""
    name = Path((file.filename or 'products.xlsx').replace('\\', '/')).name
    if not name or len(name) > 255:
        raise HTTPException(400, '파일 이름을 확인하세요.')
    data = await file.read(excel_import.MAX_XLSX + 1)
    try:
        result = await run_in_threadpool(excel_import.read_workbook, data, name, sheet)
    except excel_import.ExcelError as exc:
        raise HTTPException(400, str(exc)) from exc
    await run_in_threadpool(sql, history_insert('table_import', result, name=name, data=data) + ';')
    return result
