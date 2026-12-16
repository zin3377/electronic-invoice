/* 앱 설정 — 백엔드 연결 시 API_MODE와 API_BASE_URL만 바꾸면 됩니다. */
export const APP_VERSION = '1.1.1';

/**
 * 'local'  : 이 브라우저 localStorage (기본값, 설치·서버 불필요)
 * 'remote' : Cloudflare Workers + D1 + R2 (worker/ 폴더 참고)
 */
export const API_MODE = 'local';

/** 예: 'https://electronic-invoice-api.<account>.workers.dev' */
export const API_BASE_URL = '';
