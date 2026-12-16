# Cloudflare Workers + D1 + R2 백엔드 (초안)

다른 기기·다른 사람과 같은 현장 송장을 실시간으로 공유하려면 이 백엔드를 붙입니다.
**지금 배포된 GitHub Pages 앱은 로컬(localStorage) 모드로도 모든 기능이 동작**하고, 아래 절차를 마치면 `js/config.js` 두 줄만 바꿔 클라우드 모드로 전환됩니다.

## 1. 준비물
- Cloudflare 계정(무료 플랜 가능)
- Node.js + `wrangler` (`npm i -g wrangler` 또는 `npx wrangler`)

## 2. 배포 절차
```bash
cd worker
wrangler login

# 1) D1 데이터베이스
wrangler d1 create electronic-invoice
#   → 출력된 database_id 를 wrangler.toml 에 붙여넣기

# 2) 스키마 적용
wrangler d1 execute electronic-invoice --file=schema.sql --remote

# 3) R2 버킷 (사진·서명)
wrangler r2 bucket create electronic-invoice-photos

# 4) 관리자 토큰 (송장 등록·전체 상태 API 보호)
wrangler secret put ADMIN_TOKEN        # 길고 무작위한 값

# 5) 배포
wrangler deploy
```
배포되면 `https://electronic-invoice-api.<계정>.workers.dev` 주소가 나옵니다.

## 3. 앱 연결
`js/config.js`:
```js
export const API_MODE = 'remote';                       // local → remote
export const API_BASE_URL = 'https://electronic-invoice-api.<계정>.workers.dev';
```
그다음 GitHub Pages에 다시 올리면(`git push`) 앱이 서버 상태를 읽고 씁니다.

## 4. API 계약
| 메서드 | 경로 | 인증 | 설명 |
|---|---|---|---|
| GET | `/api/invoice/:id?code=SIGN-XXXX` | 사인 코드 | 사인 화면용 단건 조회 (공개) |
| POST | `/api/sign/:id` | 사인 코드 | 도착지 서명 저장 → 상태 `done` (공개) |
| POST | `/api/sites/join` | 없음 | `{code, member}` 현장 참여 코드로 합류 |
| GET | `/api/sites/:code/invoices` | `x-site-code` | 현장 송장 목록 (참여자) |
| POST | `/api/location/:invoiceId` | 관리자 | 기사 상차/도착 위치 기록 |
| GET/PUT | `/api/state` | 관리자 | 전체 상태 로드/저장(로컬→클라우드 이관) |
| POST | `/api/photo` | 관리자 | dataURL → R2 저장, `/api/photo/:key` 로 조회 |

관리자 인증은 `Authorization: Bearer $ADMIN_TOKEN`, 참여자 조회는 현장 코드(`x-site-code`)를 사용합니다.

## 5. 보안·운영 주의 (프로덕션 전 필수)
- 현장 코드는 **범위 토큰**일 뿐입니다. 실제 서비스 전에는 현장별 참여 토큰(랜덤 32자) 발급 + 만료로 바꾸세요.
- `ALLOWED_ORIGIN` 을 실제 Pages 주소로 제한(현재 기본값 `https://zin3377.github.io`).
- 서명 제출·사진 업로드에 rate limit(Workers Rate Limiting) 적용.
- 사진은 R2 수명주기 규칙으로 90일 후 삭제(정산 보관 기간에 맞춰 조정).
- 서명 원본은 법적 분쟁 대비 **R2에 불변 보관** + 해시(SHA-256) 기록을 권장합니다.
