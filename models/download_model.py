"""Download and verify the label demo's RapidOCR ONNX models."""
import hashlib
from pathlib import Path
import shutil
import tempfile
from urllib.request import urlopen

MODELS_DIR = Path(__file__).resolve().parent
MODELS = (
    (
        'PP-OCRv6_det_small.onnx',
        'https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv6/det/PP-OCRv6_det_small.onnx',
        '090f04abcd9d9a7498bc4ebf677e4cb9bdce1fe4197ddb7e529f1ef44e1ff94f',
        'PP-OCRv6 small 탐지 모델',
    ),
    (
        'korean_PP-OCRv5_rec_mobile.onnx',
        'https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv5/rec/korean_PP-OCRv5_rec_mobile.onnx',
        'cd6e2ea50f6943ca7271eb8c56a877a5a90720b7047fe9c41a2e541a25773c9b',
        'PP-OCRv5 mobile 한글 인식 모델',
    ),
)


def _sha256(path: Path) -> str:
    with path.open('rb') as model:
        return hashlib.file_digest(model, 'sha256').hexdigest()


def ensure_model(filename: str, url: str, expected_sha256: str, label: str) -> None:
    target = MODELS_DIR / filename
    if target.is_file() and _sha256(target) == expected_sha256:
        print(f'{label} 확인됨 ({filename}).', flush=True)
        return
    print(f'{label}을(를) 내려받습니다 ({filename}).', flush=True)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as output:
            temporary = Path(output.name)
            with urlopen(url, timeout=120) as response:
                shutil.copyfileobj(response, output)
        if _sha256(temporary) != expected_sha256:
            raise RuntimeError(f'{label}의 무결성 검증에 실패했습니다 ({filename}).')
        temporary.replace(target)
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


if __name__ == '__main__':
    for spec in MODELS:
        ensure_model(*spec)
