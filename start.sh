#!/usr/bin/env bash
set -eu
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
python="$(cd ../korean-pdf-demo && pwd)/.venv/bin/python"
if [ ! -x "$python" ]; then
  echo '먼저 korean-pdf-demo의 Python 환경을 준비하세요. README.md를 참고하세요.' >&2
  exit 1
fi
podman-compose -p ax-label -f compose.yaml up -d
for attempt in $(seq 1 60); do
  if PGPASSWORD=labels_demo pg_isready -h 127.0.0.1 -p 55433 -U labels -d labels >/dev/null 2>&1; then break; fi
  sleep 1
done
if ! PGPASSWORD=labels_demo pg_isready -h 127.0.0.1 -p 55433 -U labels -d labels >/dev/null 2>&1; then
  echo 'PostgreSQL이 준비되지 않았습니다. podman-compose 로그를 확인하세요.' >&2
  exit 1
fi
if [ ! -f models/PP-OCRv6_det_small.onnx ]; then
  "$python" models/download_model.py
fi
echo '라벨 작업실: http://127.0.0.1:8088'
exec "$python" -m uvicorn label_workspace.server:app --host 127.0.0.1 --port 8088
