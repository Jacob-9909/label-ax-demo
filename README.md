# 라벨 작업실 AX 데모

상품 정보를 불러와 검토하고, 업체별 라벨 템플릿을 디자인해 인쇄용 PDF를 만드는 로컬 데모입니다. 데이터는 PostgreSQL에 저장합니다. PDF와 OCR 처리는 옆 폴더 `korean-pdf-demo`의 PyMuPDF·RapidOCR 엔진을 재사용합니다.

## 실행

필요한 것: Python 3, `psql`, Podman과 `podman-compose`, 그리고 `.venv`와 OCR 모델이 준비된 `../korean-pdf-demo`.

```bash
./start.sh
```

http://127.0.0.1:8088 에 접속합니다. DB 컨테이너는 `podman-compose -p ax-label -f compose.yaml down`으로 끕니다. `down -v`는 데이터를 지우므로 쓰지 마세요.

## 작업 흐름

1. **상품 불러오기**: 상품 정보 PDF(한 쪽에 한 상품) 또는 표 파일(엑셀 .xlsx, CSV)을 불러옵니다. 표 파일은 엑셀과 CSV 모두 열 제목을 찾아 항목을 제안하고, 가져오기 전에 열 매핑을 고칠 수 있습니다.
2. **정보 검토**: 누락된 항목과 OCR 결과를 원본과 대조해 고칩니다.
3. **수량 대조**: 인보이스 수량과 라벨 수량을 비교합니다. 수량은 직접 입력합니다.
4. **템플릿 디자인**: 격자형 또는 자유 배치형으로 업체별 라벨 템플릿을 만듭니다. 실제 PDF 미리보기로 글자 넘침을 확인합니다. 기존 `.pdf`·`.ai` 디자인 파일을 분석해 초안을 만들 수도 있습니다(LLM 매핑은 규칙 기반 예시).
5. **라벨 생성**: 상품에 템플릿을 적용하고, 사전 검수 후 상품별 PDF를 내려받습니다.

## 파일

| 파일 | 내용 |
| --- | --- |
| `server.py` | FastAPI 서버, DB 저장, PDF 생성·미리보기 |
| `excel_import.py` | 엑셀·CSV의 시트·열 제목 찾기와 열 매핑 제안 |
| `template_import.py` | PDF·AI 디자인 파일을 템플릿 초안으로 변환 |
| `app.js`, `table-import.js` | 작업 단계 화면, PDF·표 파일 가져오기 |
| `studio.js`, `design-import.js` | 템플릿 디자인 화면, 파일로 템플릿 만들기 |
| `grid.js`, `geometry.js` | 격자 병합·크기 조정, 자유 배치 맞춤 |

## 테스트

```bash
../korean-pdf-demo/.venv/bin/python -m unittest -v test_server
node test_grid.js && node test_geometry.js
node test_editor.cjs   # Playwright Chromium 필요
```

## 주의

로컬 단일 사용자용 데모입니다. DB 비밀번호는 데모용이고 인증과 백업은 없습니다. KC 인증 유효성과 법정 표시사항은 자동으로 판단하지 않으므로 담당자가 확인해야 합니다. 기능별 자세한 설명은 [docs/DETAILS.md](docs/DETAILS.md)에 있습니다.
