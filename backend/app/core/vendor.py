"""PDF font and OCR engine reused from the sibling korean-pdf-demo checkout.

Import this module before anything from the ``backend`` package of korean-pdf-demo.
"""
import sys

from app.core.paths import PDF_DEMO

if str(PDF_DEMO) not in sys.path:
    sys.path.insert(0, str(PDF_DEMO))

from backend.pdf_engine import font_path  # noqa: E402

__all__ = ['font_path']
