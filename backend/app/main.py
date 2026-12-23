"""FastAPI application: middleware, routers and startup migrations."""
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.api.routes import (admin, auth, history, imports, pages, printing, templates, tickets, users,
                            workspace)
from app.core.security import authenticate
from app.db.schema import init_db


@asynccontextmanager
async def lifespan(_app):
    init_db()
    yield


app = FastAPI(title='라벨 작업실', lifespan=lifespan)
app.middleware('http')(authenticate)
for module in (auth, users, admin, history, tickets, workspace, imports, templates, printing, pages):
    app.include_router(module.router)
