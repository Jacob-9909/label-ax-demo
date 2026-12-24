# 라벨 작업실

상품 정보를 검토하고 업체별 템플릿을 적용해 인쇄용 라벨 PDF를 만듭니다. 상품별 주간 실적으로 다음 주 발주량도 예측할 수 있습니다. 서버 없이 둘러보려면 [화면 예시](examples/demo.html)를 브라우저에서 엽니다.

## 아키텍처

[![React에서 상품 준비, 템플릿 적용, 인쇄를 진행하면 FastAPI가 파일을 처리하고 PostgreSQL에 작업과 PDF를 저장합니다. 발주 예측은 별도 요청으로 실행됩니다.](docs/architecture.png)](docs/architecture.png)

**라벨 인쇄**는 PostgreSQL에 저장한 상품과 배치 설정을 기준으로 진행합니다. FastAPI가 작업 버전을 확인하고 수량과 글자 넘침을 검사합니다. 생성한 PDF는 작업 이력에 저장한 뒤 브라우저로 보냅니다.

**발주량 예측**은 상품 준비 화면에서 실행합니다. 서버가 등록된 SKU와 주간 실적을 연결하고, 과거 시점별 예측 오차로 모델과 변수 조합을 비교합니다. 다음 주 예상 수량은 참고용으로 표시하며 라벨 수량을 자동으로 바꾸지 않습니다.

[PNG 크게 보기](docs/architecture.png) | [편집용 SVG](docs/architecture.svg)

## 실행

필요한 것: Python 3, `psql`, Podman과 `podman-compose`, Node.js 22 이상과 npm, 그리고 `.venv`와 OCR 모델이 준비된 `../korean-pdf-demo`.

PDF와 OCR 처리는 옆 폴더 `korean-pdf-demo`의 PyMuPDF 및 RapidOCR 엔진을 재사용합니다. 글자 위치 탐지는 PP-OCRv6 small ONNX 모델을 쓰고, 한글 인식은 `korean-pdf-demo`의 PP-OCRv5 mobile 모델을 씁니다. 최초 실행 시 `start.sh`가 약 9.5MiB의 탐지 모델을 내려받아 검증합니다. 모델은 [RapidOCR 모델 저장소](https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv6/det/PP-OCRv6_det_small.onnx)에서 제공하며 Apache-2.0 라이선스를 따릅니다. 출처와 라이선스는 `models/`에 포함되어 있습니다.

```bash
../korean-pdf-demo/.venv/bin/python -m pip install -r backend/requirements.txt
./start.sh
```

`start.sh`는 `frontend/dist`가 없거나 화면 소스보다 오래되면 `npm run build`로 화면을 먼저 빌드합니다. 의존성이 없거나 잠금 파일이 바뀌었으면 먼저 `npm ci`를 실행합니다.

http://127.0.0.1:8088 에 접속합니다. DB 컨테이너는 `podman-compose -p ax-label -f compose.yaml down`으로 끕니다. `down -v`는 데이터를 지우므로 쓰지 마세요.

## Docker Compose 배포 (사내 VM 데모)

사내 VM 1대에서 앱과 PostgreSQL을 함께 띄우려면 저장소 루트에서 `.env`를 먼저 만듭니다. 이미지 빌드 시 React 화면, OCR 실행 패키지, 한글 폰트(`fonts-nanum`), PP-OCRv6 탐지 및 PP-OCRv5 한글 인식 모델이 모두 이미지 안에 포함되므로 옆 폴더 `../korean-pdf-demo`가 필요 없습니다.

```bash
cp .env.example .env
# .env에서 POSTGRES_PASSWORD와 LABEL_INIT_ADMIN_PASSWORD를 반드시 변경하세요.
docker compose up -d --build
curl -fsS http://127.0.0.1:8088/api/health
```

상태와 로그 확인:

```bash
docker compose ps
docker compose logs -f app
```

- PostgreSQL 포트는 VM의 `127.0.0.1:55433`에만 바인딩됩니다.
- `LABEL_INIT_ADMIN_USER`와 `LABEL_INIT_ADMIN_PASSWORD`는 `label_users` 테이블이 비어 있을 때만 첫 관리자 계정을 한 번 만듭니다. 이후에는 무시됩니다.
- 폐쇄망 VM으로 옮길 때는 빌드 가능한 장비에서 `docker save`로 이미지를 묶은 뒤 VM에서 `docker load`로 불러와 `docker compose up -d --no-build`로 실행합니다.
- 백업은 `docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" "$POSTGRES_DB"' > backup.sql` 형태로 남기고, 볼륨이 지워지는 `docker compose down -v`는 사용하지 마세요.

## 작업 흐름

1. **상품 준비**에서 PDF, 엑셀 또는 CSV를 가져옵니다. 엑셀과 CSV는 열 매핑을 확인한 뒤 가져오세요. 같은 목록에서 상품 정보를 검토하고, 인보이스 수량과 라벨 수량을 조정해 저장합니다.
2. **템플릿 관리**에서 격자형 또는 자유 배치형으로 업체별 라벨 템플릿을 만듭니다. PDF 미리보기로 글자 넘침을 확인할 수 있습니다. 기존 PDF나 PDF 호환 AI 디자인도 가져올 수 있습니다.
3. **라벨 인쇄**에서 상품에 템플릿을 적용하고, 사전 검수 후 상품별 PDF를 내려받습니다.

