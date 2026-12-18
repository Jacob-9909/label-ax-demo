"""Local label demo: PDF extraction, PostgreSQL workspace and PDF rendering."""
import base64
import io
import json
import os
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import fitz
import numpy as np
from PIL import Image, ImageDraw
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field, ValidationError, model_validator
from typing import Literal

ROOT = Path(__file__).resolve().parent
PDF_DEMO = ROOT.parent / 'korean-pdf-demo'
sys.path.insert(0, str(PDF_DEMO))
from backend.ocr_engine import recognize_image  # noqa: E402
from backend.pdf_engine import font_path  # noqa: E402
import template_import  # noqa: E402
import excel_import  # noqa: E402

MAX_PDF = 20 * 1024 * 1024
MAX_BATCH = 40 * 1024 * 1024
KEYS = ['sku', 'name', 'price_krw', 'spec', 'origin', 'caution', 'age', 'kc', 'invoice_qty', 'label_qty', 'kc_required']
SAMPLES = [
    ['GD-2601-KR','윈터 베어 아크릴 키링','12000','아크릴, 스틸 / 45x60mm','대한민국','화기 주의, 보호 필름 제거 후 사용','14세 이상','','120','120','아니요'],
    ['GD-2602-KR','코지 코튼 에코백 (아이보리)','24000','면 100% / 360x400mm','대한민국','찬물 단독 손세탁 권장','14세 이상','','80','80','아니요'],
    ['GD-2603-KR','세라믹 머그컵 350ml','18000','도자기제 / 350ml','대한민국','급격한 온도 변화 주의','14세 이상','','100','100','아니요'],
    ['GD-2604-KR','홀로그램 리무버블 스티커팩','6500','PET / 6매입','대한민국','직사광선 및 습기 보관 피함','','','150','150','아니요'],
    ['GD-2605-KR','스노우 글로브 마그넷','15000','레진, 자석 / 50x50mm','중국','파손 주의','14세 이상','','60','55','아니요'],
    ['GD-2606-KR','데일리 패브릭 파우치','19500','폴리에스터 100% / 180x130mm','베트남','표백제 사용 금지','14세 이상','','90','90','아니요'],
]
app = FastAPI()


def sql(query):
    env = os.environ.copy()
    env.setdefault('PGHOST', '127.0.0.1')
    env.setdefault('PGPORT', '55433')
    env.setdefault('PGDATABASE', 'labels')
    env.setdefault('PGUSER', 'labels')
    env.setdefault('PGPASSWORD', 'labels_demo')
    try:
        p = subprocess.run(['psql', '-X', '-q', '-t', '-A', '-v', 'ON_ERROR_STOP=1'], input=query, text=True, capture_output=True, timeout=30, env=env, check=True)
        return p.stdout.strip()
    except (subprocess.SubprocessError, OSError) as exc:
        raise HTTPException(503, 'PostgreSQL 연결에 실패했습니다. 서버와 DB 실행 상태를 확인하세요.') from exc


def encoded(value):
    return base64.b64encode(value).decode('ascii')


def init_db():
    sql('''CREATE TABLE IF NOT EXISTS label_workspace (
      id integer PRIMARY KEY CHECK (id = 1), revision integer NOT NULL DEFAULT 0,
      products jsonb NOT NULL DEFAULT '[]', source_name text, source_pdf bytea,
      updated_at timestamptz NOT NULL DEFAULT now());
      ALTER TABLE label_workspace ADD COLUMN IF NOT EXISTS layout jsonb NOT NULL DEFAULT '{"width":90,"height":52,"font_size":9}';
      INSERT INTO label_workspace(id) VALUES (1) ON CONFLICT DO NOTHING;
      CREATE TABLE IF NOT EXISTS label_templates (
        id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, vendor text NOT NULL,
        name text NOT NULL, layout jsonb NOT NULL, revision integer NOT NULL DEFAULT 0,
        updated_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE IF NOT EXISTS label_source_files (
        position integer PRIMARY KEY CHECK (position >= 0), name text NOT NULL, data bytea NOT NULL);
      INSERT INTO label_source_files(position,name,data)
      SELECT 0,coalesce(source_name,'document.pdf'),source_pdf FROM label_workspace
      WHERE id=1 AND source_pdf IS NOT NULL AND NOT EXISTS (SELECT 1 FROM label_source_files)
      ON CONFLICT DO NOTHING;''')


@app.on_event('startup')
def startup():
    init_db()


@app.get('/')
def index():
    return FileResponse(ROOT / 'index.html', headers={'Cache-Control': 'no-store'})


@app.get('/guide')
def guide():
    return FileResponse(ROOT / 'guide.html', headers={'Cache-Control': 'no-store'})


@app.get('/DemoHangul.woff2')
def webfont():
    return FileResponse(PDF_DEMO / 'assets/DemoHangul.woff2', media_type='font/woff2')


@app.get('/FONT-LICENSE.txt')
def font_license():
    return FileResponse(PDF_DEMO / 'assets/FONT-LICENSE.txt', media_type='text/plain')


