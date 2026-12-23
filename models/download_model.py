"""Download and verify the label demo's PP-OCRv6 detector."""
import hashlib
from pathlib import Path
import shutil
import tempfile
from urllib.request import urlopen

TARGET = Path(__file__).resolve().parent / 'PP-OCRv6_det_small.onnx'
URL = 'https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv6/det/PP-OCRv6_det_small.onnx'
SHA256 = '090f04abcd9d9a7498bc4ebf677e4cb9bdce1fe4197ddb7e529f1ef44e1ff94f'

if __name__ == '__main__':
    print('PP-OCRv6 small 탐지 모델을 내려받습니다.', flush=True)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(dir=TARGET.parent, delete=False) as output:
            temporary = Path(output.name)
            with urlopen(URL, timeout=120) as response:
                shutil.copyfileobj(response, output)
        with temporary.open('rb') as model:
            if hashlib.file_digest(model, 'sha256').hexdigest() != SHA256:
                raise RuntimeError('OCR 탐지 모델의 무결성 검증에 실패했습니다.')
        temporary.replace(TARGET)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)