## 관리자 현황

관리자 계정은 상단의 `관리자 현황`에서 최근 7일, 30일, 90일의 작업 요청과 PDF 생성량을 조회할 수 있습니다. 기능별 집계, 계정별 사용량, 일별 추이와 최근 작업을 제공합니다. 상단에서 계정을 고르거나 계정별 사용량 표의 이름을 누르면 선택한 계정 기준으로 집계합니다. 조회 기간은 한국 시간 기준입니다. 생성 라벨 수는 PDF에 포함된 라벨 장수이며 실제 인쇄 장수와는 다를 수 있습니다.

## 디렉터리 구조

| 경로 | 내용 |
| --- | --- |
| `backend/app/main.py` | FastAPI 앱 생성, 인증 미들웨어, 라우터 등록, 시작 시 DB 마이그레이션 |
| `backend/app/api/routes/` | 기능별 API 라우터 (계정, 작업 공간, 가져오기, 템플릿, 인쇄, 개선 요청, 관리자, 화면 파일) |
| `backend/app/services/` | 상품 가져오기, PDF 생성, OCR, 엑셀, 디자인 분석, 발주량 예측 |
| `backend/app/core/`, `db/`, `schemas/` | 인증과 이벤트 기록, DB 접근과 스키마, 요청 모델 |
| `backend/tests/` | PDF, 계정 권한, 발주량 예측 테스트 |
| `frontend/src/app/` | 라우터, 상단 메뉴, 로그인 세션, 확인 대화상자 |
| `frontend/src/features/` | 화면별 코드: `products`(상품 준비), `studio`(템플릿 관리), `printing`(라벨 인쇄), `workspace`(세 단계가 함께 쓰는 상태), `tickets`, `guide`, `admin`, `account` |
| `frontend/src/lib/` | API 클라이언트, 격자와 자유 배치 계산, 공용 타입 |
| `frontend/src/styles/` | 디자인 토큰, 기본 스타일, 공용 컴포넌트 스타일 |
| `frontend/tests/` | Vitest 단위 테스트(`unit/`), Playwright 화면 테스트(`e2e/`) |
| `models/` | OCR 탐지 모델 다운로드와 라이선스 |
| `examples/` | 서버 없이 열 수 있는 데모 |
| `docs/` | 상세 사용법과 운영 참고 사항 |

FastAPI 서버는 `/api/*`와 빌드된 React 앱(`frontend/dist`)을 함께 제공합니다. 화면 주소는 `/`(소개와 로그인), `/products`(상품 준비), `/templates`(템플릿 관리), `/labels`(라벨 인쇄), `/tickets`, `/guide`, `/admin`, `/account`, `/login`입니다. 예전 주소 `/#labels`, `/#templates`는 새 주소로 이동합니다.

## 화면 개발

```bash
./start.sh                                   # 백엔드 :8088
cd frontend && npm ci && npm run dev         # Vite 개발 서버 :5173, /api는 :8088로 전달
```

다른 백엔드를 쓰려면 `LABEL_API=http://127.0.0.1:8099 npm run dev`처럼 지정합니다. 개발 서버는 백엔드의 출처 검사를 통과하도록 `Origin` 헤더를 바꿔 전달합니다.

## 테스트

```bash
(cd backend && ../../korean-pdf-demo/.venv/bin/python -m unittest discover -s tests -t . -v)
cd frontend
npm run typecheck
npm test                                     # Vitest 단위 테스트
npm run test:e2e                             # Playwright, API는 테스트 안에서 가짜 응답으로 대체
```

Playwright는 Chromium이 필요합니다(`npx playwright install chromium`). 시스템에 `libnss3` 등이 없으면 `npx playwright install-deps chromium`으로 설치합니다.

## 로그인과 계정 관리

처음 실행할 때 서버에서 http://127.0.0.1:8088/ 을 열어 첫 관리자 아이디와 비밀번호를 등록하세요. 아이디는 영문, 숫자, 마침표, 밑줄, 하이픈으로 3~32자이며 대소문자를 구분하지 않습니다. 비밀번호는 10~128자입니다. 로그인은 최대 12시간 유지됩니다.

관리자는 상단 **내 계정**에서 계정을 만들고 비활성화하거나 다시 활성화할 수 있습니다. 비활성화하면 모든 로그인 세션이 종료됩니다. 상품 작업 공간과 템플릿은 사용자별로 분리됩니다. 템플릿 공유함에 올리면 24시간 동안 로그인한 사용자가 복사해 가져올 수 있습니다. 각 사용자는 자신의 템플릿을 삭제하고 복원할 수 있습니다. 최근 작업 이력은 관리자가 작업자별로, 일반 사용자가 본인 기록만 조회합니다. 기존 공유 데이터는 기존 관리자 계정에 연결됩니다.

