"""Turn an existing label design (.pdf or PDF-compatible .ai) into a template draft.

Pipeline: open file -> find the label area -> read text (text layer, OCR for scans)
-> detect ruled grid lines -> map texts to product fields (LLM step) -> build a layout.

The field mapping is where an LLM API would be called. In this demo `map_fields`
returns the same JSON shape from keyword rules so the rest of the pipeline is real.
"""
import io
import re
from collections import Counter

import fitz
import numpy as np

MM = 72/25.4
FIELDS = {'name': '상품명', 'sku': 'SKU', 'price_krw': '가격', 'spec': '규격 / 재질', 'origin': '원산지', 'age': '사용 연령', 'kc': 'KC 번호', 'caution': '주의사항', 'static': '고정 문구'}
LIMITS = {'width': (40, 190), 'height': (25, 130)}

# Keyword that names the field when it starts a line ("원산지: 대한민국", "Made in Korea").
LABEL_RULES = [
    ('kc', r'KC\s*(?:인증)?\s*(?:번호)?|인증\s*번호'),
    ('origin', r'원산지|제조국|생산국|made\s+in|origin'),
    ('spec', r'재질|소재|규격|사이즈|용량|material|size'),
    ('caution', r'주의\s*사항|주의|경고|caution|warning'),
    ('age', r'사용\s*연령|권장\s*연령|연령|age'),
    ('sku', r'SKU|품번|상품\s*코드|제품\s*코드|모델\s*명?'),
    ('price_krw', r'판매가|소비자가|가격|price'),
]
# Values that identify a field without a leading label.
VALUE_RULES = [
    ('price_krw', r'^(?:₩\s*)?\d{1,3}(?:,\d{3})+\s*원?$|^\d+\s*원$', '금액 형식'),
    ('age', r'\d+\s*세\s*(?:이상|이하|미만)|\d+\s*개월', '연령 표현'),
    ('kc', r'^KC\s*[A-Z0-9-]{4,}$', 'KC 번호 형식'),
    ('sku', r'^[A-Z]{2,}[-_]?\d{2,}[-A-Z0-9]*$', '상품 코드 형식'),
    ('origin', r'^(?:대한민국|한국|중국|베트남|일본|미국|태국|인도네시아|made in .+)$', '국가명'),
]
VENDOR_HINT = re.compile(r'컴퍼니|주식회사|\(주\)|㈜|company|co\.|inc\.', re.I)

# Prompt and schema for the real LLM call. The demo sends nothing; it shows what would be sent.
LLM_INSTRUCTION = ('라벨 디자인에서 추출한 글자 목록입니다. 각 항목이 상품 데이터 필드(name, sku, price_krw, spec, origin, age, kc, caution) 중 '
                   '무엇의 값인지, 아니면 모든 상품에 같은 고정 문구(static)인지 분류하세요. 값 앞의 표기(예: "원산지: ")는 label로 분리하세요. '
                   '확신이 낮으면 confidence를 낮게 주고 reason에 근거를 적으세요.')
LLM_SCHEMA = {'items': [{'id': 'int', 'field': 'name|sku|price_krw|spec|origin|age|kc|caution|static', 'label': 'string', 'confidence': '0~1', 'reason': 'string'}]}


class DesignError(ValueError):
    """Problem with the uploaded design that the user can fix."""


def open_design(data, name):
    lower = name.lower()
    kind = 'ai' if lower.endswith('.ai') else 'pdf'
    if not lower.endswith(('.pdf', '.ai')):
        raise DesignError('PDF 또는 AI 파일만 템플릿으로 만들 수 있습니다.')
    if kind == 'ai' and not data.lstrip()[:5].startswith(b'%PDF'):
        raise DesignError('PDF 호환 정보가 없는 AI 파일입니다. Illustrator에서 "PDF 호환 파일 만들기"를 켜고 다시 저장하거나 PDF로 내보내 주세요.')
    try:
        doc = fitz.open(stream=data, filetype='pdf')
        if not doc.is_pdf or doc.needs_pass or len(doc) < 1: raise ValueError
    except Exception as exc:
        raise DesignError('파일을 열 수 없습니다. 암호가 없는 PDF 또는 PDF 호환 AI 파일인지 확인하세요.') from exc
    return doc, kind


