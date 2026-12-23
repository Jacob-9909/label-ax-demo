"""Draw labels on A4 sheets for print PDFs and template previews."""
import fitz
from fastapi import HTTPException
from fastapi.responses import Response

from app.core.encoding import encoded
from app.core.vendor import font_path
from app.schemas.layout import Layout, TemplatePreview
from app.services.products import KEYS, LABEL_COPY, SAMPLES, check_rows, is_label_number

MM = 72/25.4
SHEET_MARGIN = 10*MM
SHEET_GAP = 3*MM
ALIGN = {'left': 0, 'center': 1, 'right': 2}
FIELD_NAMES = {'name': '상품명', 'sku': 'SKU', 'price_krw': '가격', 'spec': '규격 / 재질', 'origin': '원산지', 'age': '사용 연령', 'kc': 'KC 번호', 'caution': '주의사항', LABEL_COPY: '추가 문구', 'static': '고정 문구'}
_overflow_font = None


def validate_print(job):
    check_rows(job.rows)
    if not job.rows: raise HTTPException(400,'상품이 없습니다.')
    counts=[]; seen=set()
    for r in job.rows:
        if any(not r.get(k,'').strip() for k in ['sku','name','price_krw','spec','origin','caution','age']) or r.get('kc_required') not in ('예','아니요') or (r['kc_required']=='예' and not r.get('kc','').strip()): raise HTTPException(400,'필수 정보와 KC 대상 여부를 확인하세요.')
        if r['sku'] in seen or not r['sku'].isascii() or not is_label_number(r['price_krw']): raise HTTPException(400,'SKU 또는 가격을 확인하세요.')
        seen.add(r['sku'])
        if not is_label_number(r.get('invoice_qty','')) or not is_label_number(r.get('label_qty','')) or int(r['invoice_qty']) != int(r['label_qty']) or int(r['label_qty']) < 1: raise HTTPException(400,'인보이스와 라벨 수량을 확인하세요.')
        counts.append(int(r['label_qty']))
    if sum(counts)>1000: raise HTTPException(400,'최대 1,000장까지 생성할 수 있습니다.')
    return counts


def sheet_grid(layout): # A4 를 원하지 않을 수 있음
    """Label size in points and how many labels fit on one A4 page."""
    width=layout.width*MM; height=layout.height*MM
    columns=int((595-2*SHEET_MARGIN+SHEET_GAP)//(width+SHEET_GAP)); lines=int((842-2*SHEET_MARGIN+SHEET_GAP)//(height+SHEET_GAP))
    return width, height, columns, lines


def slot_value(key, text, r):
    value = text if key == 'static' else r.get(key, '')
    if key == 'price_krw' and is_label_number(value): value = f'{int(value):,}원'
    return value


def default_text(r): # 기본 규격은 문의 후 수정 필요
    price = r.get('price_krw', '')
    parts=[r.get('name', ''),f"규격 / 재질: {r.get('spec', '')}",f"원산지: {r.get('origin', '')}  |  사용 연령: {r.get('age', '')}"]
    if r.get('kc_required')=='예': parts.append('KC 번호: '+r.get('kc', ''))
    parts += ['주의: '+r.get('caution', ''),f"{int(price):,}원  |  {r.get('sku', '')}" if is_label_number(price) else f"{price}  |  {r.get('sku', '')}"]
    if r.get(LABEL_COPY):
        parts.append(r[LABEL_COPY])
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
            px, py = (min(MM, (length-MM)/3) for length in (gw, gh))
            place(box+(px,py,-px,-py), content, cell.font_size or layout.font_size, ALIGN[cell.align],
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
            if slots is not None and r.get(LABEL_COPY) and not any(item.key == LABEL_COPY for item in slots):
                raise HTTPException(400, f"{r['sku']}의 템플릿에 추가 문구 항목을 배치하세요.")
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


def template_preview(job: TemplatePreview):
    """Render a template draft with one product without saving it. Overflows are marked, not rejected."""
    if len(job.row) > 30 or any(len(key) > 40 or len(value) > 500 for key, value in job.row.items()):
        raise HTTPException(400, '미리보기 상품 정보가 올바르지 않습니다.')
    row = {key: job.row.get(key, '') for key in [*KEYS, LABEL_COPY]} if job.row else dict(zip(KEYS, SAMPLES[0]))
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
