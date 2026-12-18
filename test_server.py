import unittest
from unittest.mock import patch

import fitz
from fastapi import HTTPException
import server


class PipelineTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.data = server.sample_pdf()

    def test_extract_sample_with_images(self):
        rows, modes = server.extract_pdf(self.data)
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
        with patch.object(server, 'recognize_image', return_value=([{'text': 'sku: TEST-1'}, {'text': 'name: 시험'}], 0)):
            rows, modes = server.extract_pdf(scanned.tobytes())
        self.assertEqual(modes, ['OCR'])
        self.assertEqual(rows[0]['name'], '시험')
        self.assertEqual(rows[0]['image'], '')
        scanned.close()
        original.close()

    def test_pdf_and_overflow(self):
        rows, _ = server.extract_pdf(self.data)
        rows = rows[:1]
        rows[0]['invoice_qty'] = rows[0]['label_qty'] = '2'
        pdf = server.output_pdf(server.PrintJob(revision=0, rows=rows))
        with fitz.open(stream=pdf, filetype='pdf') as doc:
            self.assertEqual(len(doc), 1)
            self.assertEqual(doc[0].get_text().count('GD-2601-KR'), 2)
        rows[0]['caution'] = '아주 긴 주의 문구 ' * 30
        rows[0]['layout'] = {'width': 40, 'height': 25, 'font_size': 18}
        with self.assertRaises(HTTPException) as caught:
            server.output_pdf(server.PrintJob(revision=0, rows=rows))
        self.assertIn('들어가지 않습니다', caught.exception.detail)

    def test_each_product_uses_own_layout_on_separate_pages(self):
        rows, _ = server.extract_pdf(self.data)
        rows = rows[:2]
        for row in rows:
            row['invoice_qty'] = row['label_qty'] = '1'
        rows[0]['layout'] = {'width': 90, 'height': 52, 'font_size': 8}
        rows[1]['layout'] = {'width': 120, 'height': 70, 'font_size': 10}
        pdf = server.output_pdf(server.PrintJob(revision=0, rows=rows))
        with fitz.open(stream=pdf, filetype='pdf') as doc:
            self.assertEqual(len(doc), 2)
            rects = [page.get_drawings()[0]['rect'] for page in doc]
            self.assertAlmostEqual(rects[0].width * 25.4 / 72, 90, places=1)
            self.assertAlmostEqual(rects[1].width * 25.4 / 72, 120, places=1)
            self.assertAlmostEqual(rects[1].height * 25.4 / 72, 70, places=1)
            self.assertIn('GD-2602-KR', doc[1].get_text())

    def test_invalid_layout_is_rejected(self):
        rows, _ = server.extract_pdf(self.data)
        rows[0]['layout'] = {'width': 500, 'height': 52, 'font_size': 9}
        with self.assertRaises(HTTPException):
            server.check_rows(rows)

    def test_preview_uses_saved_data_and_prints_one_label(self):
        rows, _ = server.extract_pdf(self.data)
        rows = rows[:1]
        rows[0]['name'] = '변경된 상품'
        rows[0]['invoice_qty'] = '100'
        rows[0]['label_qty'] = '99'
        settings = {'width': 90, 'height': 52, 'font_size': 9}
        job = server.PreviewJob(revision=3, rows=rows, settings=settings, index=0)
        with patch.object(server, 'workspace', return_value={'revision': 3, 'rows': rows, 'settings': settings}):
            result = server.preview_pdf(job)
        with fitz.open(stream=result.body, filetype='pdf') as doc:
            self.assertEqual(doc[0].get_text().count('GD-2601-KR'), 1)
            self.assertIn('변경된 상품', doc[0].get_text().replace('\u00a0', ' '))
        with patch.object(server, 'workspace', return_value={'revision': 4, 'rows': rows, 'settings': settings}):
            with self.assertRaises(HTTPException) as caught:
                server.preview_pdf(job)
            self.assertEqual(caught.exception.status_code, 409)

    def test_template_validation_and_conflict(self):
        layout = {'width': 90, 'height': 52, 'font_size': 9}
        with self.assertRaises(HTTPException):
            server.template_values(server.Template(vendor=' ', name='라벨', layout=layout))
        template = server.TemplateUpdate(vendor="업체 '1'", name='기본 라벨', layout=layout, revision=2)
        with patch.object(server, 'sql', return_value='') as query:
            with self.assertRaises(HTTPException) as caught:
                server.update_template(5, template)
        self.assertEqual(caught.exception.status_code, 409)
        self.assertIn('WHERE id=5 AND revision=2', query.call_args.args[0])
        self.assertNotIn("업체 '1'", query.call_args.args[0])

    def test_template_elements_control_pdf_content_and_position(self):
        rows, _ = server.extract_pdf(self.data)
        rows = rows[:1]
        rows[0]['invoice_qty'] = rows[0]['label_qty'] = '1'
        rows[0]['layout'] = {'width': 90, 'height': 52, 'font_size': 9, 'elements': [
            {'key': 'name', 'label': '제품: ', 'x': 4, 'y': 4, 'width': 80, 'height': 8},
            {'key': 'static', 'text': '전용 안내 문구', 'x': 4, 'y': 20, 'width': 80, 'height': 8, 'align': 'left'},
        ]}
        pdf = server.output_pdf(server.PrintJob(revision=0, rows=rows))
        with fitz.open(stream=pdf, filetype='pdf') as doc:
            text = doc[0].get_text().replace('\u00a0', ' ')
            self.assertIn('제품: 윈터', text)
            self.assertIn('전용 안내 문구', text)
            self.assertNotIn(rows[0]['origin'], text)
            blocks = doc[0].get_text('blocks')
            self.assertGreater(blocks[1][1], blocks[0][1])

    def test_overlapping_or_outside_template_elements_rejected(self):
        base = {'key': 'name', 'x': 4, 'y': 4, 'width': 40, 'height': 8}
        with self.assertRaises(ValueError):
            server.Layout(width=90, height=52, font_size=9, elements=[base, {**base, 'key': 'sku', 'y': 10}])
        with self.assertRaises(ValueError):
            server.Layout(width=40, height=25, font_size=9, elements=[base])

    def test_render_single_product_by_index(self):
        rows, _ = server.extract_pdf(self.data)
        rows = rows[:2]
        for row in rows: row['age'] = row['age'] or '14세 이상'; row['invoice_qty'] = row['label_qty'] = '1'
        settings = server.Layout(width=90, height=52, font_size=9)
        current = {'revision': 3, 'rows': rows, 'settings': settings.model_dump(exclude_none=True)}
        with patch.object(server, 'workspace', return_value=current):
            response = server.render_pdf(server.RenderJob(revision=3, rows=rows, settings=settings, index=1))
            with fitz.open(stream=response.body, filetype='pdf') as doc:
                text = doc[0].get_text()
                self.assertIn(rows[1]['sku'], text)
                self.assertNotIn(rows[0]['sku'], text)
            with self.assertRaises(HTTPException):
                server.render_pdf(server.RenderJob(revision=3, rows=rows, settings=settings, index=2))

    def test_selected_preflight(self):
        rows, _ = server.extract_pdf(self.data)
        rows = rows[:2]
        rows[0].update(kc_required='예', kc='KC123', label_qty='1', invoice_qty='1')
        rows[1]['origin'] = ''
        job = server.PreflightJob(revision=3, rows=rows, indices=[0])
        current = dict(revision=3, rows=rows, settings=job.settings.model_dump(exclude_none=True))
        with patch.object(server, 'workspace', return_value=current):
            self.assertEqual(server.preflight(job), {'errors': [], 'count': 1})
            rows[0]['layout'] = dict(width=90,height=52,font_size=9,elements=[
                dict(key='name',x=2,y=2,width=80,height=14)])
            job.rows = rows
            self.assertIn('KC 번호',server.preflight(job)['errors'][0])
            with self.assertRaises(HTTPException):
                server.render_pdf(server.RenderJob(revision=3, rows=rows, index=0))
            rows[0]['kc_required']='아니요'
            rows[0]['name']='상품'*200
            self.assertIn('들어가지',server.preflight(job)['errors'][0])
            for indices in ([-1],[0,0],[0,1]):
                job.indices=indices
                with self.assertRaises(HTTPException):
                    server.preflight(job)

    def test_grid_merged_cells_render_to_pdf(self):
        rows, _ = server.extract_pdf(self.data)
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
        pdf = server.output_pdf(server.PrintJob(revision=0, rows=rows))
        with fitz.open(stream=pdf, filetype='pdf') as doc:
            text=doc[0].get_text().replace('\u00a0',' ')
            self.assertIn('윈터 베어', text)
            self.assertIn('확인 문구', text)
            self.assertEqual(len(doc[0].get_drawings()),6)

    def test_grid_accepts_one_point_and_cell_overrides(self):
        rows, _ = server.extract_pdf(self.data)
        rows = rows[:1]
        rows[0]['invoice_qty'] = rows[0]['label_qty'] = '1'
        rows[0]['layout'] = {'width': 40, 'height': 25, 'font_size': 1, 'grid': {
            'rows': [25], 'cols': [20, 20], 'cells': [
                {'row': 0, 'col': 0, 'key': 'name', 'font_size': 2},
                {'row': 0, 'col': 1, 'key': 'sku', 'font_size': 1}]}}
        pdf=server.output_pdf(server.PrintJob(revision=0, rows=rows))
        with fitz.open(stream=pdf, filetype='pdf') as doc:
            spans=[span for block in doc[0].get_text('dict')['blocks'] if 'lines' in block for line in block['lines'] for span in line['spans']]
            self.assertEqual([round(span['size']) for span in spans],[2,1])

    def test_grid_rejects_overlap_missing_and_wrong_dimensions(self):
        grid={'rows':[10,10], 'cols':[20,20], 'cells':[
            {'row':0,'col':0,'row_span':2,'col_span':2,'key':'name'},
            {'row':1,'col':1,'key':'sku'}]}
        with self.assertRaises(ValueError):
            server.Layout(width=40,height=25,font_size=8,grid=grid)
        grid['cells']=grid['cells'][:1]
        with self.assertRaises(ValueError):
            server.Layout(width=40,height=25,font_size=8,grid=grid)
        grid['cells']=[{'row':0,'col':0,'key':'name'}]
        with self.assertRaises(ValueError):
            server.Layout(width=40,height=25,font_size=8,grid=grid)

    def test_template_preview_marks_overflow_without_saving(self):
        layout = server.Layout(width=40, height=25, font_size=9, grid={
            'rows': [12.5, 12.5], 'cols': [20, 20], 'cells': [
                {'row': 0, 'col': 0, 'col_span': 2, 'key': 'name'},
                {'row': 1, 'col': 0, 'key': 'caution', 'font_size': 18},
                {'row': 1, 'col': 1, 'key': 'kc'}]})
        row = dict(zip(server.KEYS, server.SAMPLES[0]))
        with patch.object(server, 'sql', side_effect=AssertionError('preview must not touch the database')):
            result = server.template_preview(server.TemplatePreview(layout=layout, row=row))
        self.assertTrue(result['image'].startswith('data:image/png;base64,'))
        self.assertEqual(result['warnings'], [{'kind': 'cell', 'index': 1, 'message': '2행 1열에 글자가 들어가지 않습니다.'}])
        self.assertEqual((result['columns'], result['lines']), (4, 10))
        sheet = server.template_preview(server.TemplatePreview(layout=layout, row={**row, 'kc_required': '예'}, view='sheet', format='pdf'))
        with fitz.open(stream=sheet.body, filetype='pdf') as doc:
            self.assertEqual(doc[0].get_text().count('윈터'), 40)
        layout.grid.cells[2].key = 'sku'
        warnings = server.template_preview(server.TemplatePreview(layout=layout, row={**row, 'kc_required': '예'}))['warnings']
        self.assertEqual(warnings[-1]['kind'], 'layout')
        with self.assertRaises(HTTPException):
            server.template_preview(server.TemplatePreview(layout=layout, row={'name': 'x' * 501}))

    def test_mismatch_blocks_pdf(self):
        rows, _ = server.extract_pdf(self.data)
        with self.assertRaises(HTTPException):
            server.output_pdf(server.PrintJob(revision=0, rows=rows))