def segments(page):
    """Horizontal and vertical line segments, including rectangle edges, in points."""
    horizontal, vertical, rects = [], [], []
    for drawing in page.get_drawings():
        for item in drawing['items']:
            if item[0] == 'l':
                a, b = item[1], item[2]
                if abs(a.y-b.y) < 0.8: horizontal.append((round((a.y+b.y)/2, 1), min(a.x, b.x), max(a.x, b.x)))
                elif abs(a.x-b.x) < 0.8: vertical.append((round((a.x+b.x)/2, 1), min(a.y, b.y), max(a.y, b.y)))
            elif item[0] == 're':
                r = item[1]
                rects.append(fitz.Rect(r))
                horizontal += [(r.y0, r.x0, r.x1), (r.y1, r.x0, r.x1)]
                vertical += [(r.x0, r.y0, r.y1), (r.x1, r.y0, r.y1)]
    return horizontal, vertical, rects


def find_label_area(page, rects, text_boxes):
    w, h = page.rect.width/MM, page.rect.height/MM
    if w <= LIMITS['width'][1]+10 and h <= LIMITS['height'][1]+10:
        return fitz.Rect(page.rect), f'페이지(아트보드) 크기 {w:.1f} × {h:.1f} mm'
    candidates = []
    for r in rects:
        rw, rh = r.width/MM, r.height/MM
        if 30 <= rw <= 200 and 20 <= rh <= 140:
            inside = sum(1 for b in text_boxes if r.contains(fitz.Point((b.x0+b.x1)/2, (b.y0+b.y1)/2)))
            if inside >= 2: candidates.append((-inside, r.y0, r.x0, r))
    if candidates:
        r = sorted(candidates, key=lambda c: c[:3])[0][3]
        return fitz.Rect(r), f'테두리 사각형 {r.width/MM:.1f} × {r.height/MM:.1f} mm (페이지 안 {len(candidates)}개 후보 중 글자가 가장 많은 것)'
    if not text_boxes:
        return fitz.Rect(page.rect), f'테두리와 글자 레이어가 없어 페이지 전체({w:.0f} × {h:.0f} mm)를 라벨로 봅니다'
    union = fitz.Rect(text_boxes[0])
    for b in text_boxes[1:]: union |= b
    return union + (-3*MM, -3*MM, 3*MM, 3*MM), '테두리가 없어 글자 영역에 3mm 여백을 더함'


def text_layer_lines(page, clip):
    lines = []
    for block in page.get_text('dict', clip=clip)['blocks']:
        for line in block.get('lines', []):
            spans = [s for s in line['spans'] if s['text'].strip()]
            if not spans: continue
            text = ' '.join(''.join(s['text'] for s in spans).replace('\u00a0', ' ').split())
            lines.append({'text': text, 'box': fitz.Rect(line['bbox']), 'size': max(s['size'] for s in spans), 'block': block['number'], 'confidence': None})
    return lines


def ocr_lines(page, clip, recognize):
    scale = 3
    pix = page.get_pixmap(matrix=fitz.Matrix(scale, scale), clip=clip, colorspace=fitz.csRGB, alpha=False)
    image = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width, 3)
    found, _ = recognize(image)
    lines = []
    for n, item in enumerate(found):
        x0, y0, x1, y1 = item['image_bbox']
        box = fitz.Rect(clip.x0+x0/scale, clip.y0+y0/scale, clip.x0+x1/scale, clip.y0+y1/scale)
        lines.append({'text': item['text'], 'box': box, 'size': round(box.height/1.25, 1), 'block': n, 'confidence': item.get('confidence')})
    return lines


