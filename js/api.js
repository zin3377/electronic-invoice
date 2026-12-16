/* 저장소 어댑터 — local(이 브라우저) ↔ remote(Cloudflare) 교체 지점 */
import { API_MODE, API_BASE_URL, API_TOKEN } from './config.js';

const STORAGE_KEY = 'electronic-invoice.state.v1';
export { STORAGE_KEY };

export class LocalAdapter {
  constructor(key = STORAGE_KEY) {
    this.key = key;
    this.label = '이 기기 브라우저 저장소';
    this.isRemote = false;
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
 * Cloudflare 백엔드 어댑터 (worker/pages/_worker.js 계약)
 *  GET  /api/state                전체 상태 (사진·서명은 media URL 참조)
 *  PUT  /api/state                전체 상태 저장 — 서버가 기존 상태와 병합한다
 *  POST /api/media                사진·서명 업로드 (base64) → { id }
 *  GET  /api/media/:id            사진·서명 본문
 *  POST /api/ocr                  송장 사진 AI 인식 (Gemini) → 품목·수취인·기사·현장 JSON
 *  GET  /api/invoice/:id?code=    사인 화면용 단건 조회 (공개, 사인 코드 검증)
 *  POST /api/sign/:id             도착지 서명 제출 (공개, 사인 코드 검증)
 *  POST /api/sites/join           현장 참여 코드로 합류 → { site, invoices }
 */
export class RemoteAdapter {
  constructor(baseUrl, token = '') {
    this.base = String(baseUrl || '').replace(/\/$/, '');
    this.label = '클라우드 서버 (Cloudflare)';
    this.isRemote = true;
    this.token = token || localStorage.getItem('electronic-invoice.adminToken') || '';
  }

  headers(extra = {}) {
    const h = { 'content-type': 'application/json', ...extra };
    if (this.token) h.authorization = `Bearer ${this.token}`;
    return h;
  }

  async request(path, { method = 'GET', body, headers } = {}) {
    const res = await fetch(`${this.base}${path}`, {
      method,
      headers: this.headers(headers || {}),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.message || data.error || `서버 오류 (${res.status})`);
      err.status = res.status;
      err.code = data.error;
      throw err;
    }
    return data;
  }

  async load() {
    const data = await this.request('/api/state');
    return data.state || null;
  }

  async save(state) {
    const payload = await this.prepareForUpload(state);
    const data = await this.request('/api/state', { method: 'PUT', body: { state: payload } });
    return data.state || null;
  }

  /** 사진·서명 본문은 media 로 먼저 올리고, 상태에는 참조(mediaId)만 보낸다 */
  async prepareForUpload(state) {
    const payload = JSON.parse(JSON.stringify(state));
    for (const inv of payload.invoices || []) {
      const photo = inv.photo;
      if (photo && typeof photo.dataUrl === 'string' && photo.dataUrl.startsWith('data:')) {
        const saved = await this.uploadMedia(photo.dataUrl, 'photo');
        inv.photo = {
          mediaId: saved.id, mime: saved.mime, bytes: saved.bytes,
          width: photo.width, height: photo.height, originalBytes: photo.originalBytes,
        };
      } else if (photo) {
        const mediaId = photo.mediaId || idFromUrl(photo.dataUrl);
        inv.photo = mediaId
          ? { mediaId, mime: photo.mime, bytes: photo.bytes, width: photo.width, height: photo.height, originalBytes: photo.originalBytes }
          : null;
      }
      if (typeof inv.signature === 'string' && inv.signature.startsWith('data:')) {
        const saved = await this.uploadMedia(inv.signature, 'signature');
        inv.signatureMediaId = saved.id;
      } else if (typeof inv.signature === 'string' && inv.signature) {
        const mediaId = idFromUrl(inv.signature);
        if (mediaId) inv.signatureMediaId = mediaId;
      }
      inv.signature = null;
      if (!inv.signatureMediaId) delete inv.signatureMediaId;
    }
    return payload;
  }

  async uploadMedia(dataUrl, kind = 'photo') {
    return this.request('/api/media', { method: 'POST', body: { dataUrl, kind } });
  }

  /** 송장 사진에서 현장·수취인·기사·품목을 AI로 읽는다 (worker 의 POST /api/ocr → Gemini) */
  async ocrInvoice(dataUrl) {
    const data = await this.request('/api/ocr', { method: 'POST', body: { dataUrl } });
    return normalizeOcrResult(data);
  }

  async fetchInvoice(id, code) {
    const res = await fetch(`${this.base}/api/invoice/${encodeURIComponent(id)}?code=${encodeURIComponent(code)}`);
    if (res.status === 404) return { error: 'notfound' };
    if (res.status === 403) return { error: 'badcode' };
    if (!res.ok) return { error: 'error' };
    const data = await res.json().catch(() => ({}));
    return data.invoice ? { invoice: data.invoice } : { error: 'notfound' };
  }

  async submitSignature(id, payload) {
    const data = await this.request(`/api/sign/${encodeURIComponent(id)}`, { method: 'POST', body: payload });
    return data.invoice || null;
  }

  async joinSite(code, member) {
    const data = await this.request('/api/sites/join', { method: 'POST', body: { code, member } });
    return { site: data.site || null, invoices: Array.isArray(data.invoices) ? data.invoices : [] };
  }

  async clear() { /* 서버 데이터는 앱의 전체 초기화(삭제 표시)로 지운다 */ }
  usageBytes() { return 0; }
}

function idFromUrl(url) {
  const m = /\/api\/media\/([^/?#]+)/.exec(String(url || ''));
  return m ? decodeURIComponent(m[1]) : '';
}

/** 서버가 돌려준 인식 결과를 화면에서 쓰기 좋은 모양으로 한 번 더 정리한다 */
export function normalizeOcrResult(data) {
  const obj = (data && typeof data === 'object') ? data : {};
  const str = (v) => (v == null ? '' : String(v)).trim();
  const num = (v) => {
    const n = Number(String(v ?? '').replace(/[^0-9.\-]/g, ''));
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  const items = (Array.isArray(obj.items) ? obj.items : [])
    .map((it) => ({ name: str(it?.name), qty: num(it?.qty), price: num(it?.price) }))
    .filter((it) => it.name);
  return {
    siteName: str(obj.siteName),
    siteAddress: str(obj.siteAddress),
    recipientName: str(obj.recipientName),
    recipientPhone: str(obj.recipientPhone),
    recipientEmail: str(obj.recipientEmail),
    driverName: str(obj.driverName),
    driverPhone: str(obj.driverPhone),
    driverVehicle: str(obj.driverVehicle),
    items,
    memo: str(obj.memo),
  };
}

export function createAdapter() {
  if (API_MODE === 'remote' && API_BASE_URL) return new RemoteAdapter(API_BASE_URL, API_TOKEN);
  return new LocalAdapter();
}