@app.get('/style.css')
def stylesheet():
    return FileResponse(ROOT / 'style.css', headers={'Cache-Control': 'no-store'})


@app.get('/guide.js')
def guide_javascript():
    return FileResponse(ROOT / 'guide.js', headers={'Cache-Control': 'no-store'})


@app.get('/grid.js')
def grid_javascript():
    return FileResponse(ROOT / 'grid.js', headers={'Cache-Control': 'no-store'})


@app.get('/geometry.js')
def geometry_javascript():
    return FileResponse(ROOT / 'geometry.js', headers={'Cache-Control': 'no-store'})


@app.get('/studio.js')
def studio_javascript():
    return FileResponse(ROOT / 'studio.js', headers={'Cache-Control': 'no-store'})


@app.get('/design-import.js')
def design_import_javascript():
    return FileResponse(ROOT / 'design-import.js', headers={'Cache-Control': 'no-store'})


@app.get('/table-import.js')
def table_import_javascript():
    return FileResponse(ROOT / 'table-import.js', headers={'Cache-Control': 'no-store'})


@app.get('/app.js')
def javascript():
    return FileResponse(ROOT / 'app.js', headers={'Cache-Control': 'no-store'})


@app.get('/api/workspace')
def workspace():
    result = sql("SELECT json_build_object('revision',revision,'rows',products,'settings',layout,'source_name',source_name,'sources',(SELECT coalesce(json_agg(json_build_object('index',position,'name',name) ORDER BY position),'[]'::json) FROM label_source_files),'updated_at',updated_at) FROM label_workspace WHERE id=1;")
    return json.loads(result)


@app.get('/api/database')
def database_info():
    result = sql("""SELECT json_build_object(
      'columns', (SELECT json_agg(json_build_object('name',column_name,'type',data_type,'nullable',is_nullable) ORDER BY ordinal_position)
                  FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='label_workspace'),
      'template_columns', (SELECT json_agg(json_build_object('name',column_name,'type',data_type,'nullable',is_nullable) ORDER BY ordinal_position)
                  FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='label_templates'),
      'template_count', (SELECT count(*) FROM label_templates),
      'source_columns', (SELECT json_agg(json_build_object('name',column_name,'type',data_type,'nullable',is_nullable) ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='label_source_files'),
      'source_count', (SELECT count(*) FROM label_source_files),
      'revision', revision, 'product_count', jsonb_array_length(products), 'source_name', source_name,
      'source_bytes', (SELECT sum(octet_length(data)) FROM label_source_files), 'updated_at', updated_at)
      FROM label_workspace WHERE id=1;""")
    return json.loads(result)


@app.get('/api/source.pdf')
def source_pdf(index: int = 0):
    if index < 0 or index >= 10:
        raise HTTPException(404, '저장된 원본 PDF가 없습니다.')
    data = sql(f"SELECT coalesce(encode(data,'base64'),'') FROM label_source_files WHERE position={index};")
    if not data:
        raise HTTPException(404, '저장된 원본 PDF가 없습니다.')
    return Response(base64.b64decode(data), media_type='application/pdf', headers={'Content-Disposition':'inline; filename="source.pdf"'})


class LabelElement(BaseModel):
    key: Literal['name', 'sku', 'price_krw', 'spec', 'origin', 'age', 'kc', 'caution', 'static']
    label: str = Field(default='', max_length=80)
    text: str = Field(default='', max_length=200)
    x: float = Field(ge=0, le=190)
    y: float = Field(ge=0, le=130)
    width: float = Field(gt=0, le=190)
    height: float = Field(gt=0, le=130)
    align: Literal['left', 'center', 'right'] = 'left'


class GridCell(BaseModel):
    row: int = Field(ge=0, le=7)
    col: int = Field(ge=0, le=7)
    row_span: int = Field(default=1, ge=1, le=8)
    col_span: int = Field(default=1, ge=1, le=8)
    key: Literal['empty', 'name', 'sku', 'price_krw', 'spec', 'origin', 'age', 'kc', 'caution', 'static'] = 'empty'
    label: str = Field(default='', max_length=80)
    text: str = Field(default='', max_length=200)
    align: Literal['left', 'center', 'right'] = 'left'
    font_size: float | None = Field(default=None, ge=1, le=18)


class LabelGrid(BaseModel):
    rows: list[float] = Field(min_length=1, max_length=8)
    cols: list[float] = Field(min_length=1, max_length=8)
    cells: list[GridCell] = Field(min_length=1, max_length=64)

    @model_validator(mode='after')
    def valid_grid(self):
        if any(not 4 <= n <= 190 for n in self.rows + self.cols):
            raise ValueError('행 높이와 열 너비는 4mm 이상이어야 합니다.')
        occupied=set()
        for cell in self.cells:
            if cell.row+cell.row_span>len(self.rows) or cell.col+cell.col_span>len(self.cols):
                raise ValueError('셀 병합 범위가 격자를 벗어났습니다.')
            for row in range(cell.row,cell.row+cell.row_span):
                for col in range(cell.col,cell.col+cell.col_span):
                    if (row,col) in occupied: raise ValueError('병합된 셀이 겹칩니다.')
                    occupied.add((row,col))
        if len(occupied)!=len(self.rows)*len(self.cols):
            raise ValueError('격자에 빈 영역이 있습니다.')
        return self