def starts_with_label(text):
    return any(re.match(rf'^\s*(?:{pattern})\s*[:：]', text, re.I) for _, pattern in LABEL_RULES)


def paragraphs(lines):
    """Join wrapped lines of the same text block into one item."""
    items = []
    for line in sorted(lines, key=lambda l: (round(l['box'].y0), l['box'].x0)):
        prev = items[-1] if items else None
        if prev and prev['block'] == line['block'] and 0 <= line['box'].y0-prev['box'].y1 < line['box'].height*0.6 \
                and abs(line['box'].x0-prev['box'].x0) < 2*MM and not starts_with_label(line['text']):
            prev['text'] += ' ' + line['text']; prev['box'] |= line['box']; prev['size'] = max(prev['size'], line['size'])
        else:
            items.append({**line, 'box': fitz.Rect(line['box'])})
    return items


def cluster(values, tolerance=1.0):
    groups = []
    for v in sorted(values):
        if groups and v-groups[-1][-1] <= tolerance: groups[-1].append(v)
        else: groups.append([v])
    return [sum(g)/len(g) for g in groups]


def covered(segs, position, start, end):
    """Whether ruled segments at `position` cover most of [start, end]."""
    length = 0.0
    for at, a, b in segs:
        if abs(at-position) <= 1.2: length += max(0.0, min(b, end)-max(a, start))
    return length >= (end-start)*0.7


def detect_grid(area, horizontal, vertical):
    edge = 1.5*MM
    hs = [s for s in horizontal if area.x0-1 <= s[1] <= area.x1+1 and area.y0-1 <= s[0] <= area.y1+1]
    vs = [s for s in vertical if area.y0-1 <= s[1] <= area.y1+1 and area.x0-1 <= s[0] <= area.x1+1]
    ys = [y for y in cluster([s[0] for s in hs]) if area.y0+edge < y < area.y1-edge]
    xs = [x for x in cluster([s[0] for s in vs]) if area.x0+edge < x < area.x1-edge]
    if not xs and not ys:
        return None, '안쪽 선이 없어 자유 배치형으로 만듭니다.'

    def bounds(start, inner, end):
        out = [start]
        for v in inner:
            if v-out[-1] >= 4*MM and end-v >= 4*MM: out.append(v)
        return out + [end]
    ybounds, xbounds = bounds(area.y0, ys, area.y1), bounds(area.x0, xs, area.x1)
    rows, cols = len(ybounds)-1, len(xbounds)-1
    if rows > 8 or cols > 8:
        return None, f'선이 {rows}행 {cols}열로 너무 많아 자유 배치형으로 만듭니다.'
    parent = {(r, c): (r, c) for r in range(rows) for c in range(cols)}
    def root(k):
        while parent[k] != k: k = parent[k]
        return k
    for r in range(rows):
        for c in range(cols):
            if c and not covered(vs, xbounds[c], ybounds[r], ybounds[r+1]): parent[root((r, c))] = root((r, c-1))
            if r and not covered(hs, ybounds[r], xbounds[c], xbounds[c+1]): parent[root((r, c))] = root((r-1, c))
    groups = {}
    for k in parent: groups.setdefault(root(k), []).append(k)
    cells = []
    for members in groups.values():
        r0, r1 = min(m[0] for m in members), max(m[0] for m in members)+1
        c0, c1 = min(m[1] for m in members), max(m[1] for m in members)+1
        if (r1-r0)*(c1-c0) != len(members):
            return None, '선이 사각형 칸으로 나뉘지 않아 자유 배치형으로 만듭니다.'
        cells.append({'row': r0, 'col': c0, 'row_span': r1-r0, 'col_span': c1-c0,
                      'rect': fitz.Rect(xbounds[c0], ybounds[r0], xbounds[c1], ybounds[r1])})
    merged = sum(1 for c in cells if c['row_span'] > 1 or c['col_span'] > 1)
    note = f'가로선 {len(ys)}개, 세로선 {len(xs)}개를 찾아 {rows}행 {cols}열 격자로 만듭니다' + (f'. 선이 없는 {merged}곳은 병합했습니다.' if merged else '.')
    return {'rows': [b-a for a, b in zip(ybounds, ybounds[1:])], 'cols': [b-a for a, b in zip(xbounds, xbounds[1:])], 'cells': sorted(cells, key=lambda c: (c['row'], c['col']))}, note


