# 전자송장 · 인수증 백엔드 (Cloudflare 무료 서버 · D1)

GitHub Pages 앱(`https://zin3377.github.io/electronic-invoice/`)이 이 서버에 송장·현장·위치·서명을 저장합니다.
**무료 플랜 기준: Workers 런타임(Pages Functions/고급 모드) + D1 저장소. R2(유료 결제수단 필요)는 쓰지 않습니다.**

- API 주소: `https://electronic-invoice-api.pages.dev`
- D1 데이터베이스: `electronic-invoice` (region WNAM) — `app_state`(상태 1행) + `media`(사진·서명)
- 앱 연결: `js/config.js` 의 `API_MODE='remote'`, `API_BASE_URL`, `API_TOKEN`

## 1. 이 계정에서의 배포 방법

이 계정의 Cloudflare API 토큰에는 **Workers 직접 배포 권한이 없고 Pages 권한만** 있습니다.
그래서 같은 Workers 런타임을 **Pages 고급 모드(`pages/_worker.js`)** 로 올렸습니다. (기능·과금 동일, 무료)

```bash
cd worker
export CLOUDFLARE_API_TOKEN=<토큰> CLOUDFLARE_ACCOUNT_ID=<계정ID>

# 1) D1 생성 (최초 1회) → 나온 database_id 를 wrangler.toml 에 넣기
npx wrangler d1 create electronic-invoice

# 2) 스키마 적용
npx wrangler d1 execute electronic-invoice --remote --file=schema.sql

# 3) 배포 (Pages 프로젝트: electronic-invoice-api)
npx wrangler pages deploy pages --project-name electronic-invoice-api --branch main --commit-dirty=true
```

환경 변수(프로젝트 설정에 있음, `wrangler.toml` 아님):
| 이름 | 값 |
|---|---|
| `ADMIN_TOKEN` | 앱 공용 키 (`js/config.js` 의 `API_TOKEN` 과 같은 값) |
| `ALLOWED_ORIGIN` | `https://zin3377.github.io` |
| `GEMINI_API_KEY` | AI 송장 인식(`POST /api/ocr`)용 Gemini API 키 — 시크릿으로만 넣는다(코드·저장소 금지) |
| `DB` (D1 바인딩) | `electronic-invoice` 데이터베이스 |

> Workers 직접 배포(`wrangler deploy`)로 옮기려면 `worker/index.js` 를 `main` 으로 쓰고
> D1 바인딩·`ADMIN_TOKEN` 시크릿을 같은 값으로 넣으면 됩니다. 코드는 그대로 동작합니다.

## 2. 저장 구조

| 위치 | 내용 |
|---|---|
| `app_state` (id=`default`, 1행) | 앱 상태 JSON — 회사·내정보·현장·송장·이벤트·삭제표시. **사진·서명 본문은 넣지 않음** |
| `media` (1건=1행) | 압축된 사진/서명 base64. `id` = 내용 SHA-256(앞 40자) → 같은 사진은 한 번만 저장 |

- D1 은 한 행이 1MB 를 넘을 수 없어서 사진·서명을 `media` 로 분리했습니다. 상태 행은 송장 1,000건 기준 1MB 이내입니다.
- 사진은 앱에서 1440px·JPEG 0.75 로 압축(약 240KB)해 올라갑니다.
- 앱은 상태를 저장할 때 사진을 `POST /api/media` 로 먼저 올리고 상태에는 `photo.mediaId` / `signatureMediaId` 만 담습니다.

## 3. API 계약

| 메서드 | 경로 | 인증 | 설명 |
|---|---|---|---|
| GET | `/api/health` | 없음 | 상태 확인 |
| GET | `/api/state` | 앱 키 | 전체 상태 (사진·서명은 `/api/media/<id>` URL) |
| PUT | `/api/state` | 앱 키 | 전체 상태 저장 — **서버가 기존 상태와 병합**(다른 기기 기록을 지우지 않음) |
| POST | `/api/media` | 앱 키 | `{dataUrl, kind}` → `{id}` |
| POST | `/api/ocr` | 앱 키 | `{dataUrl}` 또는 `{imageBase64, mimeType}` → Gemini로 송장 사진에서 `{siteName, siteAddress, recipientName, recipientPhone, recipientEmail, driverName, driverPhone, driverVehicle, items:[{name,qty,price}], memo}` 추출 |
| GET | `/api/media/:id` | 없음 | 사진·서명 본문 (immutable 캐시) |
| GET | `/api/invoice/:id?code=SIGN-XXXX` | 사인 코드 | 사인 화면용 단건 조회 |
| POST | `/api/sign/:id` | 사인 코드 | 도착지 서명 제출 → 상태 `done` (다른 기기 상태를 건드리지 않음) |
| POST | `/api/sites/join` | 현장 코드 | `{code, member}` → `{site, invoices}` |
| POST | `/api/location/:invoiceId` | 앱 키 | 기사 상차/도착 위치 1건 기록 |

- 인증은 `Authorization: Bearer <ADMIN_TOKEN>`, CORS 는 `https://zin3377.github.io` 만 허용.
- `POST /api/ocr` 는 `env.GEMINI_API_KEY` 로 `generativelanguage.googleapis.com` 을 호출한다(JSON 스키마 출력). 모델은 `gemini-3.1-flash-lite`(thinking 끔) → `gemini-3.1-flash-lite-preview` → `gemini-3.1-flash-lite` 재시도 → `gemini-3.8-flash` 순으로 시도하고, 혼잡(503)·시간 초과 때 다음 것으로 넘어간다. 첫 모델은 3번 동시에 물어 필드별 다수결로 합치고(합의 없는 글자는 비움), 항목은 수량 × 단가 = 금액(amount, 내부용)을 맞춰 보정한다. 2026-12 기준 `gemini-2.5-flash` 는 신규 사용자에게 열리지 않아 바꿨다. 응답은 `ok:true` + `{siteName, siteAddress, recipientName, recipientPhone, recipientEmail, driverName, driverPhone, driverVehicle, items:[{name,qty,price}], memo}`.
- 상태 병합 규칙: 항목별 `updatedAt`(이벤트는 `at`)이 더 최신인 쪽을 남기고, 삭제는 `tombstones`(`{kind,id,at}`)로 기록해 되살아나지 않게 합니다. 60일 지난 표시는 자동 정리.

## 4. 보안·운영 메모

- `API_TOKEN` 은 공개 저장소의 `js/config.js` 에 들어 있어, **앱 주소를 아는 사람은 송장 목록을 읽을 수 있습니다**. 사인 링크(`?sign=`&`code=`)는 해당 송장 1건만 내려갑니다.
  - 더 강한 보호가 필요하면 ①작업 공간 암호(6자리, 기기별 1회 입력) 또는 ②Cloudflare Access 를 붙이세요.
- 현장 코드(`SITE-XXXX`)는 참여 범위 토큰입니다. 외부에 노출되면 그 현장 송장을 볼 수 있으니 필요 시 재발급 UI 를 추가하세요.
- 서명·사진은 D1 에 보관됩니다(무료 5GB). 정산 보관 기간이 지난 송장은 앱의 JSON 백업 후 정리하세요.

## 5. 자체 점검

```bash
cd worker
TOKEN=<앱 키> node test-api.mjs        # 상태·미디어·서명·참여·병합·CORS 19개 항목
```
