"""Filesystem locations shared by the backend."""
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parents[2]
PROJECT_ROOT = BACKEND_ROOT.parent
FRONTEND_DIST = PROJECT_ROOT / 'frontend' / 'dist'
MODELS = PROJECT_ROOT / 'models'
PDF_DEMO = PROJECT_ROOT.parent / 'korean-pdf-demo'