def classify(text, is_largest):
    """Rule-based stand-in for the LLM: (field, label, value, confidence, reason)."""
    for key, pattern in LABEL_RULES:
        match = re.match(rf'^\s*((?:{pattern}))\s*([:：])?\s*(.+)$', text, re.I)
        if match and (match.group(2) or key == 'origin' and re.match(r'made\s+in', match.group(1), re.I) or re.match(r'^\S+\s', text)):
            label = match.group(1) + (': ' if match.group(2) else ' ')
            return key, label, match.group(3).strip(), 0.92 if match.group(2) else 0.78, f'"{match.group(1)}" 표기 뒤의 값'
    for key, pattern, reason in VALUE_RULES:
        if re.search(pattern, text, re.I):
            return key, '', text, 0.74, reason
    if is_largest:
        return 'name', '', text, 0.7, '가장 큰 글자'
    return 'static', '', text, 0.55, '상품 항목과 맞는 표기가 없어 고정 문구로 유지'


def map_fields(items):
    """LLM step. Replace the body with an API call that accepts `request` and returns the same `response` shape."""
    largest = max((i['size'] for i in items), default=0)
    request = {'model': '연결 예정', 'instruction': LLM_INSTRUCTION, 'response_schema': LLM_SCHEMA,
               'input': [{'id': i['id'], 'text': i['text'], 'x_mm': i['x'], 'y_mm': i['y'], 'size_pt': i['size']} for i in items]}
    response = []
    name_taken = False
    for item in items:
        field, label, value, confidence, reason = classify(item['text'], not name_taken and item['size'] >= largest-0.1)
        name_taken |= field == 'name'
        response.append({'id': item['id'], 'field': field, 'label': label, 'value': value, 'confidence': confidence, 'reason': reason})
    return request, {'items': response}


def align_in(box, rect):
    left, right = box.x0-rect.x0, rect.x1-box.x1
    if abs(left-right) < 1.5*MM and left > 1.5*MM: return 'center'
    if right < 2.5*MM and left > 4*MM: return 'right'
    return 'left'


def mm(v): return round(v/MM, 1)


def fit_tenths(sizes, total):
    """Round sizes to 0.1 mm while keeping their sum, as the grid editor expects."""
    units = round(total*10); raw = [s*units/sum(sizes) for s in sizes]; parts = [int(r) for r in raw]
    for i in sorted(range(len(raw)), key=lambda i: raw[i]-parts[i], reverse=True)[:units-sum(parts)]: parts[i] += 1
    return [p/10 for p in parts]