class Layout(BaseModel):
    width: float = Field(ge=40, le=190)
    height: float = Field(ge=25, le=130)
    font_size: float = Field(ge=1, le=18)
    elements: list[LabelElement] | None = Field(default=None, min_length=1, max_length=20)
    grid: LabelGrid | None = None

    @model_validator(mode='after')
    def elements_fit(self):
        if self.grid is not None and self.elements is not None:
            raise ValueError('격자와 자유 배치는 함께 사용할 수 없습니다.')
        if self.grid is not None and (abs(sum(self.grid.rows)-self.height)>0.01 or abs(sum(self.grid.cols)-self.width)>0.01):
            raise ValueError('행 높이와 열 너비의 합이 라벨 크기와 같아야 합니다.')
        if self.elements:
            for element in self.elements:
                if element.x + element.width > self.width + 0.001 or element.y + element.height > self.height + 0.001:
                    raise ValueError('항목이 라벨 영역을 벗어났습니다.')
            for index, a in enumerate(self.elements):
                for b in self.elements[index+1:]:
                    if a.x < b.x+b.width-0.001 and b.x < a.x+a.width-0.001 and a.y < b.y+b.height-0.001 and b.y < a.y+a.height-0.001:
                        raise ValueError('항목 영역이 서로 겹칩니다.')
        return self


class Template(BaseModel):
    vendor: str = Field(min_length=1, max_length=100)
    name: str = Field(min_length=1, max_length=100)
    layout: Layout


class TemplateUpdate(Template):
    revision: int = Field(ge=0)


def template_values(data):
    vendor, name = data.vendor.strip(), data.name.strip()
    if not vendor or not name:
        raise HTTPException(400, '업체명과 템플릿 이름을 입력하세요.')
    def value(text):
        return "convert_from(decode('" + encoded(text.encode()) + "','base64'),'UTF8')"
    return value(vendor), value(name), value(data.layout.model_dump_json(exclude_none=True)) + '::jsonb'


@app.get('/api/templates')
def templates():
    return json.loads(sql("SELECT coalesce(json_agg(t ORDER BY t.vendor, t.name, t.id),'[]'::json) FROM label_templates t;"))


@app.post('/api/templates')
def create_template(data: Template):
    vendor, name, layout = template_values(data)
    result = sql(f"INSERT INTO label_templates(vendor,name,layout) VALUES ({vendor},{name},{layout}) RETURNING row_to_json(label_templates);")
    return json.loads(result)


@app.put('/api/templates/{template_id}')
def update_template(template_id: int, data: TemplateUpdate):
    vendor, name, layout = template_values(data)
    result = sql(f"UPDATE label_templates SET vendor={vendor}, name={name}, layout={layout}, revision=revision+1, updated_at=now() WHERE id={template_id} AND revision={data.revision} RETURNING row_to_json(label_templates);")
    if not result:
        raise HTTPException(409, '템플릿이 변경됐거나 존재하지 않습니다. 다시 불러와 확인하세요.')
    return json.loads(result)


class Workspace(BaseModel):
    revision: int = Field(ge=0)
    rows: list[dict]
    settings: Layout = Layout(width=90, height=52, font_size=9)
    clear_source: bool = False


def check_rows(rows):
    if len(rows) > 200:
        raise HTTPException(400, '상품은 최대 200개까지 가능합니다.')
    for row in rows:
        if not isinstance(row, dict) or any(not isinstance(row.get(k, ''), str) or len(row.get(k, '')) > 500 for k in KEYS):
            raise HTTPException(400, '상품 정보 형식 또는 길이가 올바르지 않습니다.')
        if 'layout' in row:
            try: Layout.model_validate(row['layout'])
            except ValidationError as exc: raise HTTPException(400, '라벨 구성을 확인하세요: ' + exc.errors()[0]['msg']) from exc
        if ('source_index' in row or 'source_page' in row) and (type(row.get('source_index')) is not int or not 0 <= row['source_index'] < 10 or type(row.get('source_page')) is not int or not 1 <= row['source_page'] <= 20):
            raise HTTPException(400, '원본 문서 정보가 올바르지 않습니다.')
        if ('template_id' in row or 'template_revision' in row) and (type(row.get('template_id')) is not int or row['template_id'] < 1 or type(row.get('template_revision')) is not int or row['template_revision'] < 0):
            raise HTTPException(400, '적용한 템플릿 정보가 올바르지 않습니다.')
        image = row.get('image', '')
        if not isinstance(image, str) or len(image) > 1200000 or (image and not image.startswith('data:image/png;base64,')):
            raise HTTPException(400, '이미지 형식 또는 크기가 올바르지 않습니다.')


