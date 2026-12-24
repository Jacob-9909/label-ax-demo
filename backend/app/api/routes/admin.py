"""Administrator usage dashboard, event log and lightweight health check."""
import json
import time
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, HTTPException, Query, Response

from app.core import paths
from app.core.security import admin_only
from app.core.vendor import font_path
from app.db import database as db

router = APIRouter()


def dependency_checks(db_ok: bool, db_latency_ms: int | None):
    det_path = paths.MODELS / 'PP-OCRv6_det_small.onnx'
    rec_primary = paths.MODELS / 'korean_PP-OCRv5_rec_mobile.onnx'
    rec_path = rec_primary if rec_primary.is_file() else paths.PDF_DEMO / 'models' / 'korean_PP-OCRv5_rec_mobile.onnx'
    det_ok = det_path.is_file() and det_path.stat().st_size > 0
    rec_ok = rec_path.is_file() and rec_path.stat().st_size > 0
    ocr_ok = det_ok and rec_ok
    if ocr_ok:
        ocr_detail = 'PP-OCRv6 탐지 및 PP-OCRv5 한글 인식 모델 확인됨'
    elif not det_ok and not rec_ok:
        ocr_detail = 'OCR 모델 파일(det, rec)이 없습니다.'
    elif not det_ok:
        ocr_detail = 'PP-OCRv6_det_small.onnx 파일이 없습니다.'
    else:
        ocr_detail = 'korean_PP-OCRv5_rec_mobile.onnx 파일이 없습니다.'
    try:
        font = font_path()
        font_ok = font.is_file() and font.stat().st_size > 0
        font_detail = '한글 폰트 준비됨' if font_ok else '폰트 파일을 찾을 수 없습니다.'
    except Exception:
        font_ok = False
        font_detail = '폰트 경로를 확인할 수 없습니다.'
    return [
        {
            'id': 'db',
            'label': 'PostgreSQL',
            'ok': db_ok,
            'detail': (f'응답 {db_latency_ms} ms' if db_latency_ms is not None else '연결 정상') if db_ok else 'DB 연결에 실패했습니다.',
        },
        {
            'id': 'ocr_model',
            'label': 'OCR 탐지 모델',
            'ok': ocr_ok,
            'detail': ocr_detail,
        },
        {
            'id': 'pdf_font',
            'label': 'PDF 한글 폰트',
            'ok': font_ok,
            'detail': font_detail,
        },
    ]


@router.get('/api/health')
def health(response: Response):
    response.headers['Cache-Control'] = 'no-store'
    started = time.monotonic()
    checked_at = datetime.now(timezone.utc).isoformat()
    try:
        db.sql('SELECT 1;', timeout=5)
        latency_ms = round((time.monotonic() - started) * 1000)
        db_ok = True
    except HTTPException:
        response.status_code = 503
        latency_ms = round((time.monotonic() - started) * 1000)
        db_ok = False
    checks = dependency_checks(db_ok, latency_ms)
    all_ok = all(item['ok'] for item in checks)
    return {
        'status': 'ok' if all_ok else 'degraded',
        'db': 'ok' if db_ok else 'error',
        'db_latency_ms': latency_ms,
        'checks': checks,
        'checked_at': checked_at,
    }


@router.get('/api/events', dependencies=[admin_only])
def events():
    return json.loads(db.sql("""SELECT coalesce(json_agg(e ORDER BY id DESC),'[]') FROM
        (SELECT id,recorded_at,user_id,event,method,target,status,duration_ms,error_code,error_detail,request_id
         FROM label_events
         WHERE recorded_at >= now() - interval '90 days' ORDER BY id DESC LIMIT 1000) e;"""))


@router.get('/api/admin/usage', dependencies=[admin_only])
def admin_usage(response: Response, days: Literal['7', '30', '90'] = '30',
                user_id: int | None = Query(default=None, ge=1, le=9223372036854775807)):
    response.headers['Cache-Control'] = 'no-store'
    days = int(days)
    account_filter = f' AND user_id={user_id}' if user_id is not None else ''
    actor_filter = f' AND actor_id={user_id}' if user_id is not None else ''
    started = time.monotonic()
    payload = json.loads(db.sql(f"""
      WITH days AS (SELECT (now() AT TIME ZONE 'Asia/Seoul')::date - n AS day
                    FROM generate_series(0,{days - 1}) n),
      cutoff AS (SELECT min(day)::timestamp AT TIME ZONE 'Asia/Seoul' AS since FROM days),
      period_events AS (
        SELECT id,recorded_at,user_id,event,method,target,status,duration_ms,error_code,error_detail,request_id,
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
        SELECT recorded_at,u.username,event,method,target,status,duration_ms,error_code,error_detail,request_id,usage.id AS id
        FROM usage LEFT JOIN label_users u ON u.id=usage.user_id
        WHERE status>=400 ORDER BY recorded_at DESC,id DESC LIMIT 50
      ),
      error_summary AS (
        SELECT event,method,target,status,error_code,count(*) AS count,
               max(recorded_at) AS last_at,
               (array_agg(error_detail ORDER BY recorded_at DESC,id DESC) FILTER (WHERE error_detail IS NOT NULL))[1] AS sample_detail
        FROM usage WHERE status>=400
        GROUP BY event,method,target,status,error_code
        ORDER BY count DESC,last_at DESC LIMIT 10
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
        SELECT event,
               CASE WHEN event='api_error' THEN target END AS target,
               count(*) AS calls,count(*) FILTER (WHERE status BETWEEN 200 AND 299) AS succeeded,
               count(*) FILTER (WHERE status >= 400) AS failed,
               count(*) FILTER (WHERE status >= 500) AS server_errors,
               percentile_disc(0.95) WITHIN GROUP (ORDER BY duration_ms) AS p95,
               percentile_disc(0.5) WITHIN GROUP (ORDER BY duration_ms) AS median
        FROM usage GROUP BY event, CASE WHEN event='api_error' THEN target END
      ),
      daily AS (
        SELECT days.day,count(usage.id) AS calls,
               count(DISTINCT user_id) FILTER (WHERE status BETWEEN 200 AND 299) AS active_users,
               coalesce((SELECT sum(labels) FROM prints WHERE prints.day=days.day),0) AS labels,
               count(usage.id) FILTER (WHERE status BETWEEN 200 AND 299) AS succeeded,
               count(usage.id) FILTER (WHERE status >= 400) AS failed,
               count(usage.id) FILTER (WHERE status BETWEEN 400 AND 499) AS client_errors,
               count(usage.id) FILTER (WHERE status >= 500) AS server_errors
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
        'error_summary',(SELECT coalesce(json_agg(error_summary ORDER BY count DESC,last_at DESC),'[]') FROM error_summary),
        'checked_at',now(),
        'last_hour',(SELECT json_build_object(
                       'calls',count(*),
                       'client_errors',count(*) FILTER (WHERE status BETWEEN 400 AND 499),
                       'server_errors',count(*) FILTER (WHERE status>=500))
                     FROM period_events WHERE recorded_at >= now()-interval '1 hour'),
        'last_24h',(SELECT json_build_object(
                       'calls',count(*),
                       'client_errors',count(*) FILTER (WHERE status BETWEEN 400 AND 499),
                       'server_errors',count(*) FILTER (WHERE status>=500))
                     FROM period_events WHERE recorded_at >= now()-interval '24 hours'),
        'last_server_error',(SELECT max(recorded_at) FROM period_events WHERE status>=500),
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
    latency_ms = round((time.monotonic() - started) * 1000)
    payload['db_latency_ms'] = latency_ms
    payload['checks'] = dependency_checks(True, latency_ms)
    return payload