def analyze(data, name, recognize):
    steps = []
    doc, kind = open_design(data, name)
    try:
        page = doc[0]
        steps.append({'title': '파일 확인', 'status': 'ok', 'detail': f"{'AI(PDF 호환)' if kind == 'ai' else 'PDF'} {len(doc)}쪽" + (', 첫 페이지(아트보드)만 사용합니다.' if len(doc) > 1 else '')})
        horizontal, vertical, rects = segments(page)
        lines = text_layer_lines(page, page.rect)
        area, how = find_label_area(page, rects, [l['box'] for l in lines] if len(''.join(l['text'] for l in lines)) >= 4 else [])
        scanned = len(''.join(l['text'] for l in lines if area.intersects(l['box']))) < 4
        width, height = area.width/MM, area.height/MM
        steps.append({'title': '라벨 영역 찾기', 'status': 'ok', 'detail': how})
        if scanned:
            lines = ocr_lines(page, area, recognize)
            source = 'OCR'
            confidences = [l['confidence'] for l in lines if l['confidence'] is not None]
            steps.append({'title': '글자 추출', 'status': 'warn' if lines else 'warn', 'detail': f"텍스트 레이어가 없어 OCR로 {len(lines)}줄을 읽었습니다" + (f" (평균 신뢰도 {sum(confidences)/len(confidences):.0f}%)." if confidences else '.') + ' 원본과 대조해 주세요.'})
        else:
            lines = [l for l in lines if area.contains(fitz.Point((l['box'].x0+l['box'].x1)/2, (l['box'].y0+l['box'].y1)/2))]
            source = '텍스트 레이어'
            steps.append({'title': '글자 추출', 'status': 'ok', 'detail': f'텍스트 레이어에서 {len(lines)}줄을 읽었습니다. 글꼴 크기와 위치도 함께 가져옵니다.'})
        if not lines:
            raise DesignError('라벨 영역에서 글자를 찾지 못했습니다.')

        grid, grid_note = (None, '스캔 이미지에서는 선을 찾지 않아 자유 배치형으로 만듭니다(데모 범위).') if scanned else detect_grid(area, horizontal, vertical)
        steps.append({'title': '선·격자 감지', 'status': 'ok' if grid else 'info', 'detail': grid_note})

        # Items: one per grid cell (texts in a cell are joined) or one per paragraph.
        notes = []
        paras = paragraphs(lines)
        if grid:
            items, owner = [], []
            for index, cell in enumerate(grid['cells']):
                inside = [p for p in paras if cell['rect'].contains(fitz.Point((p['box'].x0+p['box'].x1)/2, (p['box'].y0+p['box'].y1)/2))]
                if not inside: continue
                if len(inside) > 1: notes.append(f"{cell['row']+1}행 {cell['col']+1}열의 글 {len(inside)}개를 하나로 합쳤습니다.")
                box = fitz.Rect(inside[0]['box'])
                for p in inside[1:]: box |= p['box']
                items.append({'text': ' '.join(p['text'] for p in inside), 'box': box, 'size': max(p['size'] for p in inside), 'confidence': inside[0]['confidence']})
                owner.append(index)
        else:
            items, owner = paras[:20], list(range(min(20, len(paras))))
            if len(paras) > 20: notes.append(f'블록은 20개까지라 {len(paras)-20}개를 제외했습니다.')
        for n, item in enumerate(items):
            item.update(id=n, x=mm(item['box'].x0-area.x0), y=mm(item['box'].y0-area.y0), w=mm(item['box'].width), h=mm(item['box'].height), size=round(item['size'], 1))

        request, response = map_fields(items)
        mapped = response['items']
        product = sum(1 for m in mapped if m['field'] != 'static')
        steps.append({'title': 'LLM 항목 매핑 (예시)', 'status': 'info', 'detail': f'{len(items)}개 중 {product}개를 상품 항목, {len(items)-product}개를 고정 문구로 분류했습니다. 실제 LLM 대신 같은 형식의 규칙 결과를 사용합니다.'})

        # Scale designs that exceed the template limits; enlarge tiny ones without moving content.
        scale = min(1, LIMITS['width'][1]/width, LIMITS['height'][1]/height)
        if scale < 1: notes.append(f'라벨이 템플릿 최대 크기보다 커서 {scale*100:.0f}%로 줄였습니다.')
        out_w, out_h = max(LIMITS['width'][0], width*scale), max(LIMITS['height'][0], height*scale)
        if out_w > width*scale+0.05 or out_h > height*scale+0.05: notes.append('라벨이 최소 크기(40 × 25mm)보다 작아 오른쪽과 아래에 여백을 더했습니다.')
        sizes = Counter(round(i['size']*scale*2)/2 for i in items)
        font = max(1, min(18, sizes.most_common(1)[0][0]))

        if grid:
            rows = [r/MM*scale for r in grid['rows']]; cols = [c/MM*scale for c in grid['cols']]
            rows[-1] += out_h-height*scale; cols[-1] += out_w-width*scale
            rows, cols = fit_tenths(rows, round(out_h, 1)), fit_tenths(cols, round(out_w, 1))
            if min(rows+cols) < 4:
                raise DesignError('줄인 뒤 4mm보다 좁은 칸이 생깁니다. 원본 라벨 크기를 확인해 주세요.')
            cells, slot_items = [], []
            for index, cell in enumerate(grid['cells']):
                out = {k: cell[k] for k in ('row', 'col', 'row_span', 'col_span')}
                out.update(key='empty', label='', text='', align='left', font_size=None)
                if index in owner:
                    n = owner.index(index); m = mapped[n]; item = items[n]
                    size = max(1, min(18, round(item['size']*scale*2)/2))
                    out.update(key=m['field'], label=m['label'] if m['field'] != 'static' else '', text=item['text'] if m['field'] == 'static' else '',
                               align=align_in(item['box'], cell['rect']), font_size=size if abs(size-font) > 0.4 else None)
                    slot_items.append(n)
                else:
                    slot_items.append(None)
                cells.append(out)
            layout = {'width': round(out_w, 1), 'height': round(out_h, 1), 'font_size': font, 'grid': {'rows': rows, 'cols': cols, 'cells': cells}}
            summary = f"격자형 {len(rows)}행 {len(cols)}열, 칸 {len(cells)}개 중 {sum(1 for c in cells if c['key'] != 'empty')}개에 내용"
        else:
            elements, slot_items, placed = [], [], []
            W, H = round(out_w, 1), round(out_h, 1)
            for n, item in enumerate(items):
                m = mapped[n]
                x, y = round(item['x']*scale, 1), round(item['y']*scale, 1)
                # Product values vary in length: let the block run to the next block on its right or the label edge.
                right = min([o['x']*scale for o in items if o is not item and o['x'] > item['x']+1 and o['y'] < item['y']+item['h'] and item['y'] < o['y']+o['h']] + [W-1.5])
                w = round(max(item['w']*scale+1.5, right-1-x) if m['field'] != 'static' else item['w']*scale*1.1+1.5, 1)
                w = round(min(W-x, w), 1); h = round(min(H-y, max(item['h']*scale, max(item['size']*scale, font)*0.3528*1.25)+0.8), 1)
                for other in placed:  # push down below anything it would overlap
                    if x < other[0]+other[2] and other[0] < x+w and y < other[1]+other[3] and other[1] < y+h: y = round(other[1]+other[3], 1)
                h = round(min(h, H-y), 1)
                if w < 1 or h < 1 or any(x < o[0]+o[2]-0.001 and o[0] < x+w-0.001 and y < o[1]+o[3]-0.001 and o[1] < y+h-0.001 for o in placed):
                    notes.append(f"'{item['text'][:12]}'은 자리가 없어 제외했습니다."); continue
                placed.append((x, y, w, h))
                elements.append({'key': m['field'], 'label': m['label'] if m['field'] != 'static' else '', 'text': item['text'] if m['field'] == 'static' else '',
                                 'x': x, 'y': y, 'width': w, 'height': h, 'align': 'left'})
                slot_items.append(n)
            layout = {'width': W, 'height': H, 'font_size': font, 'elements': elements}
            if len(sizes) > 1: notes.append(f'자유 배치형은 글자 크기를 하나만 쓰므로 {font}pt로 맞췄습니다.')
            summary = f'자유 배치형 블록 {len(elements)}개'
        steps.append({'title': '템플릿 초안 만들기', 'status': 'warn' if notes else 'ok', 'detail': f'{summary}, 기본 글자 {font}pt. ' + ' '.join(notes)})

        clip = area
        zoom = max(1, min(6, 1100/max(1, clip.width)))
        source_image = page.get_pixmap(matrix=fitz.Matrix(zoom, zoom), clip=clip, alpha=False).tobytes('png')
        vendor = next((re.sub(r'^[^:：]{1,8}[:：]\s*', '', i['text']) for i, m in zip(items, mapped) if m['field'] == 'static' and VENDOR_HINT.search(i['text'])), '')
        stem = re.sub(r'\.(pdf|ai)$', '', name, flags=re.I)[:90]
        public = [{k: i[k] for k in ('id', 'text', 'x', 'y', 'w', 'h', 'size', 'confidence')} | {k: m[k] for k in ('field', 'label', 'value', 'reason')} | {'score': m['confidence']}
                  for i, m in zip(items, mapped)]
        return {'file': {'name': name, 'kind': kind, 'pages': len(doc), 'text_source': source},
                'label': {'width': round(width, 1), 'height': round(height, 1)},
                'steps': steps, 'items': public, 'mode': 'grid' if grid else 'free',
                'template': {'vendor': vendor[:100], 'name': stem or '가져온 템플릿', 'layout': layout}, 'slot_items': slot_items,
                'llm': {'simulated': True, 'request': request, 'response': response},
                'source_image': source_image}
    finally:
        doc.close()


