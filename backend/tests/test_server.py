import unittest
from unittest.mock import patch

import fitz
from fastapi import HTTPException
from app.api.routes import imports as imports_api
from app.api.routes import printing as printing_api
from app.api.routes import templates as templates_api
from app.core.encoding import encoded
from app.core.vendor import font_path
from app.db import database as db
from app.schemas.layout import Layout, Template, TemplatePreview, TemplateUpdate
from app.schemas.workspace import PreflightJob, PreviewJob, PrintJob, RenderJob
from app.services import excel_import, label_render, product_import, products, samples, template_import
from app.services import ocr as label_ocr
from app.services import workspace as workspace_service


class PipelineTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = samples.sample_pdf()

    def test_label_ocr_uses_verified_v6_detector(self):
        self.assertEqual(label_ocr.detector_model().name, 'PP-OCRv6_det_small.onnx')
        self.assertEqual(label_ocr.recognizer_model().name, 'korean_PP-OCRv5_rec_mobile.onnx')
        image = object()

        class EmptyResult:
            boxes = None

        with patch.object(label_ocr, 'get_engine', return_value=lambda _img: EmptyResult()) as get_engine:
            self.assertEqual(label_ocr.recognize_image(image), ([], 0))
        get_engine.assert_called_once()

    def test_font_path_env_override_and_fallback(self):
        self.assertTrue(font_path().is_file())
        with patch.dict('os.environ', {'KOREAN_FONT': str(font_path())}):
            self.assertEqual(font_path().name, 'NanumGothic.ttf')

    def test_extract_sample_with_images(self):
        rows, modes = product_import.extract_pdf(self.data)
        self.assertEqual(len(rows), 6)
        self.assertEqual(modes, ['텍스트'] * 6)
        self.assertEqual(rows[0]['sku'], 'GD-2601-KR')
        self.assertTrue(all(r['image'].startswith('data:image/png;base64,') for r in rows))
        self.assertEqual(rows[3]['age'], '')

    def test_scanned_page_uses_ocr(self):
        original = fitz.open(stream=self.data, filetype='pdf')
        pix = original[0].get_pixmap()
        scanned = fitz.open()
        page = scanned.new_page()
        page.insert_image(page.rect, stream=pix.tobytes('png'))
        with patch.object(product_import, 'recognize_image', return_value=([{'text': 'sku: TEST-1'}, {'text': 'name: 시험'}], 0)):
            rows, modes = product_import.extract_pdf(scanned.tobytes())
        self.assertEqual(modes, ['OCR'])
        self.assertEqual(rows[0]['name'], '시험')
        self.assertEqual(rows[0]['image'], '')
        scanned.close()
        original.close()

    def test_pdf_and_overflow(self):
        rows, _ = product_import.extract_pdf(self.data)
        rows = rows[:1]
        rows[0]['invoice_qty'] = rows[0]['label_qty'] = '2'
        pdf = label_render.output_pdf(PrintJob(revision=0, rows=rows))
        with fitz.open(stream=pdf, filetype='pdf') as doc:
            self.assertEqual(len(doc), 1)
            self.assertEqual(doc[0].get_text().count('GD-2601-KR'), 2)
        rows[0]['caution'] = '아주 긴 주의 문구 ' * 30
        rows[0]['layout'] = {'width': 40, 'height': 25, 'font_size': 18}
        with self.assertRaises(HTTPException) as caught:
            label_render.output_pdf(PrintJob(revision=0, rows=rows))
        self.assertIn('들어가지 않습니다', caught.exception.detail)

    def test_non_ascii_digits_are_reported_as_invalid(self):
        rows, _ = product_import.extract_pdf(self.data)
        row = {**rows[0], 'invoice_qty':'²', 'label_qty':'²'}
        with self.assertRaises(HTTPException) as caught:
            label_render.validate_print(PrintJob(revision=0, rows=[row]))
        self.assertEqual(caught.exception.status_code, 400)

    def test_each_product_uses_own_layout_on_separate_pages(self):
        rows, _ = product_import.extract_pdf(self.data)
        rows = rows[:2]
        for row in rows:
            row['invoice_qty'] = row['label_qty'] = '1'
        rows[0]['layout'] = {'width': 90, 'height': 52, 'font_size': 8}
        rows[1]['layout'] = {'width': 120, 'height': 70, 'font_size': 10}
        pdf = label_render.output_pdf(PrintJob(revision=0, rows=rows))
        with fitz.open(stream=pdf, filetype='pdf') as doc:
            self.assertEqual(len(doc), 2)
            rects = [page.get_drawings()[0]['rect'] for page in doc]
            self.assertAlmostEqual(rects[0].width * 25.4 / 72, 90, places=1)
            self.assertAlmostEqual(rects[1].width * 25.4 / 72, 120, places=1)
            self.assertAlmostEqual(rects[1].height * 25.4 / 72, 70, places=1)
            self.assertIn('GD-2602-KR', doc[1].get_text())

    def test_invalid_layout_is_rejected(self):
        rows, _ = product_import.extract_pdf(self.data)
        rows[0]['layout'] = {'width': 500, 'height': 52, 'font_size': 9}
        with self.assertRaises(HTTPException):
            products.check_rows(rows)

    def test_preview_uses_saved_data_and_prints_one_label(self):
        rows, _ = product_import.extract_pdf(self.data)
        rows = rows[:1]
        rows[0]['name'] = '변경된 상품'
        rows[0]['invoice_qty'] = '100'
        rows[0]['label_qty'] = '99'
        settings = {'width': 90, 'height': 52, 'font_size': 9}
        job = PreviewJob(revision=3, rows=rows, settings=settings, index=0)
        with patch.object(db, 'sql'), patch.object(workspace_service, 'current_workspace', return_value={'revision': 3, 'rows': rows, 'settings': settings}):
            result = printing_api.preview_pdf(job)
        with fitz.open(stream=result.body, filetype='pdf') as doc:
            self.assertEqual(doc[0].get_text().count('GD-2601-KR'), 1)
            self.assertIn('변경된 상품', doc[0].get_text().replace('\u00a0', ' '))
        with patch.object(db, 'sql'), patch.object(workspace_service, 'current_workspace', return_value={'revision': 4, 'rows': rows, 'settings': settings}):
            with self.assertRaises(HTTPException) as caught:
                printing_api.preview_pdf(job)
            self.assertEqual(caught.exception.status_code, 409)

    def test_template_validation_and_conflict(self):
        layout = {'width': 90, 'height': 52, 'font_size': 9}
        with self.assertRaises(HTTPException):
            templates_api.template_values(Template(vendor=' ', name='라벨', layout=layout))
        template = TemplateUpdate(vendor="업체 '1'", name='기본 라벨', layout=layout, revision=2)
        with patch.object(db, 'sql', return_value='') as query:
            with self.assertRaises(HTTPException) as caught:
                templates_api.update_template(5, template)
        self.assertEqual(caught.exception.status_code, 409)
        self.assertIn('WHERE id=5 AND user_id=', query.call_args.args[0])
        self.assertIn('AND revision=2', query.call_args.args[0])
        self.assertNotIn("업체 '1'", query.call_args.args[0])

    def test_template_elements_control_pdf_content_and_position(self):
        rows, _ = product_import.extract_pdf(self.data)
        rows = rows[:1]
        rows[0]['invoice_qty'] = rows[0]['label_qty'] = '1'
        rows[0]['label_copy'] = '열원에서 멀리 보관'
        rows[0]['layout'] = {'width': 90, 'height': 52, 'font_size': 9, 'elements': [
            {'key': 'name', 'label': '제품: ', 'x': 4, 'y': 4, 'width': 80, 'height': 8},
            {'key': 'static', 'text': '전용 안내 문구', 'x': 4, 'y': 20, 'width': 80, 'height': 8, 'align': 'left'},
            {'key': 'label_copy', 'x': 4, 'y': 30, 'width': 80, 'height': 8},
        ]}
        pdf = label_render.output_pdf(PrintJob(revision=0, rows=rows))
        with fitz.open(stream=pdf, filetype='pdf') as doc:
            text = doc[0].get_text().replace('\u00a0', ' ')
            self.assertIn('제품: 윈터', text)
            self.assertIn('전용 안내 문구', text)
            self.assertIn('열원에서 멀리 보관', text)
            self.assertNotIn(rows[0]['origin'], text)
            blocks = doc[0].get_text('blocks')
            self.assertGreater(blocks[1][1], blocks[0][1])

    def test_overlapping_or_outside_template_elements_rejected(self):
        base = {'key': 'name', 'x': 4, 'y': 4, 'width': 40, 'height': 8}
        with self.assertRaises(ValueError):
            Layout(width=90, height=52, font_size=9, elements=[base, {**base, 'key': 'sku', 'y': 10}])
        with self.assertRaises(ValueError):
            Layout(width=40, height=25, font_size=9, elements=[base])

    def test_render_single_product_by_index(self):
        rows, _ = product_import.extract_pdf(self.data)
        rows = rows[:2]
        for row in rows: row['age'] = row['age'] or '14세 이상'; row['invoice_qty'] = row['label_qty'] = '1'
        settings = Layout(width=90, height=52, font_size=9)
        current = {'revision': 3, 'rows': rows, 'settings': settings.model_dump(exclude_none=True)}
        with patch.object(db, 'sql'), patch.object(workspace_service, 'current_workspace', return_value=current):
            response = printing_api.render_pdf(RenderJob(revision=3, rows=rows, settings=settings, index=1))
            with fitz.open(stream=response.body, filetype='pdf') as doc:
                text = doc[0].get_text()
                self.assertIn(rows[1]['sku'], text)
                self.assertNotIn(rows[0]['sku'], text)
            with self.assertRaises(HTTPException):
                printing_api.render_pdf(RenderJob(revision=3, rows=rows, settings=settings, index=2))

    def test_selected_preflight(self):
        rows, _ = product_import.extract_pdf(self.data)
        rows = rows[:2]
        rows[0].update(kc_required='예', kc='KC123', label_qty='1', invoice_qty='1')
        rows[1]['origin'] = ''
        job = PreflightJob(revision=3, rows=rows, indices=[0])
        current = dict(revision=3, rows=rows, settings={'width':90,'height':52,'font_size':9})
        with patch.object(db, 'sql'), patch.object(workspace_service, 'current_workspace', return_value=current):
            self.assertEqual(printing_api.preflight(job), {'errors': [], 'count': 1})
            rows[0]['layout'] = dict(width=90,height=52,font_size=9,elements=[
                dict(key='name',x=2,y=2,width=80,height=14)])
            job.rows = rows
            self.assertIn('KC 번호',printing_api.preflight(job)['errors'][0])
            with self.assertRaises(HTTPException):
                printing_api.render_pdf(RenderJob(revision=3, rows=rows, index=0))
            rows[0]['kc_required']='아니요'
            rows[0]['name']='상품'*200
            self.assertIn('들어가지',printing_api.preflight(job)['errors'][0])
            for indices in ([-1],[0,0],[0,1]):
                job.indices=indices
                with self.assertRaises(HTTPException):
                    printing_api.preflight(job)

    def test_grid_merged_cells_render_to_pdf(self):
        rows, _ = product_import.extract_pdf(self.data)
        rows = rows[:1]
        rows[0]['invoice_qty'] = rows[0]['label_qty'] = '1'
        rows[0]['layout'] = {'width': 90, 'height': 52, 'font_size': 8, 'grid': {
            'rows': [16, 18, 18], 'cols': [30, 30, 30], 'cells': [
                {'row': 0, 'col': 0, 'col_span': 3, 'key': 'name'},
                {'row': 1, 'col': 0, 'key': 'origin'},
                {'row': 1, 'col': 1, 'key': 'age'},
                {'row': 1, 'col': 2, 'key': 'price_krw'},
                {'row': 2, 'col': 0, 'col_span': 3, 'key': 'static', 'text': '확인 문구'},
            ]}}
        pdf = label_render.output_pdf(PrintJob(revision=0, rows=rows))
        with fitz.open(stream=pdf, filetype='pdf') as doc:
            text=doc[0].get_text().replace('\u00a0',' ')
            self.assertIn('윈터 베어', text)
            self.assertIn('확인 문구', text)
            self.assertEqual(len(doc[0].get_drawings()),6)

    def test_narrow_grid_row_respects_printable_area(self):
        layout=Layout(width=40, height=25, font_size=1, grid={
            'rows':[1,24], 'cols':[40], 'cells':[
                {'row':0,'col':0,'key':'static','text':'A'},
                {'row':1,'col':0,'key':'empty'}]})
        with fitz.open() as doc:
            page=doc.new_page()
            page.insert_font(fontname='korean',fontfile=str(font_path()))
            label_render.draw_label(page,fitz.Rect(0,0,40*label_render.MM,25*label_render.MM),layout,{})
            self.assertIn('A',page.get_text())
            with self.assertRaises(HTTPException):
                label_render.draw_label(page,page.rect,layout.model_copy(update={'font_size':9}),{})

    def test_grid_accepts_one_point_and_cell_overrides(self):
        rows, _ = product_import.extract_pdf(self.data)
        rows = rows[:1]
        rows[0]['invoice_qty'] = rows[0]['label_qty'] = '1'
        rows[0]['layout'] = {'width': 40, 'height': 25, 'font_size': 1, 'grid': {
            'rows': [25], 'cols': [20, 20], 'cells': [
                {'row': 0, 'col': 0, 'key': 'name', 'font_size': 2},
                {'row': 0, 'col': 1, 'key': 'sku', 'font_size': 1}]}}
        pdf=label_render.output_pdf(PrintJob(revision=0, rows=rows))
        with fitz.open(stream=pdf, filetype='pdf') as doc:
            spans=[span for block in doc[0].get_text('dict')['blocks'] if 'lines' in block for line in block['lines'] for span in line['spans']]
            self.assertEqual([round(span['size']) for span in spans],[2,1])

    def test_grid_rejects_overlap_missing_and_wrong_dimensions(self):
        grid={'rows':[10,10], 'cols':[20,20], 'cells':[
            {'row':0,'col':0,'row_span':2,'col_span':2,'key':'name'},
            {'row':1,'col':1,'key':'sku'}]}
        with self.assertRaises(ValueError):
            Layout(width=40,height=25,font_size=8,grid=grid)
        grid['cells']=grid['cells'][:1]
        with self.assertRaises(ValueError):
            Layout(width=40,height=25,font_size=8,grid=grid)
        grid['cells']=[{'row':0,'col':0,'key':'name'}]
        with self.assertRaises(ValueError):
            Layout(width=40,height=25,font_size=8,grid=grid)

    def test_small_label_import_and_preview_keep_page_size(self):
        with fitz.open() as doc:
            page=doc.new_page(width=20*label_render.MM,height=10*label_render.MM)
            page.insert_text((3,10),'ABC123',fontsize=6)
            draft=template_import.analyze(doc.tobytes(),'small.pdf',templates_api.recognize_image)
        layout=Layout(**draft['template']['layout'])
        self.assertEqual((layout.width,layout.height),(20,10))
        preview=label_render.template_preview(TemplatePreview(layout=layout,row={'sku':'ABC123'}))
        self.assertEqual((preview['columns'],preview['lines']),(8,21))
        for invalid in [0,-1]:
            with self.assertRaises(ValueError):
                Layout(width=invalid,height=10,font_size=6)

    def test_template_preview_marks_overflow_without_saving(self):
        layout = Layout(width=40, height=25, font_size=9, grid={
            'rows': [12.5, 12.5], 'cols': [20, 20], 'cells': [
                {'row': 0, 'col': 0, 'col_span': 2, 'key': 'name'},
                {'row': 1, 'col': 0, 'key': 'caution', 'font_size': 18},
                {'row': 1, 'col': 1, 'key': 'kc'}]})
        row = dict(zip(products.KEYS, products.SAMPLES[0]))
        with patch.object(db, 'sql', side_effect=AssertionError('preview must not touch the database')):
            result = label_render.template_preview(TemplatePreview(layout=layout, row=row))
        self.assertTrue(result['image'].startswith('data:image/png;base64,'))
        self.assertEqual(result['warnings'], [{'kind': 'cell', 'index': 1, 'message': '2행 1열에 글자가 들어가지 않습니다.'}])
        self.assertEqual((result['columns'], result['lines']), (4, 10))
        sheet = label_render.template_preview(TemplatePreview(layout=layout, row={**row, 'kc_required': '예'}, view='sheet', format='pdf'))
        with fitz.open(stream=sheet.body, filetype='pdf') as doc:
            self.assertEqual(doc[0].get_text().count('윈터'), 40)
        layout.grid.cells[2].key = 'sku'
        warnings = label_render.template_preview(TemplatePreview(layout=layout, row={**row, 'kc_required': '예'}))['warnings']
        self.assertEqual(warnings[-1]['kind'], 'layout')
        with self.assertRaises(HTTPException):
            label_render.template_preview(TemplatePreview(layout=layout, row={'name': 'x' * 501}))

    def test_mismatch_blocks_pdf(self):
        rows, _ = product_import.extract_pdf(self.data)
        with self.assertRaises(HTTPException):
            label_render.output_pdf(PrintJob(revision=0, rows=rows))


