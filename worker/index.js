/**
 * 전자송장 · 인수증 — 서버 진입점
 *
 * 실제 구현은 `pages/_worker.js` 에 있고, 이 파일은 Cloudflare Workers 로 직접
 * 배포(`wrangler deploy`)할 때 쓰는 얇은 진입점이다. 지금은 이 계정의 API 토큰이
 * Workers 직접 배포 권한이 없어 Pages(고급 모드 _worker.js)로 올렸다 — 같은 Workers 런타임.
 * 배포 방법은 worker/README.md 참고.
 */
export { default } from './pages/_worker.js';