def sample_design(kind):
    """Demo label designs: a ruled grid, a free layout, and a scanned copy of the grid."""
    if kind == 'free':
        doc = fitz.open(); page = doc.new_page(width=100*MM, height=60*MM)
        rows = [((5, 4, 70, 11), '코지 코튼 에코백', 12), ((5, 14, 60, 19), '소재: 면 100% (10수)', 8), ((5, 20, 60, 25), 'Made in Korea', 8),
                ((5, 26, 60, 31), '권장 연령 14세 이상', 8), ((5, 32, 95, 37), '주의사항: 찬물 단독 손세탁 권장', 8),
                ((62, 14, 95, 21), '24,000원', 11), ((5, 46, 50, 51), 'SKU GD-2602-KR', 7), ((60, 52, 95, 56), '굿즈컴퍼니', 7)]
    else:
        doc = fitz.open(); page = doc.new_page(width=90*MM, height=52*MM)
        ys, xs = [0, 12, 22, 32, 42, 52], [0, 45, 90]
        page.draw_rect(fitz.Rect(0.4, 0.4, 90*MM-0.4, 52*MM-0.4), color=(0, 0, 0), width=.8)
        for y in ys[1:-1]: page.draw_line((0, y*MM), (90*MM, y*MM), color=(0, 0, 0), width=.5)
        for y0, y1 in [(12, 22), (22, 32), (42, 52)]: page.draw_line((45*MM, y0*MM), (45*MM, y1*MM), color=(0, 0, 0), width=.5)
        rows = [((2, 2, 88, 11), '윈터 베어 아크릴 키링', 11), ((2, 14, 44, 21), '원산지: 대한민국', 8), ((47, 14, 88, 21), '사용 연령: 14세 이상', 8),
                ((2, 24, 44, 31), '재질: 아크릴, 스틸', 8), ((47, 24, 88, 31), '12,000원', 10, 2), ((2, 34, 88, 41), '주의: 화기 주의, 보호 필름 제거 후 사용', 8),
                ((2, 44, 44, 51), '품번: GD-2601-KR', 7), ((47, 44, 88, 51), '제조: 굿즈컴퍼니', 7)]
    from backend.pdf_engine import font_path  # same Korean font as the print output
    page.insert_font(fontname='korean', fontfile=str(font_path()))
    for spec in rows:
        (x0, y0, x1, y1), text, size = spec[:3]
        page.insert_textbox(fitz.Rect(x0*MM, y0*MM, x1*MM, y1*MM), text, fontname='korean', fontsize=size, align=spec[3] if len(spec) > 3 else 0)
    if kind == 'scan':
        pix = page.get_pixmap(matrix=fitz.Matrix(4, 4), alpha=False)
        scanned = fitz.open(); out = scanned.new_page(width=page.rect.width, height=page.rect.height)
        out.insert_image(out.rect, stream=pix.tobytes('png'))
        doc.close(); doc = scanned
    data = doc.tobytes(garbage=4, deflate=True); doc.close()
    return data
