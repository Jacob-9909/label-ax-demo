"""Account integration test using an isolated schema in the local demo PostgreSQL."""
import base64
import io
import os
import secrets
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from PIL import Image
from openpyxl import load_workbook

from app import main
from app.core import paths
from app.db import database as db
from app.db import schema as db_schema
from app.services import samples
from app.services import tickets as ticket_service


class AccountTest(unittest.TestCase):
    def test_account_lifecycle_and_template_permissions(self):
        schema = 'test_accounts_' + secrets.token_hex(8)
        db.sql(f'CREATE SCHEMA {schema};')
        self.addCleanup(db.sql, f'DROP SCHEMA {schema} CASCADE;')
        dist = tempfile.TemporaryDirectory()
        self.addCleanup(dist.cleanup)
        (Path(dist.name) / 'assets').mkdir()
        (Path(dist.name) / 'index.html').write_text('<!doctype html><div id="root"></div>', encoding='utf-8')
        (Path(dist.name) / 'assets' / 'app.js').write_text('console.log(1)', encoding='utf-8')
        (Path(dist.name) / 'favicon.ico').write_bytes(b'ico')
        with patch.dict(os.environ, PGOPTIONS=f'-c search_path={schema}'), patch.object(paths, 'FRONTEND_DIST', Path(dist.name)):
            db_schema.init_db()
            db_schema.init_db()
            self.check_permissions()

    def check_permissions(self):
        def browser():
            return TestClient(main.app, base_url='http://127.0.0.1', client=('127.0.0.1', 4000))

        admin, member = browser(), browser()
        owner = dict(username='owner', password=secrets.token_urlsafe(16))
        user = dict(username='editor', password=secrets.token_urlsafe(16))
        self.assertEqual(member.get('/api/workspace').status_code, 401)
        self.assertEqual(member.get('/api/source.pdf').status_code, 401)
        self.assertEqual(admin.post('/api/setup', json=owner, headers={'origin':'https://other.test'}).status_code, 403)
        first = admin.post('/api/setup', json=owner)
        self.assertTrue(first.json()['is_admin'])
        self.assertEqual(member.post('/api/setup', json=user).status_code, 409)
        self.assertEqual(admin.patch('/api/users/1', json={'active':False}).status_code, 409)
        uid = admin.post('/api/users', json=user).json()['id']
        self.assertEqual(admin.post('/api/users', json=user).status_code, 409)
        self.assertEqual(member.post('/api/login', json={**user,'password':owner['password']}).status_code, 401)
        self.assertEqual(member.post('/api/login', json=user).status_code, 200)
        self.assertEqual(member.post('/api/draft-history', headers={'X-Label-User':'1'},
                                     json={'revision':0}).status_code, 409)
        self.assertEqual(member.get('/api/users').status_code, 403)
        self.assertEqual(member.post('/api/users', json=owner).status_code, 403)
        self.assertEqual(member.get('/api/trash').json(), [])
        for url in ('/', '/products', '/labels', '/templates', '/guide', '/account', '/tickets', '/login',
                    '/assets/app.js', '/favicon.ico', '/DemoHangul.woff2'):
            self.assertEqual(member.get(url).status_code, 200, url)
        self.assertEqual(browser().get('/assets/%2e%2e').status_code, 404)
        self.assertIn('immutable', member.get('/assets/app.js').headers['cache-control'])
        self.assertEqual(member.get('/').headers['cache-control'], 'no-store')
        self.assertEqual(browser().get('/assets/app.js').status_code, 200)
        self.assertEqual(browser().get('/', follow_redirects=False).status_code, 200)
        self.assertEqual(browser().get('/products', follow_redirects=False).headers['location'], '/login?next=/products')
        self.assertEqual(browser().get('/labels', follow_redirects=False).headers['location'], '/login?next=/labels')
        redirect = browser().get('/labels?view=sheet&sort=name', follow_redirects=False)
        self.assertEqual(redirect.headers['location'], '/login?next=/labels%3Fview%3Dsheet%26sort%3Dname')
        self.assertEqual(redirect.headers['cache-control'], 'no-store')
        self.assertIn('<div id="root">', member.get('/tickets').text)
        self.assertEqual(browser().get('/tickets', follow_redirects=False).status_code, 303)
        ticket = member.post('/api/tickets', json={
            'kind':'bug', 'priority':'urgent', 'title':"인쇄 오류 'A'", 'description':'인쇄 단계를 확인해 주세요.'
        })
        self.assertEqual(ticket.status_code, 201, ticket.text)
        self.assertEqual(ticket.json()['priority'], 'urgent')
        ticket_path = f"/api/tickets/{ticket.json()['id']}"
        update = {'status':'in_progress', 'previous_status':'open'}
        self.assertEqual(member.patch(ticket_path, json=update).status_code, 403)
        self.assertEqual(admin.patch(ticket_path, json=update).status_code, 200)
        self.assertEqual(admin.patch(ticket_path, json=update).status_code, 409)
        self.assertEqual(admin.patch(ticket_path, json={'priority':'high'}).status_code, 422)
        self.assertEqual(admin.patch(ticket_path, json={'priority':'high', 'previous_priority':'normal'}).status_code, 409)
        self.assertEqual(admin.patch(ticket_path, json={'priority':'high', 'previous_priority':'urgent'}).json()['priority'], 'high')
        saved_ticket, = member.get('/api/tickets').json()
        self.assertEqual((saved_ticket['title'], saved_ticket['status'], saved_ticket['priority']), ("인쇄 오류 'A'", 'in_progress', 'high'))
        self.assertEqual(saved_ticket['comments'], [])
        self.assertEqual(member.post(ticket_path + '/comments', json={'body': '   '}).status_code, 422)
        self.assertEqual(member.post('/api/tickets/999999/comments', json={'body': '없는 티켓'}).status_code, 404)
        self.assertEqual(browser().post(ticket_path + '/comments', json={'body': '비로그인'}).status_code, 401)
        member_comment = member.post(ticket_path + '/comments', json={'body': "재현 경로 'B'\n추가 확인"})
        self.assertEqual(member_comment.status_code, 201, member_comment.text)
        admin_comment = admin.post(ticket_path + '/comments', json={'body': '확인 중입니다.'})
        self.assertEqual(admin_comment.status_code, 201, admin_comment.text)
        comment_path = f"{ticket_path}/comments/{admin_comment.json()['id']}"
        self.assertEqual(member.delete(comment_path).status_code, 404)
        listed_with_comments, = admin.get('/api/tickets').json()
        self.assertEqual([c['body'] for c in listed_with_comments['comments']], ["재현 경로 'B'\n추가 확인", '확인 중입니다.'])
        self.assertEqual(admin.delete(comment_path).status_code, 200)
        self.assertEqual(len(member.get('/api/tickets').json()[0]['comments']), 1)
        self.assertEqual(browser().delete(ticket_path).status_code, 401)
        admin_ticket = admin.post('/api/tickets', json={
            'kind':'improvement', 'priority':'normal', 'title':'관리자 요청', 'description':'타인 삭제 불가 확인'
        })
        self.assertEqual(admin_ticket.status_code, 201, admin_ticket.text)
        admin_ticket_path = f"/api/tickets/{admin_ticket.json()['id']}"
        self.assertEqual(member.delete(admin_ticket_path).status_code, 404)
        self.assertEqual(admin.delete(admin_ticket_path).status_code, 200)
        self.assertEqual(member.delete(ticket_path).status_code, 200)
        self.assertEqual(db.sql("SELECT count(*) FROM label_ticket_comments;"), '0')
        self.assertEqual(member.get('/api/tickets').json(), [])
        self.assertEqual(admin.delete(ticket_path).status_code, 404)
        self.assertEqual(db.sql("SELECT count(*) FROM label_events WHERE event='ticket_delete' AND status=200;"), '2')
        img = io.BytesIO()
        Image.new('RGB', (48, 24), 'white').save(img, 'PNG')
        report = {'kind':'bug', 'title':'캡처 첨부', 'description':'이미지를 확인해 주세요.'}
        attached = member.post('/api/tickets', json={**report, 'screenshot':base64.b64encode(img.getvalue()).decode()})
        self.assertEqual(attached.status_code, 201, attached.text)
        attached_path = f"/api/tickets/{attached.json()['id']}"
        listed, = admin.get('/api/tickets').json()
        self.assertTrue(listed['has_screenshot'])
        self.assertNotIn('screenshot', listed)
        self.assertEqual(browser().get(attached_path + '/screenshot').status_code, 401)
        screenshot = admin.get(attached_path + '/screenshot')
        self.assertEqual(screenshot.headers['content-type'], 'image/png')
        self.assertEqual(screenshot.content, img.getvalue())
        invalid = base64.b64encode(b'<svg xmlns="http://www.w3.org/2000/svg"/>').decode()
        self.assertEqual(member.post('/api/tickets', json={**report, 'screenshot':invalid}).status_code, 422)
        oversize = base64.b64encode(b'x' * (ticket_service.MAX_TICKET_IMAGE + 1)).decode()
        self.assertEqual(member.post('/api/tickets', json={**report, 'screenshot':oversize}).status_code, 413)
        self.assertEqual(admin.delete(attached_path).status_code, 200)
        self.assertEqual(admin.get(attached_path + '/screenshot').status_code, 404)
        template = member.post('/api/templates', json={
            'vendor':'업체','name':'샘플','layout':{'width':90,'height':52,'font_size':9}
        }).json()
        path = f"/api/templates/{template['id']}"
        self.assertEqual(admin.get('/api/templates').json(), [])
        self.assertEqual(admin.get('/api/workspace').json()['rows'], [])
        self.assertEqual(admin.put('/api/workspace',json={'revision':0,'rows':[{'sku':'A','name':'개인 상품'}]}).status_code,200)
        self.assertEqual(member.get('/api/workspace').json()['rows'], [])
        template_file = admin.post('/api/order-forecast/template', data={'sku': 'A'})
        self.assertEqual(template_file.status_code, 200)
        book = load_workbook(io.BytesIO(template_file.content))
        self.assertEqual(book.sheetnames, ['발주 실적', '작성 예시'])
        self.assertEqual(book.active.max_row, 5)
        for i in range(2, 6):
            self.assertEqual(book.active.cell(i, 2).value, 'A')
            self.assertIsNone(book.active.cell(i, 3).value)
            book.active.cell(i, 3).value = 20
        filled = io.BytesIO()
        book.save(filled)
        uploaded = admin.post('/api/order-forecast', files={'file': ('orders.xlsx', filled.getvalue())})
        self.assertEqual(uploaded.status_code, 200, uploaded.text)
        prediction, = uploaded.json()['results']
        self.assertEqual((prediction['weeks'], prediction['quantity']), (4, 20))
        weeks = ['2026-01-05','2026-01-12','2026-01-19','2026-01-26','2026-02-02','2026-02-09','2026-02-16','2026-02-23']
        history = '주차 시작일,SKU,발주량\n' + '\n'.join(f'{week},A,{10*i}' for i, week in enumerate(weeks))
        files = {'file': ('orders.csv', history.encode(), 'text/csv')}
        self.assertEqual(member.post('/api/order-forecast', files=files).status_code, 400)
        result = admin.post('/api/order-forecast', files=files)
        self.assertEqual(result.status_code, 200, result.text)
        self.assertEqual(result.json()['week'], '2026-03-02')
        item, = result.json()['results']
        self.assertEqual((item['sku'], item['weeks'], item['method'], item['quantity'], item['mae']), ('A', 8, 'trend', 80, 0.0))
        self.assertEqual(item['history'][-1], {'week':'2026-02-23', 'quantity':70})
        self.assertEqual(member.post('/api/order-forecast', data={'sample_sku':'A'}).status_code, 400)
        demo = admin.post('/api/order-forecast', data={'sample_sku':'A'})
        self.assertEqual(demo.status_code, 200, demo.text)
        sample, = demo.json()['results']
        self.assertEqual((sample['sku'], sample['weeks'], sample['method']), ('A', 24, 'factors'))
        duplicate = history + '\n2026-02-23,A,70'
        self.assertEqual(admin.post('/api/order-forecast', files={'file': ('orders.csv', duplicate.encode())}).status_code, 400)
        uploaded=admin.post('/api/import?revision=1',files={'file':('sample.pdf',samples.sample_pdf(),'application/pdf')})
        self.assertEqual(uploaded.status_code,200,uploaded.text)
        self.assertEqual(admin.get('/api/source.pdf?index=0').status_code,200)
        self.assertEqual(member.get('/api/source.pdf?index=0').status_code,404)
        self.assertEqual(db.sql("SELECT count(*) FROM label_workspace WHERE source_pdf IS NOT NULL;"), '0')
        revision = uploaded.json()['revision']
        for endpoint, extra in [('preview', {'index':0}), ('preflight', {'indices':[0]}), ('render', {'index':0})]:
            self.assertEqual(admin.post('/api/'+endpoint, json={'revision':revision-1,**extra}).status_code, 409)
            response=admin.post('/api/'+endpoint, json={'revision':revision,**extra})
            self.assertEqual(response.status_code, 200, response.text if response.status_code != 200 else endpoint)
        self.assertEqual(admin.delete(path+'?revision=0').status_code, 409)
        self.assertEqual(admin.post(path+'/share').status_code, 404)
        with ThreadPoolExecutor(max_workers=2) as requests:
            first, repeated = requests.map(member.post, [path+'/share', path+'/share'])
        self.assertEqual((first.status_code, repeated.status_code), (200, 200))
        share = first.json()
        self.assertEqual(repeated.json(), share)
        listed, = admin.get('/api/shares').json()
        self.assertEqual(listed['name'], '샘플')
        copy = admin.post(f"/api/shares/{share['id']}/import").json()
        self.assertNotEqual(copy['id'],template['id'])
        self.assertEqual(copy['layout'],template['layout'])
        self.assertEqual(admin.delete(f"/api/shares/{share['id']}").status_code,404)
        self.assertEqual(member.delete(f"/api/shares/{share['id']}").status_code,200)
        expiring=member.post(path+'/share').json()
        self.assertNotEqual(expiring['id'], share['id'])
        db.sql(f"UPDATE label_template_shares SET expires_at=now()-interval '1 second' WHERE id={expiring['id']};")
        self.assertNotEqual(member.post(path+'/share').json()['id'], expiring['id'])
        self.assertEqual(admin.post(f"/api/shares/{expiring['id']}/import").status_code,404)
        self.assertEqual(admin.post(f"/api/shares/{share['id']}/import").status_code,404)
        self.assertEqual(member.delete(path+'?revision=0').status_code,200)
        self.assertEqual(admin.get('/api/trash').json(),[])
        self.assertEqual(member.get('/api/trash').json()[0]['name'],'샘플')
        self.assertEqual(admin.post(path+'/restore?revision=1').status_code,409)
        self.assertEqual(member.post(path+'/restore?revision=1').status_code,200)
        self.assertEqual(member.get('/api/templates').json()[0]['revision'],2)
        self.assertEqual(admin.get('/api/templates').json()[0]['id'],copy['id'])
        events = member.get('/api/activity?user_id=1').json()
        self.assertTrue(all(event['username']=='editor' for event in events))
        self.assertEqual(admin.patch(f'/api/users/{uid}', json={'active':False}).status_code, 200)
        self.assertEqual(member.get('/api/workspace').status_code, 401)
        self.assertEqual(member.post('/api/login', json=user).status_code, 401)
        self.assertEqual(admin.patch(f'/api/users/{uid}', json={'active':True}).status_code, 200)
        self.assertEqual(member.get('/api/workspace').status_code, 401)
        self.assertEqual(member.post('/api/login', json=user).status_code, 200)
        self.assertEqual(member.post('/api/logout').status_code, 204)
        self.assertEqual(member.get('/api/workspace').status_code, 401)
        self.assertEqual(member.get('/api/events').status_code, 401)
        self.assertEqual(member.post('/api/login', json=user).status_code, 200)
        self.assertEqual(member.get('/api/events').status_code, 403)
        for url in ('/admin', '/api/admin/usage'):
            self.assertEqual(member.get(url).status_code, 403, url)
        self.assertEqual(browser().get('/admin', follow_redirects=False).status_code, 303)
        self.assertEqual(browser().get('/api/admin/usage').status_code, 401)
        self.assertIn('<div id="root">', admin.get('/admin').text)
        self.assertEqual(admin.get('/api/admin/usage?days=5').status_code, 422)
        usage = admin.get('/api/admin/usage?days=7')
        self.assertEqual(usage.status_code, 200, usage.text)
        usage = usage.json()
        self.assertEqual(len(usage['daily']), 7)
        self.assertEqual(sum(row['calls'] for row in usage['account_days']), usage['calls'])
        self.assertEqual(sum(row['week'] for row in usage['recent_mix']), usage['calls'])
        self.assertTrue(all(row['month'] >= row['week'] for row in usage['recent_mix']))
        self.assertEqual(usage['calls'], sum(row['calls'] for row in usage['features']))
        self.assertEqual(usage['failed'], sum(row['failed'] for row in usage['daily']))
        self.assertEqual(usage['labels'], int(db.sql("SELECT sum((details->>'labels')::int) FROM label_history WHERE kind='print';")))
        self.assertFalse({'login','logout','setup'} & {row['event'] for row in usage['features']})
        self.assertTrue(any(row['username']=='editor' for row in usage['users']))
        self.assertTrue(any(row['event']=='pdf_preflight' for row in usage['features']))
        self.assertEqual(sum(row['pdfs'] for row in usage['users']), 1)
        self.assertTrue(any(row['imports'] for row in usage['users']))
        self.assertEqual(member.get(f'/api/admin/usage?user_id={uid}').status_code, 403)
        scoped_response = admin.get(f'/api/admin/usage?days=7&user_id={uid}')
        self.assertEqual(scoped_response.status_code, 200, scoped_response.text)
        scoped = scoped_response.json()
        self.assertEqual(len(scoped['daily']), 7)
        self.assertEqual(scoped['labels'], 0)
        self.assertTrue(all(row['user_id']==uid for row in scoped['account_days']))
        self.assertEqual(sum(row['week'] for row in scoped['recent_mix']), scoped['calls'])
        self.assertEqual(scoped['calls'], next(row['calls'] for row in usage['users'] if row['id']==uid))
        self.assertTrue(scoped['recent'])
        self.assertTrue(all(row['username']=='editor' for row in scoped['recent']))
        self.assertEqual(scoped['accounts'], usage['accounts'])
        self.assertEqual(scoped['users'], usage['users'])

        self.assertEqual(sum(row['labels'] for row in usage['template_usage']), usage['labels'])
        self.assertEqual(usage['untracked_labels'], 0)
        self.assertEqual(sum(row['calls'] for row in scoped['hourly']), scoped['calls'])
        self.assertTrue(all(row['username']=='editor' for row in scoped['errors']))
        db.sql(f"""INSERT INTO label_events(recorded_at,user_id,event,target,status,duration_ms) VALUES
            (now()-interval '8 days',{uid},'pdf_create','/api/render',200,100),
            (now(),{uid},'api_error','/api/test',503,789);""")
        metrics = admin.get(f'/api/admin/usage?days=7&user_id={uid}').json()
        self.assertEqual(metrics['last_hour']['server_errors'],1)
        self.assertEqual(metrics['last_24h']['server_errors'],1)
        self.assertEqual({row['id'] for row in metrics['checks']}, {'db', 'ocr_model', 'pdf_font'})
        self.assertIsInstance(metrics['db_latency_ms'], int)
        self.assertTrue(metrics['last_server_error'])
        self.assertEqual(sum(row['server_errors'] for row in metrics['daily']), 1)
        self.assertIsNone(metrics['last_pdf'])
        self.assertTrue(usage['last_pdf'])
        health = browser().get('/api/health')
        self.assertEqual(health.status_code, 200)
        self.assertEqual(health.json()['status'], 'ok')
        self.assertEqual(health.json()['db'], 'ok')
        self.assertTrue(all(item['ok'] for item in health.json()['checks']))
        self.assertTrue(health.headers.get('x-request-id'))
        empty = admin.get('/api/admin/usage?days=7&user_id=99999999').json()
        self.assertEqual((empty['p95'],empty['hourly'],empty['errors'],empty['error_summary'],empty['calls']), (None,[],[],[],0))
        self.assertEqual(empty['last_hour']['server_errors'], 1)
        self.assertEqual(metrics['previous']['calls'], 1)
        self.assertEqual(metrics['errors'][0]['status'], 503)
        self.assertEqual(metrics['errors'][0]['target'], '/api/test')
        self.assertTrue(any(row['target']=='/api/test' and row['status']==503 and row['count']==1 for row in metrics['error_summary']))
        error = next(row for row in metrics['features'] if row['event']=='api_error')
        self.assertEqual((error['target'],error['p95'],error['server_errors']), ('/api/test',789,1))
        bad_login = member.post('/api/login', json={**user,'password':owner['password']})
        self.assertEqual(bad_login.status_code, 401)
        login_req_id = bad_login.headers['x-request-id']
        self.assertIsNone(admin.get('/api/admin/usage?days=90').json()['previous'])
        db.sql(f"""INSERT INTO label_history(kind,recorded_at,actor_id,details)
            VALUES ('print',now()-interval '180 days',{uid},'{{"labels":7}}'),
                   ('print',now()-interval '400 days',{uid},'{{"labels":9}}');""")
        week = admin.get(f'/api/admin/usage?days=7&user_id={uid}').json()
        quarter = admin.get(f'/api/admin/usage?days=90&user_id={uid}').json()
        self.assertEqual(week['label_calendar'], quarter['label_calendar'])
        self.assertIn(len(week['label_calendar']), (365,366))
        self.assertEqual(week['label_calendar'][-1]['day'], week['range_end'])
        self.assertEqual(sum(row['labels'] for row in week['label_calendar']), 7)
        self.assertEqual(week['labels'], 0)
        self.assertFalse(any(row['labels'] for row in empty['label_calendar']))

        db.sql("INSERT INTO label_events(recorded_at,event,target) VALUES (now()-interval '91 days','login','/api/login');")
        self.assertEqual(member.post('/api/events', json={'screen':'review'}).status_code, 405)
        self.assertEqual(member.post('/api/logout').status_code, 204)
        events = admin.get('/api/events').json()
        self.assertTrue(any(e['event']=='login' and e['status']==401 and e['error_code']=='unauthorized' and e['error_detail'] and e['request_id']==login_req_id and e['method']=='POST' for e in events))
        self.assertTrue(any(e['event']=='csrf_blocked' and e['status']==403 and e['error_code']=='forbidden' for e in events))
        self.assertTrue(any(e['event']=='account_mismatch' and e['status']==409 and e['error_code']=='conflict' for e in events))
        self.assertTrue(any(e['event']=='login' and e['status']==200 and e['user_id']==uid for e in events))
        self.assertTrue(any(e['event']=='logout' and e['user_id']==uid for e in events))
        self.assertFalse(any(e['event']=='screen_view' for e in events))
        self.assertEqual(db.sql("SELECT count(*) FROM label_events WHERE recorded_at < now()-interval '90 days';"), '0')
        self.assertTrue(all(e['duration_ms'] is not None for e in events if e['event']=='login'))

        applicant, other = browser(), browser()
        signup = dict(username='applicant', password=secrets.token_urlsafe(16))
        self.assertEqual(applicant.post('/api/register', json=signup).status_code, 204)
        self.assertEqual(applicant.post('/api/login', json=signup).status_code, 403)
        pending = next(u for u in admin.get('/api/users').json() if u['username'] == 'applicant')
        self.assertTrue(pending['pending_approval'])
        self.assertEqual(admin.patch(f"/api/users/{pending['id']}", json={'active': True}).status_code, 200)
        for client in (applicant, other):
            self.assertEqual(client.post('/api/login', json=signup).status_code, 200)
        new_password = secrets.token_urlsafe(16)
        self.assertEqual(applicant.post('/api/account/password', json={
            'current_password': signup['password'], 'new_password': new_password,
        }).status_code, 204)
        self.assertEqual(applicant.get('/api/workspace').status_code, 200)
        self.assertEqual(other.get('/api/workspace').status_code, 401)
        self.assertEqual(other.post('/api/login', json=signup).status_code, 401)
        self.assertEqual(other.post('/api/login', json={**signup, 'password': new_password}).status_code, 200)

    def test_bootstrap_admin_and_remote_setup(self):
        schema = 'test_bootstrap_' + secrets.token_hex(8)
        db.sql(f'CREATE SCHEMA {schema};')
        self.addCleanup(db.sql, f'DROP SCHEMA {schema} CASCADE;')
        owner = dict(username='vm_admin', password=secrets.token_urlsafe(16))
        with patch.dict(os.environ, {'PGOPTIONS': f'-c search_path={schema}'}):
            db_schema.init_db()
            remote = TestClient(main.app, base_url='http://labels.internal', client=('10.0.0.5', 4000))
            with patch.dict(os.environ, {'LABEL_ALLOW_REMOTE_SETUP': 'false'}):
                self.assertEqual(remote.post('/api/setup', json=owner).status_code, 403)
            with patch.dict(os.environ, {'LABEL_INIT_ADMIN_USER': owner['username'], 'LABEL_INIT_ADMIN_PASSWORD': owner['password']}):
                main.bootstrap_initial_admin()
                main.bootstrap_initial_admin()
            self.assertEqual(db.sql('SELECT count(*) FROM label_users WHERE is_admin;'), '1')
            self.assertEqual(remote.post('/api/login', json=owner).status_code, 200)
            with patch.dict(os.environ, {'LABEL_ALLOW_REMOTE_SETUP': 'true'}):
                self.assertEqual(remote.post('/api/setup', json=owner).status_code, 409)
