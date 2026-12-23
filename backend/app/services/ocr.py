"""RapidOCR for the label demo, with a pinned PP-OCRv6 detector."""
from functools import lru_cache
import hashlib
from app.core import vendor  # noqa: F401  (puts korean-pdf-demo on sys.path)
from app.core.paths import MODELS

from backend.ocr_engine import recognize_image as _recognize_image  # noqa: E402


@lru_cache(maxsize=1)
def detector_model():
    path = MODELS / 'PP-OCRv6_det_small.onnx'
    try:
        with path.open('rb') as model:
            digest = hashlib.file_digest(model, 'sha256').hexdigest()
    except OSError as exc:
        raise RuntimeError('OCR 탐지 모델 파일을 읽을 수 없습니다. python3 models/download_model.py 를 실행하세요.') from exc
    if digest != '090f04abcd9d9a7498bc4ebf677e4cb9bdce1fe4197ddb7e529f1ef44e1ff94f':
        raise RuntimeError('OCR 탐지 모델 파일이 손상되었습니다. python3 models/download_model.py 를 실행하세요.')
    return path


def recognize_image(image):
    return _recognize_image(image, detector_model=detector_model())
