"""Product row fields, sample data and validation."""
from fastapi import HTTPException
from pydantic import ValidationError

from app.schemas.layout import Layout

KEYS = ['sku', 'name', 'price_krw', 'spec', 'origin', 'caution', 'age', 'kc', 'invoice_qty', 'label_qty', 'kc_required']
LABEL_COPY = 'label_copy'
SAMPLES = [
    ['GD-2601-KR','윈터 베어 아크릴 키링','12000','아크릴, 스틸 / 45x60mm','대한민국','화기 주의, 보호 필름 제거 후 사용','14세 이상','','120','120','아니요'],
    ['GD-2602-KR','코지 코튼 에코백 (아이보리)','24000','면 100% / 360x400mm','대한민국','찬물 단독 손세탁 권장','14세 이상','','80','80','아니요'],
    ['GD-2603-KR','세라믹 머그컵 350ml','18000','도자기제 / 350ml','대한민국','급격한 온도 변화 주의','14세 이상','','100','100','아니요'],
    ['GD-2604-KR','홀로그램 리무버블 스티커팩','6500','PET / 6매입','대한민국','직사광선 및 습기 보관 피함','','','150','150','아니요'],
    ['GD-2605-KR','스노우 글로브 마그넷','15000','레진, 자석 / 50x50mm','중국','파손 주의','14세 이상','','60','55','아니요'],
    ['GD-2606-KR','데일리 패브릭 파우치','19500','폴리에스터 100% / 180x130mm','베트남','표백제 사용 금지','14세 이상','','90','90','아니요'],
]


def check_rows(rows):
    if len(rows) > 200:
        raise HTTPException(400, '상품은 최대 200개까지 가능합니다.')
    for row in rows:
        if not isinstance(row, dict) or any(not isinstance(row.get(k, ''), str) or len(row.get(k, '')) > 500 for k in [*KEYS, LABEL_COPY]):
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


def is_label_number(value):
    return value.isascii() and value.isdecimal()
