"""FastAPI application: middleware, exception handlers, routers and startup migrations."""
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.api.routes import (admin, auth, history, imports, pages, printing, templates, tickets, users,
                            workspace)
from app.core.events import classify_error, get_error_context, sanitize_error_detail, set_error_context
from app.core.security import authenticate
from app.db.schema import init_db


@asynccontextmanager
async def lifespan(_app):
    init_db()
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
