"""Locate the Korean TTF font used for PDF rendering and layout inspection."""
import os
from pathlib import Path

from app.core.paths import PDF_DEMO, PROJECT_ROOT


def font_path() -> Path:
    candidates = [
        os.getenv('KOREAN_FONT', '').strip(),
        PROJECT_ROOT / 'assets' / 'NanumGothic.ttf',
        Path('/usr/share/fonts/truetype/nanum/NanumGothic.ttf'),
        Path('/usr/share/fonts/nanum/NanumGothic.ttf'),
        PDF_DEMO / 'assets' / 'NanumGothic.ttf',
    ]
    for candidate in candidates:
        if not candidate:
            continue
        path = Path(candidate)
        if path.is_file():
            return path
    raise RuntimeError(
        '한글 폰트(NanumGothic.ttf)를 찾을 수 없습니다. KOREAN_FONT 환경 변수나 fonts-nanum 패키지를 확인하세요.'
    )


__all__ = ['font_path']
