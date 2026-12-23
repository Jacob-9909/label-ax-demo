"""Read product PDFs (text or OCR) and replace the workspace with the result."""
import io
import json
import re
from pathlib import Path

import fitz
import numpy as np
from fastapi import HTTPException
from PIL import Image
from starlette.concurrency import run_in_threadpool

from app.core.encoding import encoded
from app.db import database as db
from app.db.history import history_insert
from app.services.ocr import recognize_image
from app.services.products import KEYS, check_rows

MAX_PDF = 20 * 1024 * 1024
MAX_BATCH = 40 * 1024 * 1024


def extract_pdf(data, records=None):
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
            mode='텍스트'; lines=[]; dropped=0
            if len(text.strip()) < 20:
                pix=page.get_pixmap(matrix=fitz.Matrix(1.5,1.5),colorspace=fitz.csRGB,alpha=False) #
                image=np.frombuffer(pix.samples,dtype=np.uint8).reshape(pix.height,pix.width,3) # 이 두 줄은 pdf 전처리 단계인가?
                try: lines,dropped=recognize_image(image); text='\n'.join(line['text'] for line in lines)
                except Exception as exc: raise HTTPException(422, f'OCR 처리에 실패했습니다: {exc}') from exc
                mode='OCR'
            if records is not None:
                records.append({'page':page.number+1,'mode':mode,'text':text,'lines':lines,'dropped':dropped})
            row={key:'' for key in KEYS}
            for line in text.splitlines():
                match=re.match(r'^\s*([a-z_]+)\s*[:：]\s*(.*?)\s*$',line,re.I)
                if match and match.group(1).lower() in row: row[match.group(1).lower()]=match.group(2).strip()
            if not row['sku'] and not row['name']: # 인식 기준 정의 필요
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


async def import_files(files, revision): # 파일 개수 더 많아져도 상관없는건지?
    if not 1 <= len(files) <= 10:
        raise HTTPException(400, 'PDF는 한 번에 1~10개까지 선택할 수 있습니다.')
    if revision < 0:
        raise HTTPException(400, '작업 버전이 올바르지 않습니다.')
    all_rows=[]; all_modes=[]; sources=[]; total=0; extraction=[]
    for index,file in enumerate(files):
        name=Path((file.filename or 'document.pdf').replace('\\','/')).name
        if not name or len(name)>255:
            raise HTTPException(400, 'PDF 파일 이름을 확인하세요.')
        data=await file.read(MAX_PDF+1); total+=len(data)
        if len(data)>MAX_PDF or total>MAX_BATCH:
            raise HTTPException(400, 'PDF는 파일당 20MB, 전체 40MB 이하여야 합니다.')
        try:
            records=[]
            rows,modes=await run_in_threadpool(extract_pdf,data,records)
        except HTTPException as exc:
            raise HTTPException(exc.status_code, f'{name}: {exc.detail}') from exc
        extraction.append({'name':name,'pages':records})
        for page,row in enumerate(rows,1):
            row['source_index']=index; row['source_page']=page
        all_rows.extend(rows); all_modes.extend(modes); sources.append((name,data))
        check_rows(all_rows)
    return await run_in_threadpool(save_import, all_rows, all_modes, sources, extraction, revision)


def save_import(all_rows, all_modes, sources, extraction, revision):
    payload=encoded(json.dumps(all_rows,ensure_ascii=False).encode())
    first_name=encoded(sources[0][0].encode())
    values=','.join(f"({index},convert_from(decode('{encoded(name.encode())}','base64'),'UTF8'),decode('{encoded(data)}','base64'))" for index,(name,data) in enumerate(sources))
    log = history_insert('product_import', {'files':extraction}, revision=revision+1,
                         when='EXISTS (SELECT 1 FROM changed_revision)')
    query=f"""BEGIN;
      CREATE TEMP TABLE changed_revision (revision integer) ON COMMIT DROP;
      WITH changed AS (UPDATE label_workspace SET products=convert_from(decode('{payload}','base64'),'UTF8')::jsonb,
        source_name=convert_from(decode('{first_name}','base64'),'UTF8'),source_pdf=NULL,
        revision=revision+1,updated_at=now(),replaced_at=now() WHERE user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND revision={int(revision)} RETURNING revision)
      INSERT INTO changed_revision SELECT revision FROM changed;
      UPDATE label_source_files SET deleted_at=now() WHERE user_id=nullif(current_setting('label.actor_id',true),'')::bigint AND deleted_at IS NULL AND EXISTS (SELECT 1 FROM changed_revision);
      INSERT INTO label_source_files(position,name,data,user_id) SELECT v.position,v.name,v.data,nullif(current_setting('label.actor_id',true),'')::bigint FROM (VALUES {values}) AS v(position,name,data)
        WHERE EXISTS (SELECT 1 FROM changed_revision);
      {log};
      SELECT revision FROM changed_revision;
      COMMIT;"""
    out=db.sql(query)
    if not out: raise HTTPException(409,'다른 화면에서 작업이 변경되었습니다. 새로고침 후 다시 확인하세요.')
    return {'rows':all_rows,'modes':all_modes,'sources':[{'index':i,'name':name} for i,(name,_) in enumerate(sources)],'revision':int(out)}
