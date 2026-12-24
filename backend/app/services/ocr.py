"""Standalone RapidOCR engine pinned to local PP-OCRv6 det + PP-OCRv5 Korean rec ONNX models."""
from functools import lru_cache
import hashlib
import os
from pathlib import Path
import threading

import numpy as np

from app.core.paths import MODELS, PDF_DEMO

DET_MODEL = 'PP-OCRv6_det_small.onnx'
DET_SHA256 = '090f04abcd9d9a7498bc4ebf677e4cb9bdce1fe4197ddb7e529f1ef44e1ff94f'
REC_MODEL = 'korean_PP-OCRv5_rec_mobile.onnx'
REC_SHA256 = 'cd6e2ea50f6943ca7271eb8c56a877a5a90720b7047fe9c41a2e541a25773c9b'

ENGINE_LOCK = threading.Lock()
MIN_SCORE = 0.5
CONFIDENCE_SCALE = 100.0
LINE_WORD_SOURCE = 'RapidOCR line detection'
WORD_BOX_SOURCE = 'RapidOCR word timestep'


def _verify_model(path: Path, expected_sha256: str, label: str) -> Path:
    try:
        with path.open('rb') as model:
            digest = hashlib.file_digest(model, 'sha256').hexdigest()
    except OSError as exc:
        raise RuntimeError(f'{label} 파일을 읽을 수 없습니다. python3 models/download_model.py 를 실행하세요.') from exc
    if digest != expected_sha256:
        raise RuntimeError(f'{label} 파일이 손상되었습니다. python3 models/download_model.py 를 실행하세요.')
    return path


@lru_cache(maxsize=1)
def detector_model() -> Path:
    return _verify_model(MODELS / DET_MODEL, DET_SHA256, 'OCR 탐지 모델')


@lru_cache(maxsize=1)
def recognizer_model() -> Path:
    primary = MODELS / REC_MODEL
    candidate = primary if primary.is_file() else PDF_DEMO / 'models' / REC_MODEL
    return _verify_model(candidate, REC_SHA256, 'OCR 한글 인식 모델')


@lru_cache(maxsize=1)
def get_engine():
    """Build the RapidOCR det+rec engine once, pinned to local ONNX files."""
    det_path = detector_model()
    rec_path = recognizer_model()
    from rapidocr import EngineType, LangDet, LangRec, ModelType, OCRVersion, RapidOCR

    count = len(os.sched_getaffinity(0)) if hasattr(os, 'sched_getaffinity') else (os.cpu_count() or 1)
    return RapidOCR(params={
        'Global.use_cls': False,
        'Global.max_side_len': 4096,
        'Global.log_level': 'warning',
        'Global.return_word_box': True,
        'Det.engine_type': EngineType.ONNXRUNTIME,
        'Det.lang_type': LangDet.MULTI,
        'Det.model_type': ModelType.SMALL,
        'Det.ocr_version': OCRVersion.PPOCRV6,
        'Det.model_path': str(det_path),
        'Det.limit_side_len': 1600,
        'Det.limit_type': 'max',
        'Rec.engine_type': EngineType.ONNXRUNTIME,
        'Rec.lang_type': LangRec.KOREAN,
        'Rec.model_type': ModelType.MOBILE,
        'Rec.ocr_version': OCRVersion.PPOCRV5,
        'Rec.model_path': str(rec_path),
        'EngineConfig.onnxruntime.intra_op_num_threads': min(4, count),
        'EngineConfig.onnxruntime.inter_op_num_threads': 1,
    })


def _quad_bounds(quad) -> list[float]:
    points = np.asarray(quad, dtype=float).reshape(-1, 2)
    x0, y0 = points.min(axis=0).tolist()
    x1, y1 = points.max(axis=0).tolist()
    return [x0, y0, x1, y1]


def _words_for_line(line_words, line_bbox: list[float], confidence: float | None) -> list[dict]:
    words: list[dict] = []
    for entry in line_words or []:
        if not (isinstance(entry, (list, tuple)) and len(entry) >= 3):
            continue
        word_text = ' '.join(str(entry[0]).split())
        if not word_text:
            continue
        word_conf = entry[1]
        words.append({
            'text': word_text,
            'image_bbox': _quad_bounds(entry[2]),
            'confidence': round(float(word_conf) * CONFIDENCE_SCALE, 1) if word_conf is not None else None,
            'coordinate_source': WORD_BOX_SOURCE,
        })
    if words:
        return words
    return [{
        'text': None,
        'image_bbox': [int(round(v)) for v in line_bbox],
        'confidence': round(confidence, 1) if confidence is not None else None,
        'coordinate_source': LINE_WORD_SOURCE,
    }]


def recognize_image(image: np.ndarray) -> tuple[list[dict], int]:
    """Run one detection+recognition pass over a prepared grayscale image."""
    with ENGINE_LOCK:
        engine = get_engine()
        result = engine(image)

    boxes = result.boxes
    if boxes is None:
        return [], 0

    txts = result.txts or ()
    scores = result.scores or ()
    word_results = getattr(result, 'word_results', None) or ()

    lines: list[dict] = []
    dropped = 0
    for index, polygon in enumerate(boxes):
        raw = txts[index] if index < len(txts) else ''
        text = ' '.join(str(raw).split())
        score = scores[index] if index < len(scores) else None
        if not text or (score is not None and float(score) < MIN_SCORE):
            dropped += 1
            continue
        polygon = np.asarray(polygon, dtype=float)
        x0, y0 = polygon.min(axis=0).tolist()
        x1, y1 = polygon.max(axis=0).tolist()
        line_bbox = [x0, y0, x1, y1]
        confidence = float(score) * CONFIDENCE_SCALE if score is not None else None
        line_words = word_results[index] if index < len(word_results) else None
        lines.append({
            'text': text,
            'polygon': polygon.tolist(),
            'image_bbox': line_bbox,
            'confidence': round(confidence, 1) if confidence is not None else None,
            'words': _words_for_line(line_words, line_bbox, confidence),
        })
    return lines, dropped
