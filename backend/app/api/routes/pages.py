"""The React app (frontend/dist) and the few static files served outside it."""
from pathlib import Path

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse, HTMLResponse

from app.core import paths
from app.core.security import admin_only

router = APIRouter()


def _first_existing(*candidates: Path) -> Path | None:
    return next((path for path in candidates if path.is_file()), None)

# Client-side routes. The authentication middleware protects workspace routes.
APP_ROUTES = ('/', '/products', '/labels', '/templates', '/archive', '/tickets', '/guide', '/account', '/login')
NOT_BUILT = ('<!doctype html><meta charset="utf-8"><title>라벨 작업실</title>'
             '<p>화면 파일이 없습니다. <code>cd frontend &amp;&amp; npm ci &amp;&amp; npm run build</code>를 실행한 뒤 '
             '서버를 다시 시작하세요.</p>')


def app_page():
    index = paths.FRONTEND_DIST / 'index.html'
    if not index.is_file():
        return HTMLResponse(NOT_BUILT, status_code=503, headers={'Cache-Control': 'no-store'})
    return FileResponse(index, media_type='text/html', headers={'Cache-Control': 'no-store'})


for route in APP_ROUTES:
    router.add_api_route(route, app_page, methods=['GET'], include_in_schema=False)


@router.get('/admin', dependencies=[admin_only], include_in_schema=False)
def admin_page():
    return app_page()


@router.get('/assets/{name}', include_in_schema=False)
def asset(name: str):
    """Hashed build output from Vite. File names change with their content, so they can be cached for a year."""
    root = (paths.FRONTEND_DIST / 'assets').resolve()
    file = (root / name).resolve()
    if file.parent != root or not file.is_file():
        raise HTTPException(404, '파일을 찾을 수 없습니다.')
    return FileResponse(file, headers={'Cache-Control': 'public, max-age=31536000, immutable'})


@router.get('/favicon.ico', include_in_schema=False)
def favicon():
    return FileResponse(paths.FRONTEND_DIST / 'favicon.ico', media_type='image/x-icon')


@router.get('/DemoHangul.woff2', include_in_schema=False)
def webfont():
    file = _first_existing(
        paths.PROJECT_ROOT / 'assets/DemoHangul.woff2',
        paths.PDF_DEMO / 'assets/DemoHangul.woff2',
    )
    if file is None:
        raise HTTPException(404, '웹폰트 파일을 찾을 수 없습니다.')
    return FileResponse(file, media_type='font/woff2')


@router.get('/FONT-LICENSE.txt', include_in_schema=False)
def font_license():
    file = _first_existing(
        paths.PROJECT_ROOT / 'assets/FONT-LICENSE.txt',
        Path('/usr/share/doc/fonts-nanum/copyright'),
        paths.PDF_DEMO / 'assets/FONT-LICENSE.txt',
    )
    if file is None:
        raise HTTPException(404, '폰트 라이선스 파일을 찾을 수 없습니다.')
    return FileResponse(file, media_type='text/plain')
