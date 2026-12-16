/* 앱 설정 — 백엔드 연결 시 API_MODE와 API_BASE_URL만 바꾸면 됩니다. */
export const APP_VERSION = '1.2.3';

/**
 * 'local'  : 이 브라우저 localStorage (서버 없이 단독 사용)
 * 'remote' : Cloudflare D1 백엔드 (여러 기기에서 같은 송장을 공유)
 */
export const API_MODE = 'remote';

/** Cloudflare Pages 프로젝트 전자송장 API 주소 */
export const API_BASE_URL = 'https://electronic-invoice-api.pages.dev';

/**
 * 앱 공용 키 — 송장 등록·수정 API를 호출할 때 쓰는 값.
 * 정적 사이트(공개 저장소)에 포함되므로 "앱을 아는 사람은 읽을 수 있는" 수준의 보호입니다.
 * 강한 접근 제어가 필요하면 비밀번호(작업 공간 암호) 단계를 추가해야 합니다.
 */
export const API_TOKEN = '4d916a9c5e4af9f48c9dafc43d1c659127c8b29a1af44f83';