## 작업 이력

운영 로그는 PostgreSQL `label_events`에 저장합니다. 로그인과 로그아웃, 주요 저장과 가져오기, 발주량 예측, PDF 생성의 결과와 처리 시간, 서버 오류 상태를 기록합니다. 이벤트는 저장 시와 서버 시작 시 90일이 지난 항목을 삭제합니다. 관리자는 `/api/events`에서 최근 1,000건을 조회하거나 DB에서 분석할 수 있습니다. 서버가 중지된 동안에는 삭제가 다음 시작까지 미뤄집니다.

## 상품 묶기, 라벨 문구, 발주량 예측

라벨 생성 화면에서 원산지, 사용 연령, KC 대상 여부와 입력된 표시 항목이 같은 상품을 확인하고 같은 템플릿을 적용할 수 있습니다. 템플릿 안의 상품명과 가격 같은 값은 상품별로 출력됩니다. 추가 문구는 원본 상품 정보로 초안을 만들고 편집해 저장합니다. 사용자 템플릿에서는 `추가 문구` 항목을 배치해야 PDF에 출력됩니다.

상품 준비에서 원하는 상품 행의 발주량 예측을 열고 엑셀 또는 CSV 실적을 올리면 해당 SKU의 결과를 볼 수 있습니다. ‘엑셀 양식 다운로드’를 누르면 최근 완료된 4주의 월요일과 선택한 SKU가 채워집니다. 첫 시트의 노란 칸에 수량을 입력하고 저장한 뒤 첨부하세요. 두 번째 시트에는 24주 실적과 다음 주 계획의 작성 예시가 있습니다. 같은 실적 파일에 포함된 다른 상품의 예측도 각 행에서 확인할 수 있습니다. 첫 줄은 `주차 시작일,SKU,발주량` 순서이며, 엑셀은 첫 번째 표시 시트를 읽습니다. 각 행은 완료된 주의 월요일, 상품 코드, 주간 발주 수량을 담습니다. SKU와 주차 조합은 한 번만 입력하고 발주가 없던 주는 0을 입력합니다.

선택 열 `행사 여부`와 `기초 재고`를 붙일 수 있습니다. 행사는 0 또는 1, 재고는 주 시작 시점의 정수 수량을 입력합니다. 마지막 실적의 바로 다음 주에만 발주량을 비워 계획 행을 추가할 수 있습니다. 예를 들어 `2026-12-14,SKU-001,120,0,180`은 실적 행이고, 다음 주 계획 행은 `2026-12-21,SKU-001,,1,160`입니다. 계획값이 없는 항목은 회귀에서 빠집니다.

연속 4주부터 선형 추세로 예측합니다. 8주부터 상품별 AutoML이 선형 추세의 학습 기간, 릿지 회귀의 시차와 규제 강도, LightGBM의 부스팅 횟수를 정해진 범위에서 탐색합니다. 행사나 재고는 계획값과 연속 12주 이력이 있으면 릿지 회귀에 사용합니다. 13주부터 시차 릿지 회귀, 16주부터 LightGBM, 56주부터 52주 전 실적도 비교합니다.

16주부터는 최근 4주 발주량의 평균, 표준편차, 전주 대비 증감량, 선형 추세를 함께 쓰는 릿지 회귀와 여기에 월 첫째 월요일 여부를 더한 회귀를 비교합니다. 64주부터는 연간 주기까지 추가한 조합도 평가합니다. 각 예측 시점 이전의 실적과 예측 대상 주의 날짜만으로 이 변수를 계산합니다.

최근 4~8주를 한 주씩 예측해 같은 기간의 평균 절대오차가 가장 작은 설정을 선택합니다. 선택한 설정으로 최신 실적까지 학습해 다음 주를 예측합니다. ‘모델별 검증 오차’에서 탐색한 조합 수와 모델별 최적 설정을 확인할 수 있습니다.

그래프의 최근 10주 사전 예측은 각 주 직전까지의 발주량으로 모델을 다시 선택해 계산합니다. 그때 확정된 행사 및 재고 계획은 알 수 없어 제외합니다. 실적 파일과 예측 결과는 저장하지 않으며, 예측을 인쇄 수량에 반영하지 않습니다.

현재 작업을 교체하면 직전 상품 목록과 설정을 작업 이력에 저장하고, 기존 상품 PDF에는 삭제 시각을 기록합니다. 템플릿 삭제도 삭제 시각을 기록해 기본 목록에서 숨깁니다. 이전 템플릿 버전, 업로드 원본과 추출 결과, 생성한 인쇄 PDF, 편집 초안과 실행 취소 기록은 PostgreSQL의 `label_history`에 보관합니다. 로그인 도입 이전 기록은 작업자 정보가 비어 있습니다.

## 주의

로컬 데모용 DB 비밀번호를 사용합니다. 백업은 별도로 관리하세요. KC 인증 유효성과 법정 표시사항은 자동으로 판단하지 않으므로 담당자가 확인해야 합니다. 기능별 자세한 설명은 [docs/DETAILS.md](docs/DETAILS.md)에 있습니다.
