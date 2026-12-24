#!/usr/bin/env bash
set -eu
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
python="$(cd ../korean-pdf-demo && pwd)/.venv/bin/python"
if [ ! -x "$python" ]; then
  echo '먼저 korean-pdf-demo의 Python 환경을 준비하세요. README.md를 참고하세요.' >&2
  exit 1
fi
podman-compose -p ax-label -f compose.yaml up -d postgres
for attempt in $(seq 1 60); do
  if PGPASSWORD=labels_demo pg_isready -h 127.0.0.1 -p 55433 -U labels -d labels >/dev/null 2>&1; then break; fi
  sleep 1
done
if ! PGPASSWORD=labels_demo pg_isready -h 127.0.0.1 -p 55433 -U labels -d labels >/dev/null 2>&1; then
  echo 'PostgreSQL이 준비되지 않았습니다. podman-compose 로그를 확인하세요.' >&2
  exit 1
fi
if [ ! -f models/PP-OCRv6_det_small.onnx ] || [ ! -f models/korean_PP-OCRv5_rec_mobile.onnx ]; then
  "$python" models/download_model.py
fi
# Build the React app when it is missing or older than its sources.
if [ ! -f frontend/dist/index.html ] || [ -n "$(find frontend/src frontend/public frontend/index.html frontend/package.json frontend/package-lock.json frontend/tsconfig.json frontend/tsconfig.node.json frontend/vite.config.ts -newer frontend/dist/index.html -print -quit)" ]; then
  if ! command -v npm >/dev/null 2>&1; then
    echo '화면을 빌드하려면 Node.js 22 이상과 npm이 필요합니다.' >&2
    exit 1
  fi
  if [ ! -f frontend/node_modules/.package-lock.json ] || [ frontend/package-lock.json -nt frontend/node_modules/.package-lock.json ]; then
    npm --prefix frontend ci --no-audit --no-fund
  fi
  npm --prefix frontend run build
fi
echo '라벨 작업실: http://127.0.0.1:8088'
cd backend
exec "$python" -m uvicorn app.main:app --host 127.0.0.1 --port 8088