@app.put('/api/workspace')
def save_workspace(data: Workspace):
    check_rows(data.rows)
    payload = encoded(json.dumps(data.rows, ensure_ascii=False).encode())
    layout = encoded(data.settings.model_dump_json(exclude_none=True).encode())
    clear = ", source_pdf=NULL, source_name=NULL" if data.clear_source else ""
    update = f"UPDATE label_workspace SET layout=convert_from(decode('{layout}','base64'),'UTF8')::jsonb, products=convert_from(decode('{payload}','base64'),'UTF8')::jsonb, revision=revision+1, updated_at=now(){clear} WHERE id=1 AND revision={data.revision} RETURNING revision"
    out = sql(f"WITH changed AS ({update}), removed AS (DELETE FROM label_source_files WHERE EXISTS (SELECT 1 FROM changed)) SELECT revision FROM changed;" if data.clear_source else update + ';')
    if not out:
        raise HTTPException(409, '다른 화면에서 작업이 변경되었습니다. 새로고침 후 다시 확인하세요.')
    return {'revision': int(out)}


def sample_image(index):
    colors = ['#d7c6b6','#e6ddc7','#d5e6e4','#e6d4eb','#cbdcf3','#e1d5cc']
    image = Image.new('RGB', (180, 160), colors[index])
    draw = ImageDraw.Draw(image)
    if index == 0:
        draw.ellipse((45,35,135,130),fill='#8e6f59'); draw.ellipse((38,24,75,61),fill='#8e6f59'); draw.ellipse((105,24,142,61),fill='#8e6f59'); draw.ellipse((70,70,77,77),fill='white'); draw.ellipse((103,70,110,77),fill='white')
    elif index == 1:
        draw.rounded_rectangle((48,50,132,140),radius=8,fill='#faf8ef'); draw.arc((66,15,114,80),180,360,fill='#9b8b71',width=6)
    elif index == 2:
        draw.rounded_rectangle((43,45,119,130),radius=12,fill='white'); draw.arc((95,53,151,110),270,90,fill='white',width=10)
    elif index == 3:
        draw.rounded_rectangle((42,28,135,135),radius=10,fill='#fff8fd'); draw.polygon([(89,39),(100,65),(128,68),(106,86),(112,115),(89,99),(65,115),(72,86),(51,68),(79,65)],fill='#a77fc0')
    elif index == 4:
        draw.ellipse((46,22,134,110),fill='#eef7ff',outline='#789dc9',width=5); draw.rectangle((58,109,122,132),fill='#6c85ad'); draw.polygon([(65,100),(87,55),(114,100)],fill='#89b8a6')
    else:
        draw.rounded_rectangle((39,47,141,130),radius=12,fill='#f6f0e8'); draw.line((46,63,134,63),fill='#9c8c80',width=4)
    out = io.BytesIO(); image.save(out, format='PNG'); return out.getvalue()


def sample_pdf():
    doc = fitz.open()
    for i, values in enumerate(SAMPLES):
        page = doc.new_page(width=595, height=842)
        page.insert_font(fontname='korean', fontfile=str(font_path()))
        page.insert_text((42, 48), 'LABEL MASTER / SAMPLE', fontname='helv', fontsize=18)
        page.insert_image(fitz.Rect(400,80,550,213),stream=sample_image(i))
        for n,(key,value) in enumerate(zip(KEYS,values)):
            page.insert_text((45, 100+n*36), f'{key}: {value}', fontname='korean', fontsize=12)
    data=doc.tobytes(garbage=4,deflate=True); doc.close(); return data


@app.get('/api/sample.pdf')
def sample():
    return Response(sample_pdf(),media_type='application/pdf',headers={'Content-Disposition':'attachment; filename="sample_master.pdf"'})


def extract_pdf(data):
    if len(data) > MAX_PDF: raise HTTPException(400, 'PDF는 20MB 이하여야 합니다.')
    try:
        doc = fitz.open(stream=data, filetype='pdf')
        if not doc.is_pdf or doc.needs_pass or not 1 <= len(doc) <= 20: raise ValueError('invalid')
    except Exception as exc:
        raise HTTPException(400, '암호가 없는 1~20페이지 PDF를 선택하세요.') from exc
    rows=[]; modes=[]
    try:
        for page in doc:
            if page.rect.is_empty or page.rect.width * page.rect.height > 2000000:
                raise HTTPException(400, '페이지 크기가 너무 큽니다.')
            text=page.get_text('text')
            mode='텍스트'
            if len(text.strip()) < 20:
                pix=page.get_pixmap(matrix=fitz.Matrix(1.5,1.5),colorspace=fitz.csRGB,alpha=False)
                image=np.frombuffer(pix.samples,dtype=np.uint8).reshape(pix.height,pix.width,3)
                try: lines,_=recognize_image(image); text='\n'.join(line['text'] for line in lines)
                except Exception as exc: raise HTTPException(422, f'OCR 처리에 실패했습니다: {exc}') from exc
                mode='OCR'
            row={key:'' for key in KEYS}
            for line in text.splitlines():
                match=re.match(r'^\s*([a-z_]+)\s*[:：]\s*(.*?)\s*$',line,re.I)
                if match and match.group(1).lower() in row: row[match.group(1).lower()]=match.group(2).strip()
            if not row['sku'] and not row['name']:
                raise HTTPException(422, f'{page.number+1}페이지에서 상품 정보를 찾지 못했습니다. 샘플 PDF의 필드 형식을 확인하세요.')
            row['image']=''
            images=page.get_images(full=True)
            if images and all(rect.width * rect.height < page.rect.width * page.rect.height / 2 for rect in page.get_image_rects(images[0][0])):
                try:
                    raw=doc.extract_image(images[0][0])['image']
                    im=Image.open(io.BytesIO(raw)); im.thumbnail((350,350)); out=io.BytesIO(); im.convert('RGB').save(out,format='PNG'); row['image']='data:image/png;base64,'+encoded(out.getvalue())
                except Exception: pass
            rows.append(row); modes.append(mode)
    finally: doc.close()
    return rows,modes