class FakeUpload:
    def __init__(self, filename, data):
        self.filename, self.data = filename, data

    async def read(self, limit):
        return self.data[:limit]


class BatchImportTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        sql_patch = patch.object(db, 'sql', return_value='1')
        self.sql = sql_patch.start()
        self.addCleanup(sql_patch.stop)

    async def test_multiple_files_keep_provenance_and_share_atomic_update(self):
        files=[FakeUpload('first.pdf',b'first'),FakeUpload('second.pdf',b'second')]
        with patch.object(product_import, 'extract_pdf',side_effect=[([{'sku':'A'}],['텍스트']),([{'sku':'B'}],['OCR'])]), patch.object(db, 'sql',return_value='4') as query:
            result=await product_import.import_files(files,3)
        self.assertEqual([(r['source_index'],r['source_page']) for r in result['rows']],[(0,1),(1,1)])
        self.assertEqual([source['name'] for source in result['sources']],['first.pdf','second.pdf'])
        statement=query.call_args.args[0]
        self.assertIn('BEGIN;',statement)
        self.assertIn('revision=3',statement)
        self.assertIn('WHERE EXISTS (SELECT 1 FROM changed_revision)',statement)
        self.assertIn('COMMIT;',statement)

    async def test_import_runs_extraction_and_sql_off_event_loop(self):
        from threading import get_ident
        event_thread = get_ident()
        threads = []

        def extract(*_):
            threads.append(get_ident())
            return [{'sku':'A'}], ['텍스트']

        def save(_query):
            threads.append(get_ident())
            return '4'

        with patch.object(product_import, 'extract_pdf', side_effect=extract), patch.object(db, 'sql', side_effect=save):
            await product_import.import_files([FakeUpload('first.pdf', b'first')], 3)
        self.assertEqual(len(threads), 2)
        self.assertNotIn(event_thread, threads)

    def test_xlsx_uncompressed_limit(self):
        from io import BytesIO
        from zipfile import ZipFile
        data=BytesIO()
        with ZipFile(data, 'w') as book:
            book.writestr('xl/worksheets/sheet1.xml', 'cells')
        with self.assertRaisesRegex(excel_import.ExcelError, '압축 해제'):
            excel_import.check_xlsx_size(data.getvalue(), 4, '상품 마스터 엑셀')

    async def test_invalid_file_does_not_replace_existing_work(self):
        files=[FakeUpload('first.pdf',b'first'),FakeUpload('broken.pdf',b'broken')]
        with patch.object(product_import, 'extract_pdf',side_effect=[([{'sku':'A'}],['텍스트']),HTTPException(400,'PDF 오류')]), patch.object(db, 'sql') as query:
            with self.assertRaises(HTTPException) as caught:
                await product_import.import_files(files,3)
        self.assertIn('broken.pdf',caught.exception.detail)
        query.assert_not_called()

    async def test_stale_revision_is_reported(self):
        files=[FakeUpload('first.pdf',b'first')]
        with patch.object(product_import, 'extract_pdf',return_value=([{'sku':'A'}],['텍스트'])), patch.object(db, 'sql',return_value=''):
            with self.assertRaises(HTTPException) as caught:
                await product_import.import_files(files,3)
        self.assertEqual(caught.exception.status_code,409)


    async def test_design_file_archives_source_without_creating_template(self):
        data = template_import.sample_design('grid')
        result = await templates_api.template_import_file(FakeUpload('vendor-label.ai', data))
        statement = self.sql.call_args.args[0]
        self.assertIn("VALUES ('design_import'", statement)
        self.assertIn(encoded(data), statement)
        self.assertNotIn('INSERT INTO label_templates', statement)
        layout = result['template']['layout']
        self.assertEqual(result['mode'], 'grid')
        self.assertEqual((layout['width'], layout['height']), (90.0, 52.0))
        self.assertEqual(layout['grid']['rows'], [12.0, 10.0, 10.0, 10.0, 10.0])
        cells = {(c['row'], c['col']): c for c in layout['grid']['cells']}
        self.assertEqual((cells[0, 0]['key'], cells[0, 0]['col_span']), ('name', 2))
        self.assertEqual((cells[1, 0]['key'], cells[1, 0]['label']), ('origin', '원산지: '))
        self.assertEqual(cells[2, 1]['align'], 'right')
        self.assertEqual((cells[4, 1]['key'], cells[4, 1]['text']), ('static', '제조: 굿즈컴퍼니'))
        self.assertEqual(result['template']['vendor'], '굿즈컴퍼니')
        self.assertEqual(result['file']['kind'], 'ai')
        self.assertTrue(result['llm']['simulated'])
        self.assertEqual(len(result['llm']['request']['input']), 8)
        self.assertEqual([s['title'] for s in result['steps']][-1], '인쇄 검사')
        self.assertTrue(result['preview'].startswith('data:image/png;base64,'))

    async def test_free_and_scanned_designs(self):
        result = await templates_api.template_import_file(FakeUpload('free.pdf', template_import.sample_design('free')))
        self.assertEqual(result['mode'], 'free')
        keys = [e['key'] for e in result['template']['layout']['elements']]
        self.assertEqual(sorted(keys), sorted(['name', 'spec', 'price_krw', 'origin', 'age', 'caution', 'sku', 'static']))
        Layout.model_validate(result['template']['layout'])
        lines = [{'text': '윈터 베어 아크릴 키링', 'image_bbox': [20, 20, 500, 90]}, {'text': '원산지: 대한민국', 'image_bbox': [20, 170, 400, 220]}]
        with patch.object(templates_api, 'recognize_image', return_value=(lines, 0)) as ocr:
            scanned = await templates_api.template_import_file(FakeUpload('scan.pdf', template_import.sample_design('scan')))
        ocr.assert_called_once()
        self.assertEqual(scanned['file']['text_source'], 'OCR')
        self.assertEqual([i['field'] for i in scanned['items']], ['name', 'origin'])

    async def test_design_import_selects_each_page(self):
        with fitz.open() as doc:
            for text in ('FIRST123', 'SECOND456'):
                page = doc.new_page(width=90*label_render.MM, height=52*label_render.MM)
                page.insert_text((20, 30), text, fontsize=10)
            data = doc.tobytes()
        first = await templates_api.template_import_file(FakeUpload('labels.pdf', data), 1)
        second = await templates_api.template_import_file(FakeUpload('labels.pdf', data), 2)
        self.assertEqual((first['file']['page'], second['file']['page'], second['file']['pages']), (1, 2, 2))
        self.assertEqual((first['items'][0]['text'], second['items'][0]['text']), ('FIRST123', 'SECOND456'))
        self.assertNotEqual(first['template']['name'], second['template']['name'])
        with self.assertRaises(HTTPException) as caught:
            await templates_api.template_import_file(FakeUpload('labels.pdf', data), 3)
        self.assertEqual(caught.exception.status_code, 400)

    async def test_unreadable_design_files_are_rejected(self):
        for name, data in [('old.ai', b'%!PS-Adobe-3.0 illustrator'), ('label.png', b'png'), ('broken.pdf', b'%PDF-broken')]:
            with self.subTest(name=name), self.assertRaises(HTTPException) as caught:
                await templates_api.template_import_file(FakeUpload(name, data))
            self.assertEqual(caught.exception.status_code, 400)


    async def test_excel_finds_header_below_title_and_suggests_mapping(self):
        result = await imports_api.import_table(FakeUpload('vendor.xlsx', excel_import.sample_workbook()))
        self.assertEqual((result['sheet'], result['header_row']), ('상품정보', 4))
        fields = {c['header']: c['field'] for c in result['columns']}
        self.assertEqual(fields['품번'], 'sku')
        self.assertEqual(fields['재질/규격'], 'spec')
        self.assertEqual(fields['KC 대상'], 'kc_required')
        self.assertEqual(fields['KC 인증번호'], 'kc')
        self.assertEqual(fields['발주수량'], 'invoice_qty')
        self.assertIsNone(fields['비고'])
        self.assertEqual(len(result['rows']), 5)
        self.assertEqual(result['rows'][0][3], '12000')

    async def test_csv_uses_the_same_mapping_in_utf8_and_cp949(self):
        data = excel_import.sample_csv()
        for name, payload in [('a.csv', data), ('b.csv', data.decode('utf-8-sig').encode('cp949'))]:
            with self.subTest(name=name):
                result = await imports_api.import_table(FakeUpload(name, payload))
                self.assertEqual((result['sheet'], result['header_row'], len(result['rows'])), ('CSV', 1, 5))
                self.assertEqual({c['header']: c['field'] for c in result['columns']}['발주수량'], 'invoice_qty')
                self.assertEqual(result['rows'][0][2], '윈터 베어 아크릴 키링')
        legacy = await imports_api.import_table(FakeUpload('old.csv', ('sku,name,price_krw,spec,origin,caution,age,kc,invoice_qty,label_qty,kc_required\n' 'A-1,상품,1000,면,한국,주의,성인,,1,1,아니요\n').encode()))
        self.assertEqual([c['field'] for c in legacy['columns']], ['sku', 'name', 'price_krw', 'spec', 'origin', 'caution', 'age', 'kc', 'invoice_qty', 'label_qty', 'kc_required'])

    async def test_mapping_uses_value_shape_and_leaves_bare_quantity_unassigned(self):
        read = excel_import.read_workbook
        data = ('관리코드,상품명,생산지역,수량,출력매수\n'
                'AB-001,아크릴 키링,한국,20,5매\nCD-002,파우치,베트남,40,8매').encode()
        columns = read(data, 'vendor.csv')['columns']
        self.assertEqual([c['field'] for c in columns], ['sku','name','origin',None,'label_qty'])
        self.assertIn('상품 코드 형식', columns[0]['reason'])
        bad = data.decode().replace('AB-001', '설명 문장').encode()
        self.assertIsNone(read(bad, 'vendor.csv')['columns'][0]['field'])
        competing = ('관리코드,내부코드,상품명\nAB-001,XY-01,키링\nCD-002,ZZ-02,파우치').encode()
        self.assertEqual([c['field'] for c in read(competing, 'vendor.csv')['columns']], [None,None,'name'])

    async def test_excel_rejects_xls_and_headerless_sheets(self):
        import io
        from openpyxl import Workbook
        wb = Workbook(); wb.active.append(['가', '나']); wb.active.append([1, 2]); out = io.BytesIO(); wb.save(out)
        for name, data in [('old.xls', b'x'), ('blank.xlsx', out.getvalue()), ('broken.xlsx', b'PK-not-zip')]:
            with self.subTest(name=name), self.assertRaises(HTTPException) as caught:
                await imports_api.import_table(FakeUpload(name, data))
            self.assertEqual(caught.exception.status_code, 400)


if __name__ == '__main__':
    unittest.main()
