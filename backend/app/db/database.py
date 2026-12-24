import os
import subprocess
from contextvars import ContextVar

from fastapi import HTTPException

actor_id = ContextVar('actor_id', default=None)


def sql(query, timeout=30):
    env = os.environ.copy()
    env.setdefault('PGHOST', '127.0.0.1')
    env.setdefault('PGPORT', '55433')
    env.setdefault('PGDATABASE', 'labels')
    env.setdefault('PGUSER', 'labels')
    env.setdefault('PGPASSWORD', 'labels_demo')
    actor = actor_id.get()
    if actor is not None:
        env['PGOPTIONS'] = env.get('PGOPTIONS', '') + f' -c label.actor_id={actor}'
    try:
        p = subprocess.run(['psql', '-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1'], input=query, text=True, capture_output=True, timeout=timeout, env=env, check=True)
        return p.stdout.strip()
    except (subprocess.SubprocessError, OSError) as exc:
        from app.core.events import set_error_context
        set_error_context('db_unavailable', 'PostgreSQL 연결에 실패했습니다.')
        raise HTTPException(503, 'PostgreSQL 연결에 실패했습니다. 서버와 DB 실행 상태를 확인하세요.') from exc