async def import_files(files, revision):
    if not 1 <= len(files) <= 10:
        raise HTTPException(400, 'PDF는 한 번에 1~10개까지 선택할 수 있습니다.')
    if revision < 0:
        raise HTTPException(400, '작업 버전이 올바르지 않습니다.')
    all_rows=[]; all_modes=[]; sources=[]; total=0
    for index,file in enumerate(files):
        name=Path((file.filename or 'document.pdf').replace('\\','/')).name
        if not name or len(name)>255:
            raise HTTPException(400, 'PDF 파일 이름을 확인하세요.')
        data=await file.read(MAX_PDF+1); total+=len(data)
        if len(data)>MAX_PDF or total>MAX_BATCH:
            raise HTTPException(400, 'PDF는 파일당 20MB, 전체 40MB 이하여야 합니다.')
        try:
            rows,modes=extract_pdf(data)
        except HTTPException as exc:
            raise HTTPException(exc.status_code, f'{name}: {exc.detail}') from exc
        for page,row in enumerate(rows,1):
            row['source_index']=index; row['source_page']=page
        all_rows.extend(rows); all_modes.extend(modes); sources.append((name,data))
        check_rows(all_rows)
    payload=encoded(json.dumps(all_rows,ensure_ascii=False).encode())
    first_name=encoded(sources[0][0].encode()); first_pdf=encoded(sources[0][1])
    values=','.join(f"({index},convert_from(decode('{encoded(name.encode())}','base64'),'UTF8'),decode('{encoded(data)}','base64'))" for index,(name,data) in enumerate(sources))
    query=f"""BEGIN;
      CREATE TEMP TABLE changed_revision (revision integer) ON COMMIT DROP;
      WITH changed AS (UPDATE label_workspace SET products=convert_from(decode('{payload}','base64'),'UTF8')::jsonb,
        source_name=convert_from(decode('{first_name}','base64'),'UTF8'),source_pdf=decode('{first_pdf}','base64'),
        revision=revision+1,updated_at=now() WHERE id=1 AND revision={int(revision)} RETURNING revision)
      INSERT INTO changed_revision SELECT revision FROM changed;
      DELETE FROM label_source_files WHERE EXISTS (SELECT 1 FROM changed_revision);
      INSERT INTO label_source_files(position,name,data) SELECT v.position,v.name,v.data FROM (VALUES {values}) AS v(position,name,data)
        WHERE EXISTS (SELECT 1 FROM changed_revision);
      SELECT revision FROM changed_revision;
      COMMIT;"""
    out=sql(query)
    if not out: raise HTTPException(409,'다른 화면에서 작업이 변경되었습니다. 새로고침 후 다시 확인하세요.')
    return {'rows':all_rows,'modes':all_modes,'sources':[{'index':i,'name':name} for i,(name,_) in enumerate(sources)],'revision':int(out)}


@app.post('/api/import')
async def import_pdf(file: UploadFile = File(...), revision: int = 0):
    return await import_files([file],revision)


@app.post('/api/import-batch')
async def import_batch(files: list[UploadFile] = File(...), revision: int = 0):
    return await import_files(files,revision)


class PrintJob(Workspace):
    pass


class RenderJob(PrintJob):
    index: int | None = Field(default=None, ge=0)


def validate_print(job):
    check_rows(job.rows)
    if not job.rows: raise HTTPException(400,'상품이 없습니다.')
    counts=[]; seen=set()
    for r in job.rows:
        if any(not r.get(k,'').strip() for k in ['sku','name','price_krw','spec','origin','caution','age']) or r.get('kc_required') not in ('예','아니요') or (r['kc_required']=='예' and not r.get('kc','').strip()): raise HTTPException(400,'필수 정보와 KC 대상 여부를 확인하세요.')
        if r['sku'] in seen or not r['sku'].isascii() or not r['price_krw'].isdigit(): raise HTTPException(400,'SKU 또는 가격을 확인하세요.')
        seen.add(r['sku'])
        if not r.get('invoice_qty','').isdigit() or not r.get('label_qty','').isdigit() or int(r['invoice_qty']) != int(r['label_qty']) or int(r['label_qty']) < 1: raise HTTPException(400,'인보이스와 라벨 수량을 확인하세요.')
        counts.append(int(r['label_qty']))
    if sum(counts)>1000: raise HTTPException(400,'최대 1,000장까지 생성할 수 있습니다.')
    return counts


