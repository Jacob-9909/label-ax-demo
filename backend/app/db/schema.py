"""Idempotent PostgreSQL schema setup and migrations."""
from app.db import database as db


def init_db():
    db.sql('''BEGIN;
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
      ALTER TABLE label_users ADD COLUMN IF NOT EXISTS pending_approval boolean NOT NULL DEFAULT false;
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
      ALTER TABLE label_template_shares ADD COLUMN IF NOT EXISTS template_id bigint REFERENCES label_templates(id);
      CREATE INDEX IF NOT EXISTS label_template_shares_template ON label_template_shares(template_id,expires_at);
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
        ADD COLUMN IF NOT EXISTS screenshot_mime text,
        ADD COLUMN IF NOT EXISTS priority text NOT NULL DEFAULT 'normal'
          CHECK (priority IN ('low','normal','high','urgent'));
      CREATE TABLE IF NOT EXISTS label_ticket_comments (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        ticket_id bigint NOT NULL REFERENCES label_tickets(id) ON DELETE CASCADE,
        user_id bigint NOT NULL REFERENCES label_users(id),
        body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
        created_at timestamptz NOT NULL DEFAULT now());
      CREATE INDEX IF NOT EXISTS label_ticket_comments_ticket ON label_ticket_comments(ticket_id, id);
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
      ALTER TABLE label_events
        ADD COLUMN IF NOT EXISTS method text,
        ADD COLUMN IF NOT EXISTS error_code text,
        ADD COLUMN IF NOT EXISTS error_detail text,
        ADD COLUMN IF NOT EXISTS request_id text;
      CREATE INDEX IF NOT EXISTS label_events_recorded_at ON label_events(recorded_at);
      CREATE INDEX IF NOT EXISTS label_events_errors_recorded_at ON label_events(recorded_at DESC, id DESC) WHERE status >= 400;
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
      COMMENT ON COLUMN label_events.method IS '요청 방식';
      COMMENT ON COLUMN label_events.error_code IS '오류 분류';
      COMMENT ON COLUMN label_events.error_detail IS '오류 요약';
      COMMENT ON COLUMN label_events.request_id IS '요청 추적 번호';
      COMMENT ON COLUMN label_ticket_comments.id IS '댓글 번호';
      COMMENT ON COLUMN label_ticket_comments.ticket_id IS '개선 요청 번호';
      COMMENT ON COLUMN label_ticket_comments.user_id IS '작성자 번호';
      COMMENT ON COLUMN label_ticket_comments.body IS '댓글 내용';
      COMMENT ON COLUMN label_ticket_comments.created_at IS '작성 시각';
      COMMENT ON COLUMN label_tickets.priority IS '중요도';
      COMMIT;''')
