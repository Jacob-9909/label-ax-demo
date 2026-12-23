"""HTML pages and browser assets."""
from fastapi import APIRouter, Request
from fastapi.responses import FileResponse, HTMLResponse

from app.core.paths import PDF_DEMO, WEB_PAGES, WEB_STATIC
from app.core.security import admin_only

router = APIRouter()


def workspace_page(request: Request, filename: str):
    """Render the same service navigation on every authenticated page."""
    html = (WEB_PAGES / filename).read_text(encoding='utf-8')
    user = request.state.user
    entries = []
    if user:
        for path, title, icon in (
            ('/', '작업실', ''),
            ('/tickets', '개선 요청', 'i-ticket'),
            ('/guide', '이용 가이드', 'i-book-2'),
            ('/admin', '관리자 현황', 'i-layout-dashboard'),
            ('/account', '내 계정', 'i-user-circle'),
        ):
            classes = f' class="with-icon {icon}"' if icon else ''
            current = ' aria-current="page"' if path == request.url.path else ''
            if path == '/admin' and not user['is_admin']:
                entries.append(f'<button type="button"{classes} popovertarget="admin-access-note">{title}</button>')
            else:
                entries.append(f'<a href="{path}"{classes}{current}>{title}</a>')
        html = html.replace('<!-- admin-access-note -->', (
            '<div id="admin-access-note" popover role="status">관리자 계정에서만 관리자 현황을 열 수 있습니다.</div>'
            if not user['is_admin'] else ''
        ))
    if not user:
        html = html.replace('<nav class="top-nav service-menu"', '<nav hidden class="top-nav service-menu"')
    html = html.replace('<!-- service-menu -->', '\n      '.join(entries))
    return HTMLResponse(html, headers={'Cache-Control':'no-store'})


@router.get('/')
def index(request: Request):
    return workspace_page(request, 'index.html')


@router.get('/guide')
def guide(request: Request):
    return workspace_page(request, 'guide.html')


@router.get('/tickets')
def ticket_page(request: Request):
    return workspace_page(request, 'tickets.html')


@router.get('/tickets.js')
def ticket_script():
    return FileResponse(WEB_STATIC / 'js' / 'tickets.js')


@router.get('/favicon.ico', include_in_schema=False)
def favicon():
    return FileResponse(WEB_STATIC / 'assets' / 'favicon.ico', media_type='image/x-icon')


@router.get('/DemoHangul.woff2')
def webfont():
    return FileResponse(PDF_DEMO / 'assets/DemoHangul.woff2', media_type='font/woff2')


@router.get('/FONT-LICENSE.txt')
def font_license():
    return FileResponse(PDF_DEMO / 'assets/FONT-LICENSE.txt', media_type='text/plain')


@router.get('/style.css')
def stylesheet():
    return FileResponse(WEB_STATIC / 'css' / 'style.css', headers={'Cache-Control': 'no-store'})


@router.get('/guide.js')
def guide_javascript():
    return FileResponse(WEB_STATIC / 'js' / 'guide.js', headers={'Cache-Control': 'no-store'})


@router.get('/grid.js')
def grid_javascript():
    return FileResponse(WEB_STATIC / 'js' / 'grid.js', headers={'Cache-Control': 'no-store'})


@router.get('/geometry.js')
def geometry_javascript():
    return FileResponse(WEB_STATIC / 'js' / 'geometry.js', headers={'Cache-Control': 'no-store'})


@router.get('/studio.js')
def studio_javascript():
    return FileResponse(WEB_STATIC / 'js' / 'studio.js', headers={'Cache-Control': 'no-store'})


@router.get('/design-import.js')
def design_import_javascript():
    return FileResponse(WEB_STATIC / 'js' / 'design-import.js', headers={'Cache-Control': 'no-store'})


@router.get('/table-import.js')
def table_import_javascript():
    return FileResponse(WEB_STATIC / 'js' / 'table-import.js', headers={'Cache-Control': 'no-store'})


@router.get('/app.js')
def javascript():
    return FileResponse(WEB_STATIC / 'js' / 'app.js', headers={'Cache-Control': 'no-store'})


@router.get('/admin', dependencies=[admin_only])
def admin_page(request: Request):
    return workspace_page(request, 'admin.html')


@router.get('/admin.js', dependencies=[admin_only])
def admin_script():
    return FileResponse(WEB_STATIC / 'js' / 'admin.js')


@router.get('/login')
@router.get('/account')
def account_page(request: Request):
    return workspace_page(request, 'accounts.html')


@router.get('/accounts.js')
def account_script():
    return FileResponse(WEB_STATIC / 'js' / 'accounts.js')


@router.get('/accounts.css')
def account_css():
    return FileResponse(WEB_STATIC / 'css' / 'accounts.css')