MM = 72/25.4
SHEET_MARGIN = 10*MM
SHEET_GAP = 3*MM
ALIGN = {'left': 0, 'center': 1, 'right': 2}
FIELD_NAMES = {'name': '상품명', 'sku': 'SKU', 'price_krw': '가격', 'spec': '규격 / 재질', 'origin': '원산지', 'age': '사용 연령', 'kc': 'KC 번호', 'caution': '주의사항', 'static': '고정 문구'}
_overflow_font = None


def sheet_grid(layout):
    """Label size in points and how many labels fit on one A4 page."""
    width=layout.width*MM; height=layout.height*MM
    columns=int((595-2*SHEET_MARGIN+SHEET_GAP)//(width+SHEET_GAP)); lines=int((842-2*SHEET_MARGIN+SHEET_GAP)//(height+SHEET_GAP))
    return width, height, columns, lines


def slot_value(key, text, r):
    value = text if key == 'static' else r.get(key, '')
    if key == 'price_krw' and value.isdigit(): value = f'{int(value):,}원'
    return value


def default_text(r):
    price = r.get('price_krw', '')
    parts=[r.get('name', ''),f"규격 / 재질: {r.get('spec', '')}",f"원산지: {r.get('origin', '')}  |  사용 연령: {r.get('age', '')}"]
    if r.get('kc_required')=='예': parts.append('KC 번호: '+r.get('kc', ''))
    parts += ['주의: '+r.get('caution', ''),f"{int(price):,}원  |  {r.get('sku', '')}" if price.isdigit() else f"{price}  |  {r.get('sku', '')}"]
    return '\n'.join(parts)


def show_overflow(page, box, content, size, align):
    """Preview only: mark a box whose text does not fit and draw the part that does."""
    global _overflow_font
    page.draw_rect(box, color=(.82,.16,.16), fill=(1,.9,.9), fill_opacity=.6, width=.8)
    if _overflow_font is None: _overflow_font = fitz.Font(fontfile=str(font_path()))
    writer = fitz.TextWriter(page.rect)
    try: writer.fill_textbox(box, content, font=_overflow_font, fontsize=size, lineheight=1.2, align=align, warn=None)
    except Exception: return
    writer.write_text(page, color=(.62,.1,.1))


def draw_label(page, rect, layout, r, strict=True):
    """Draw one label. Strict mode stops at the first overflow; otherwise overflows are marked and returned."""
    issues = []
    sku = r.get('sku', '')
    def place(box, content, size, align, problem, issue):
        if page.insert_textbox(box, content, fontname='korean', fontsize=size, lineheight=1.2, align=align) >= 0: return
        if strict: raise HTTPException(400, problem)
        issues.append(issue); show_overflow(page, box, content, size, align)
    x, y = rect.x0, rect.y0
    page.draw_rect(rect,color=(.72,.75,.8),width=.4,dashes='[2 2] 0')
    if layout.grid is not None:
        for index, cell in enumerate(layout.grid.cells):
            gx=x+sum(layout.grid.cols[:cell.col])*MM
            gy=y+sum(layout.grid.rows[:cell.row])*MM
            gw=sum(layout.grid.cols[cell.col:cell.col+cell.col_span])*MM
            gh=sum(layout.grid.rows[cell.row:cell.row+cell.row_span])*MM
            box=fitz.Rect(gx,gy,gx+gw,gy+gh)
            page.draw_rect(box,color=(.55,.58,.62),width=.4)
            value=slot_value(cell.key, cell.text, r)
            if cell.key=='empty' or (not value and cell.key!='static'): continue
            content=cell.label+value
            if not content: continue
            place(box+(1*MM,1*MM,-1*MM,-1*MM), content, cell.font_size or layout.font_size, ALIGN[cell.align],
                  f"{sku}의 {cell.row+1}행 {cell.col+1}열에 글자가 들어가지 않습니다. 셀을 키우거나 글자 크기를 줄여 주세요.",
                  {'kind': 'cell', 'index': index, 'message': f'{cell.row+1}행 {cell.col+1}열에 글자가 들어가지 않습니다.'})
    elif layout.elements is None:
        place(rect + (4*MM,3*MM,-4*MM,-3*MM), default_text(r), layout.font_size, 0,
              f"{sku}의 글자가 라벨에 들어가지 않습니다. 크기를 키우거나 글자 크기를 줄여 주세요.",
              {'kind': 'label', 'index': None, 'message': '글자가 라벨에 들어가지 않습니다.'})
    else:
        for index, element in enumerate(layout.elements):
            value = slot_value(element.key, element.text, r)
            if not value and element.key != 'static': continue
            content = element.label + value
            if not content: continue
            box=fitz.Rect(x+element.x*MM,y+element.y*MM,x+(element.x+element.width)*MM,y+(element.y+element.height)*MM)
            place(box, content, layout.font_size, ALIGN[element.align],
                  f"{sku}의 {element.key} 항목에 글자가 들어가지 않습니다. 항목 크기를 키우거나 글자 크기를 줄여 주세요.",
                  {'kind': 'element', 'index': index, 'message': f'{FIELD_NAMES[element.key]} 블록에 글자가 들어가지 않습니다.'})
    return issues


def new_sheet(doc):
    page=doc.new_page(width=595,height=842); page.insert_font(fontname='korean',fontfile=str(font_path()))
    return page


def output_pdf(job):
    counts=validate_print(job)
    doc=fitz.open()
    try:
        for r,count in zip(job.rows,counts):
            layout=Layout.model_validate(r.get('layout',job.settings.model_dump(exclude_none=True)))
            slots = layout.grid.cells if layout.grid else layout.elements
            if slots is not None and r['kc_required']=='예' and not any(item.key=='kc' for item in slots):
                raise HTTPException(400, f"{r['sku']}의 템플릿에 KC 번호 항목을 추가하세요.")
            width, height, columns, lines = sheet_grid(layout)
            if not columns or not lines:
                raise HTTPException(400,f"{r['sku']}의 라벨 규격이 A4 인쇄 영역을 벗어납니다.")
            for pos in range(count):
                slot=pos%(columns*lines)
                if slot==0: page=new_sheet(doc)
                x=SHEET_MARGIN+(slot%columns)*(width+SHEET_GAP); y=SHEET_MARGIN+(slot//columns)*(height+SHEET_GAP)
                draw_label(page, fitz.Rect(x,y,x+width,y+height), layout, r)
        return doc.tobytes(garbage=4,deflate=True)
    finally:
        doc.close()


class TemplatePreview(BaseModel):
    layout: Layout
    row: dict[str, str] = Field(default_factory=dict)
    view: Literal['label', 'sheet'] = 'label'
    format: Literal['png', 'pdf'] = 'png'


@app.post('/api/template-preview')
def template_preview(job: TemplatePreview):
    """Render a template draft with one product without saving it. Overflows are marked, not rejected."""
    if len(job.row) > 30 or any(len(key) > 40 or len(value) > 500 for key, value in job.row.items()):
        raise HTTPException(400, '미리보기 상품 정보가 올바르지 않습니다.')
    row = {key: job.row.get(key, '') for key in KEYS} if job.row else dict(zip(KEYS, SAMPLES[0]))
    layout = job.layout
    width, height, columns, lines = sheet_grid(layout)
    if not columns or not lines:
        raise HTTPException(400, '라벨 규격이 A4 인쇄 영역을 벗어납니다.')
    doc = fitz.open()
    try:
        page = new_sheet(doc)
        count = columns*lines if job.view == 'sheet' else 1
        issues = []
        for slot in range(count):
            x=SHEET_MARGIN+(slot%columns)*(width+SHEET_GAP); y=SHEET_MARGIN+(slot//columns)*(height+SHEET_GAP)
            found = draw_label(page, fitz.Rect(x,y,x+width,y+height), layout, row, strict=False)
            if slot == 0: issues = found
        slots = layout.grid.cells if layout.grid else layout.elements
        if slots is not None and row.get('kc_required') == '예' and not any(item.key == 'kc' for item in slots):
            issues.append({'kind': 'layout', 'index': None, 'message': 'KC 대상 상품입니다. KC 번호 항목이 없으면 출력할 수 없습니다.'})
        if job.format == 'pdf':
            return Response(doc.tobytes(garbage=4, deflate=True), media_type='application/pdf', headers={'Content-Disposition': 'inline; filename="template-preview.pdf"'})
        if job.view == 'label':
            clip = fitz.Rect(SHEET_MARGIN, SHEET_MARGIN, SHEET_MARGIN+width, SHEET_MARGIN+height) + (-2*MM, -2*MM, 2*MM, 2*MM)
            scale = max(2, min(8, 1600/clip.width))
        else:
            clip, scale = page.rect, 1.6
        png = page.get_pixmap(matrix=fitz.Matrix(scale, scale), clip=clip, alpha=False).tobytes('png')
    finally:
        doc.close()
    return {'image': 'data:image/png;base64,' + encoded(png), 'warnings': issues, 'columns': columns, 'lines': lines}


def check_saved(job):
    current = workspace()
    if current['revision'] != job.revision or current['rows'] != job.rows or current['settings'] != job.settings.model_dump(exclude_none=True):
        raise HTTPException(409, '저장된 데이터와 화면이 다릅니다. 저장 후 다시 시도하세요.')


class PreflightJob(Workspace):
    indices: list[int] = Field(min_length=1, max_length=200)


@app.post('/api/preflight')
def preflight(job: PreflightJob):
    check_saved(job)
    if len(set(job.indices)) != len(job.indices) or any(i < 0 or i >= len(job.rows) for i in job.indices):
        raise HTTPException(400, '선택한 상품을 확인하세요.')
    selected = [job.rows[i] for i in job.indices]
    counts = validate_print(PrintJob(revision=job.revision, rows=selected, settings=job.settings))
    errors = []
    for row in selected:
        try:
            sample = {**row, 'invoice_qty': '1', 'label_qty': '1'}
            output_pdf(PrintJob(revision=job.revision, rows=[sample], settings=job.settings))
        except HTTPException as exc:
            if exc.status_code != 400:
                raise
            errors.append(exc.detail)
    return {'errors': errors, 'count': sum(counts)}


@app.post('/api/render')
def render_pdf(job: RenderJob):
    check_saved(job)
    if job.index is not None:
        if job.index>=len(job.rows): raise HTTPException(404,'상품을 찾을 수 없습니다.')
        job=PrintJob(revision=job.revision,rows=[job.rows[job.index]],settings=job.settings)
    return Response(output_pdf(job),media_type='application/pdf',headers={'Content-Disposition':'attachment; filename="labels.pdf"'})


class PreviewJob(Workspace):
    index: int = Field(ge=0)


@app.post('/api/preview')
def preview_pdf(job: PreviewJob):
    check_saved(job)
    if job.index >= len(job.rows):
        raise HTTPException(404, '상품을 찾을 수 없습니다.')
    row = {**job.rows[job.index], 'invoice_qty': '1', 'label_qty': '1'}
    pdf = output_pdf(PrintJob(revision=job.revision, rows=[row], settings=job.settings))
    return Response(pdf, media_type='application/pdf', headers={'Content-Disposition': 'inline; filename="label-preview.pdf"'})


@app.get('/api/sample-design.pdf')
def sample_design(kind: Literal['grid', 'free', 'scan'] = 'grid'):
    names = {'grid': 'label-design-grid.pdf', 'free': 'label-design-free.pdf', 'scan': 'label-design-scan.pdf'}
    return Response(template_import.sample_design(kind), media_type='application/pdf', headers={'Content-Disposition': f'attachment; filename="{names[kind]}"'})


@app.post('/api/template-import')
async def template_import_file(file: UploadFile = File(...)):
    """Analyse a .pdf or PDF-compatible .ai label design and return a template draft. Nothing is saved."""
    name = Path((file.filename or 'design.pdf').replace('\\', '/')).name
    if not name or len(name) > 255:
        raise HTTPException(400, '파일 이름을 확인하세요.')
    data = await file.read(MAX_PDF + 1)
    if len(data) > MAX_PDF:
        raise HTTPException(400, '디자인 파일은 20MB 이하여야 합니다.')
    try:
        result = template_import.analyze(data, name, recognize_image)
    except template_import.DesignError as exc:
        raise HTTPException(400, str(exc)) from exc
    except Exception as exc:
        raise HTTPException(422, f'디자인 파일을 분석하지 못했습니다: {exc}') from exc
    try:
        layout = Layout.model_validate(result['template']['layout'])
    except ValidationError as exc:
        raise HTTPException(422, '템플릿 초안을 만들지 못했습니다: ' + exc.errors()[0]['msg'].replace('Value error, ', '')) from exc
    check = template_preview(TemplatePreview(layout=layout))
    result['steps'].append({'title': '인쇄 검사', 'status': 'warn' if check['warnings'] else 'ok',
                            'detail': ('예시 상품으로 그렸을 때 ' + ', '.join(w['message'] for w in check['warnings'])) if check['warnings'] else '예시 상품으로 실제 PDF를 그려 글자 넘침이 없는지 확인했습니다.'})
    result['source_image'] = 'data:image/png;base64,' + encoded(result['source_image'])
    result['preview'] = check['image']
    return result


@app.get('/api/sample.xlsx')
def sample_xlsx():
    return Response(excel_import.sample_workbook(), media_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                    headers={'Content-Disposition': 'attachment; filename="sample_products.xlsx"'})


@app.get('/api/sample-products.csv')
def sample_products_csv():
    return Response(excel_import.sample_csv(), media_type='text/csv; charset=utf-8', headers={'Content-Disposition': 'attachment; filename="sample_products.csv"'})


@app.post('/api/import-table')
async def import_table(file: UploadFile = File(...), sheet: str | None = None):
    """Read an .xlsx or .csv product list and suggest a column mapping. Nothing is saved until the browser imports the rows."""
    name = Path((file.filename or 'products.xlsx').replace('\\', '/')).name
    if not name or len(name) > 255:
        raise HTTPException(400, '파일 이름을 확인하세요.')
    data = await file.read(excel_import.MAX_XLSX + 1)
    try:
        return excel_import.read_workbook(data, name, sheet)
    except excel_import.ExcelError as exc:
        raise HTTPException(400, str(exc)) from exc