class FakeUpload:
    def __init__(self, filename, data):
        self.filename, self.data = filename, data

    async def read(self, limit):
        return self.data[:limit]


class BatchImportTest(unittest.IsolatedAsyncioTestCase):
    async def test_multiple_files_keep_provenance_and_share_atomic_update(self):
        files=[FakeUpload('first.pdf',b'first'),FakeUpload('second.pdf',b'second')]
        with patch.object(server,'extract_pdf',side_effect=[([{'sku':'A'}],['텍스트']),([{'sku':'B'}],['OCR'])]), patch.object(server,'sql',return_value='4') as query:
            result=await server.import_files(files,3)
        self.assertEqual([(r['source_index'],r['source_page']) for r in result['rows']],[(0,1),(1,1)])
        self.assertEqual([source['name'] for source in result['sources']],['first.pdf','second.pdf'])
        statement=query.call_args.args[0]
        self.assertIn('BEGIN;',statement)
        self.assertIn('revision=3',statement)
        self.assertIn('WHERE EXISTS (SELECT 1 FROM changed_revision)',statement)
        self.assertIn('COMMIT;',statement)

    async def test_invalid_file_does_not_replace_existing_work(self):
        files=[FakeUpload('first.pdf',b'first'),FakeUpload('broken.pdf',b'broken')]
        with patch.object(server,'extract_pdf',side_effect=[([{'sku':'A'}],['텍스트']),HTTPException(400,'PDF 오류')]), patch.object(server,'sql') as query:
            with self.assertRaises(HTTPException) as caught:
                await server.import_files(files,3)
        self.assertIn('broken.pdf',caught.exception.detail)
        query.assert_not_called()

    async def test_stale_revision_is_reported(self):
        files=[FakeUpload('first.pdf',b'first')]
        with patch.object(server,'extract_pdf',return_value=([{'sku':'A'}],['텍스트'])), patch.object(server,'sql',return_value=''):
            with self.assertRaises(HTTPException) as caught:
                await server.import_files(files,3)
        self.assertEqual(caught.exception.status_code,409)


    async def test_design_file_becomes_grid_template_without_saving(self):
        data = server.template_import.sample_design('grid')
        with patch.object(server, 'sql', side_effect=AssertionError('import must not touch the database')):
            result = await server.template_import_file(FakeUpload('vendor-label.ai', data))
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
        result = await server.template_import_file(FakeUpload('free.pdf', server.template_import.sample_design('free')))
        self.assertEqual(result['mode'], 'free')
        keys = [e['key'] for e in result['template']['layout']['elements']]
        self.assertEqual(sorted(keys), sorted(['name', 'spec', 'price_krw', 'origin', 'age', 'caution', 'sku', 'static']))
        server.Layout.model_validate(result['template']['layout'])
        lines = [{'text': '윈터 베어 아크릴 키링', 'image_bbox': [20, 20, 500, 90]}, {'text': '원산지: 대한민국', 'image_bbox': [20, 170, 400, 220]}]
        with patch.object(server, 'recognize_image', return_value=(lines, 0)) as ocr:
            scanned = await server.template_import_file(FakeUpload('scan.pdf', server.template_import.sample_design('scan')))
        ocr.assert_called_once()
        self.assertEqual(scanned['file']['text_source'], 'OCR')
        self.assertEqual([i['field'] for i in scanned['items']], ['name', 'origin'])

    async def test_unreadable_design_files_are_rejected(self):
        for name, data in [('old.ai', b'%!PS-Adobe-3.0 illustrator'), ('label.png', b'png'), ('broken.pdf', b'%PDF-broken')]:
            with self.subTest(name=name), self.assertRaises(HTTPException) as caught:
                await server.template_import_file(FakeUpload(name, data))
            self.assertEqual(caught.exception.status_code, 400)


    async def test_excel_finds_header_below_title_and_suggests_mapping(self):
        result = await server.import_table(FakeUpload('vendor.xlsx', server.excel_import.sample_workbook()))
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
        data = server.excel_import.sample_csv()
        for name, payload in [('a.csv', data), ('b.csv', data.decode('utf-8-sig').encode('cp949'))]:
            with self.subTest(name=name):
                result = await server.import_table(FakeUpload(name, payload))
                self.assertEqual((result['sheet'], result['header_row'], len(result['rows'])), ('CSV', 1, 5))
                self.assertEqual({c['header']: c['field'] for c in result['columns']}['발주수량'], 'invoice_qty')
                self.assertEqual(result['rows'][0][2], '윈터 베어 아크릴 키링')
        legacy = await server.import_table(FakeUpload('old.csv', ('sku,name,price_krw,spec,origin,caution,age,kc,invoice_qty,label_qty,kc_required\n' 'A-1,상품,1000,면,한국,주의,성인,,1,1,아니요\n').encode()))
        self.assertEqual([c['field'] for c in legacy['columns']], ['sku', 'name', 'price_krw', 'spec', 'origin', 'caution', 'age', 'kc', 'invoice_qty', 'label_qty', 'kc_required'])

    async def test_excel_rejects_xls_and_headerless_sheets(self):
        import io
        from openpyxl import Workbook
        wb = Workbook(); wb.active.append(['가', '나']); wb.active.append([1, 2]); out = io.BytesIO(); wb.save(out)
        for name, data in [('old.xls', b'x'), ('blank.xlsx', out.getvalue()), ('broken.xlsx', b'PK-not-zip')]:
            with self.subTest(name=name), self.assertRaises(HTTPException) as caught:
                await server.import_table(FakeUpload(name, data))
            self.assertEqual(caught.exception.status_code, 400)


if __name__ == '__main__':
    unittest.main()
