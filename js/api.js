/* 저장소 어댑터 — local(이 브라우저) ↔ remote(Cloudflare Workers) 교체 지점 */
import { API_MODE, API_BASE_URL } from './config.js';

const STORAGE_KEY = 'electronic-invoice.state.v1';
export { STORAGE_KEY };

export class LocalAdapter {
  constructor(key = STORAGE_KEY) {
    this.key = key;
    this.label = '이 기기 브라우저 저장소';
  }

  async load() {
    try {
      const raw = localStorage.getItem(this.key);
      return raw ? JSON.parse(raw) : null;
    } catch (err) {
      console.warn('[store] 읽기 실패', err);
      return null;
    }
  }

  async save(state) {
    const raw = JSON.stringify(state);
    try {
      localStorage.setItem(this.key, raw);
    } catch (err) {
      if (err && (err.name === 'QuotaExceededError' || err.code === 22)) {
        throw new Error('저장 공간이 가득 찼습니다. 오래된 송장 사진을 정리하거나 설정에서 백업 후 초기화해 주세요.');
      }
      throw err;
    }
  }

  async clear() {
    localStorage.removeItem(this.key);
  }

  usageBytes() {
    try { return new Blob([localStorage.getItem(this.key) || '']).size; } catch (err) { return 0; }
  }
}

/**
 * Cloudflare Workers + D1 + R2 어댑터 (worker/index.js 계약 참고)
 *  GET  /api/state            전체 상태(사진 본문 제외)
 *  PUT  /api/state            전체 상태 저장 (관리자 토큰)
 *  POST /api/sign/:id         도착지 서명 제출 (공개, code 검증)
 *  GET  /api/invoice/:id?code=  사인 화면용 단건 조회 (공개, code 검증)
 */
export class RemoteAdapter {
  constructor(baseUrl) {
    this.base = String(baseUrl || '').replace(/\/$/, '');
    this.label = '클라우드 백엔드 (Workers + D1 + R2)';
    this.adminToken = localStorage.getItem('electronic-invoice.adminToken') || '';
  }

  headers(extra = {}) {
    const h = { 'content-type': 'application/json', ...extra };
    if (this.adminToken) h.authorization = `Bearer ${this.adminToken}`;
    return h;
  }

  async load() {
    const res = await fetch(`${this.base}/api/state`, { headers: this.headers() });
    if (!res.ok) throw new Error(`상태를 불러오지 못했습니다 (${res.status})`);
    const data = await res.json();
    return data.state || null;
  }

  async save(state) {
    const res = await fetch(`${this.base}/api/state`, {
      method: 'PUT',
      headers: this.headers(),
      body: JSON.stringify({ state }),
    });
    if (!res.ok) throw new Error(`저장하지 못했습니다 (${res.status})`);
  }

  async fetchInvoice(id, code) {
    const res = await fetch(`${this.base}/api/invoice/${encodeURIComponent(id)}?code=${encodeURIComponent(code)}`);
    if (!res.ok) return null;
    const data = await res.json();
    return data.invoice || null;
  }

  async submitSignature(id, payload) {
    const res = await fetch(`${this.base}/api/sign/${encodeURIComponent(id)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `서명을 저장하지 못했습니다 (${res.status})`);
    return data.invoice || null;
  }

  async clear() { /* 서버 데이터는 관리자 콘솔에서 처리 */ }
  usageBytes() { return 0; }
}

export function createAdapter() {
  if (API_MODE === 'remote' && API_BASE_URL) return new RemoteAdapter(API_BASE_URL);
  return new LocalAdapter();
}
