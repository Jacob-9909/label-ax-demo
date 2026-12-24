"""FastAPI application: middleware, exception handlers, routers and startup migrations."""
from contextlib import asynccontextmanager
import logging
import os

from fastapi import FastAPI, HTTPException, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.api.routes import (admin, auth, history, imports, pages, printing, templates, tickets, users,
                            workspace)
from app.core.events import classify_error, get_error_context, sanitize_error_detail, set_error_context
from app.core.security import authenticate
from app.db import database as db
from app.db.schema import init_db
from app.schemas.accounts import Login
from app.services.accounts import create_user

logger = logging.getLogger(__name__)


def bootstrap_initial_admin():
    username = os.getenv('LABEL_INIT_ADMIN_USER', '').strip()
    password = os.getenv('LABEL_INIT_ADMIN_PASSWORD', '')
    if not username and not password:
        return
    if not username or not password:
        logger.warning('초기 관리자 환경 변수가 불완전합니다. LABEL_INIT_ADMIN_USER와 LABEL_INIT_ADMIN_PASSWORD를 모두 지정하세요.')
        return
    if db.sql('SELECT EXISTS(SELECT 1 FROM label_users);') != 'f':
        return
    try:
        data = Login(username=username, password=password)
    except ValidationError:
        logger.warning('초기 관리자 계정 형식이 올바르지 않아 자동 등록을 건너뜁니다. 아이디 3~32자, 비밀번호 10~128자를 확인하세요.')
        return
    try:
        create_user(data, True, first=True)
        logger.info('초기 관리자 계정을 등록했습니다: %s', data.username.lower())
    except HTTPException as exc:
        if exc.status_code != 409:
            raise


@asynccontextmanager
async def lifespan(_app):
    init_db()
    bootstrap_initial_admin()
    yield


app = FastAPI(title='라벨 작업실', lifespan=lifespan)


@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(_request: Request, exc: StarletteHTTPException):
    ctx = get_error_context()
    code = ctx.get('code') or classify_error(exc.status_code, exc.detail)
    detail = ctx.get('detail') or sanitize_error_detail(exc.detail)
    set_error_context(code, detail)
    return JSONResponse({'detail': exc.detail}, status_code=exc.status_code, headers=exc.headers)


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(_request: Request, exc: RequestValidationError):
    errors = exc.errors()
    set_error_context('validation_error', sanitize_error_detail(errors))
    return JSONResponse({'detail': jsonable_encoder(errors)}, status_code=422)


app.middleware('http')(authenticate)
for module in (auth, users, admin, history, tickets, workspace, imports, templates, printing, pages):
    app.include_router(module.router)
