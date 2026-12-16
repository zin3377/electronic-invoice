/* 데이터 계층 — 상태·시드·변경·저장 (localStorage 어댑터) */
import { createAdapter, LocalAdapter, STORAGE_KEY } from './api.js';
import { uid } from './utils.js';

export const STATUS = {
  sent: { label: '발송', cls: 'sent', order: 1 },
  moving: { label: '배송중', cls: 'moving', order: 2 },
  waiting: { label: '사인대기', cls: 'waiting', order: 3 },
  done: { label: '인수완료', cls: 'done', order: 4 },
};
export const STATUS_KEYS = ['sent', 'moving', 'waiting', 'done'];
export const ROLE = {
  origin: { label: '출발지', cls: 'origin' },
  driver: { label: '운송기사', cls: 'driver' },
  dest: { label: '도착지', cls: 'dest' },
};
export const EVENT_TYPE = {
  start: { label: '상차 출발', cls: 'start' },
  arrive: { label: '현장 도착', cls: 'arrive' },
};

const remoteAdapter = createAdapter();
let adapter = remoteAdapter;
let fallback = false; // 서버에 닿지 못해 기기 저장으로 동작 중인가
let fallbackDirty = false; // 보조(기기) 저장 중에 사용자가 바꾼 것이 있는가
const listeners = new Set();
let state = null;
let ready = false;
let saveTimer = null;
let dirty = false;

/* 내 정보(이름·역할·참여 현장)는 기기마다 다르므로 이 기기에 따로 보관한다.
   서버에 저장된 값은 다른 기기의 것이므로 화면에는 이 기기 값을 우선한다. */
const PROFILE_KEY = 'electronic-invoice.profile.v1';
function readLocalProfile() {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (err) { return null; }
}
function saveLocalProfile() {
  try { localStorage.setItem(PROFILE_KEY, JSON.stringify(state.profile || {})); } catch (err) { /* noop */ }
}

export const store = {
  get ready() { return ready; },
  get adapter() { return adapter; },
  get fallback() { return fallback; },
  get state() { return state; },
  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  notify() { listeners.forEach((fn) => fn(state)); },
};

function emitError(message) {
  window.dispatchEvent(new CustomEvent('store-error', { detail: { message } }));
}

export async function initStore() {
  if (ready) return state;
  let loaded = null;
  if (adapter.isRemote) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        loaded = await adapter.load();
        break;
      } catch (err) {
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 800));
          continue;
        }
        console.warn('[store] 서버에 연결하지 못했습니다 — 이 기기 저장으로 계속합니다', err);
        fallback = true;
        adapter = new LocalAdapter();
        adapter.label = '이 기기 저장 (서버 연결 안 됨)';
        loaded = await adapter.load().catch(() => null);
      }
    }
  } else {
    loaded = await adapter.load().catch(() => null);
  }
  const restored = normalize(loaded);
  state = restored || (remoteAdapter.isRemote ? emptyState() : seedState());
  if (remoteAdapter.isRemote) {
    const localProfile = readLocalProfile();
    if (localProfile) state.profile = { ...state.profile, ...localProfile };
  }
  ready = true;
  // 서버에 아무것도 없을 때만 첫 저장 (새 기기에서 빈 상태를 덮어쓰지 않도록)
  if (!restored || !adapter.isRemote) await persistNow();
  if (fallback) dispatchMode();
  return state;
}

function dispatchMode() {
  window.dispatchEvent(new CustomEvent('store-mode', { detail: { remote: adapter.isRemote, fallback } }));
}

/** 연결이 돌아오면 서버 모드로 복귀 — 이 기기에서 만든 기록은 서버가 병합해 받는다 */
async function tryReconnect() {
  if (!fallback || !ready || dirty) return;
  try {
    await remoteAdapter.load();
  } catch (err) {
    return;
  }
  adapter = remoteAdapter;
  fallback = false;
  dispatchMode();
  // 기기 저장 중에 바꾼 것이 있으면 서버로 합치고, 없으면 서버 상태를 그대로 받는다
  if (fallbackDirty) {
    fallbackDirty = false;
    await persistNow();
  }
  await adoptExternalState();
  store.notify();
}

function emptyState() {
  return {
    version: 1,
    company: { name: '', manager: '', phone: '', address: '' },
    profile: { name: '', phone: '', email: '', role: 'all', joinedSites: [] },
    invoices: [], sites: [], drivers: [], clients: [], events: [], tombstones: [],
    meta: { demo: false, createdAt: new Date().toISOString() },
  };
}

function normalize(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.invoices)) return null;
  const sites = Array.isArray(raw.sites) ? raw.sites : [];
  sites.forEach((site) => {
    if (!site.code) site.code = newSiteCode();
    if (!Array.isArray(site.members)) site.members = [];
  });
  return {
    version: 1,
    company: { name: '', manager: '', phone: '', address: '', ...(raw.company || {}) },
    profile: { name: '', phone: '', email: '', role: 'all', joinedSites: [], ...(raw.profile || {}) },
    invoices: raw.invoices,
    sites,
    drivers: Array.isArray(raw.drivers) ? raw.drivers : [],
    clients: Array.isArray(raw.clients) ? raw.clients : [],
    events: Array.isArray(raw.events) ? raw.events : [],
    tombstones: Array.isArray(raw.tombstones) ? raw.tombstones : [],
    meta: { demo: !!raw.meta?.demo, createdAt: raw.meta?.createdAt || new Date().toISOString() },
  };
}

/* ---------------- 시드 (데모 데이터) ---------------- */
function demoSignature() {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 120"><path d="M26 88 C48 26 66 22 72 62 C76 88 88 92 98 66 C108 40 118 34 122 62 C126 90 140 88 150 60 C158 38 172 40 176 66 C180 92 196 84 204 58 C212 34 226 38 228 64 C230 86 246 82 256 62" fill="none" stroke="#111827" stroke-width="4" stroke-linecap="round"/><path d="M64 98 H268" stroke="#111827" stroke-width="2.4" stroke-linecap="round" opacity=".55"/></svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

function seedState() {
  const now = new Date();
  const iso = (h, m = 0, dayOffset = 0) => {
    const d = new Date(now);
    d.setDate(d.getDate() + dayOffset);
    d.setHours(h, m, 0, 0);
    return d.toISOString();
  };
  const siteA = 'site_demo_a';
  const siteB = 'site_demo_b';
  return {
    version: 1,
    company: { name: '한빛건재', manager: '김한빛', phone: '010-1234-5678', address: '서울특별시 강남구 테헤란로 152' },
    profile: { name: '김한빛', phone: '010-1234-5678', email: 'manager@hanbit.co.kr', role: 'all', joinedSites: [siteA, siteB] },
    sites: [
      {
        id: siteA, code: 'SITE-A1B2', name: '서울 강남 A동 신축현장', address: '서울특별시 강남구 테헤란로 152',
        memo: '3층 자재 반입 · 오전 9시 이후 하차', createdAt: iso(8, 0, -6),
        members: [
          { id: 'mem_a1', role: 'origin', name: '한빛건재 자재창고', phone: '02-123-4567', vehicle: '' },
          { id: 'mem_a2', role: 'driver', name: '김철수', phone: '010-1234-5678', vehicle: '82가 1234' },
          { id: 'mem_a3', role: 'driver', name: '박영수', phone: '010-9876-5432', vehicle: '12나 3456' },
          { id: 'mem_a4', role: 'dest', name: '이소장', phone: '010-2222-3333', vehicle: '', email: 'lee@gangnam.co.kr' },
        ],
      },
      {
        id: siteB, code: 'SITE-C3D4', name: '서울 송파 문정동 근린생활시설', address: '서울특별시 송파구 법원로 128',
        memo: '지하 주차장 진입 높이 2.4m', createdAt: iso(9, 20, -9),
        members: [
          { id: 'mem_b1', role: 'origin', name: '한빛건재 자재창고', phone: '02-123-4567', vehicle: '' },
          { id: 'mem_b2', role: 'driver', name: '김철수', phone: '010-123-4567', vehicle: '82가 1234' },
          { id: 'mem_b3', role: 'dest', name: '최과장', phone: '010-4444-5555', vehicle: '', email: 'choi@daesung.co.kr' },
        ],
      },
    ],
    drivers: [
      { id: 'drv_1', name: '김철수', phone: '010-1234-5678', vehicle: '82가 1234' },
      { id: 'drv_2', name: '박영수', phone: '010-9876-5432', vehicle: '12나 3456' },
    ],
    clients: [
      { id: 'cli_1', name: '강남건설 · 이소장', phone: '010-2222-3333', email: 'lee@gangnam.co.kr' },
      { id: 'cli_2', name: '대성산업 · 최과장', phone: '010-4444-5555', email: 'choi@daesung.co.kr' },
    ],
    invoices: [
      {
        id: 'inv_demo_001', no: 'SJ-001', status: 'sent',
        createdAt: iso(8, 10), updatedAt: iso(8, 10), sentAt: iso(8, 12),
        siteId: siteA, siteName: '서울 강남 A동 신축현장', siteAddress: '서울특별시 강남구 테헤란로 152',
        sender: { company: '한빛건재', manager: '김한빛', phone: '010-1234-5678' },
        recipient: { name: '이소장', phone: '010-2222-3333', email: 'lee@gangnam.co.kr' },
        driver: { name: '김철수', phone: '010-1234-5678', vehicle: '82가 1234' },
        items: [
          { name: '각재(다포) 30×30', qty: 200, unitPrice: 1500 },
          { name: '못 75mm', qty: 20, unitPrice: 8000 },
        ],
        total: 460000,
        memo: '오전 중 하차 요청',
        photo: { dataUrl: 'assets/sample-invoice.svg', sample: true }, signCode: 'SIGN-7K2M',
        signature: null, signerName: '', signMemo: '', signedAt: null,
      },
      {
        id: 'inv_demo_002', no: 'SJ-002', status: 'waiting',
        createdAt: iso(9, 5), updatedAt: iso(10, 40), sentAt: iso(9, 6), movingAt: iso(9, 40), waitingAt: iso(10, 40),
        siteId: siteA, siteName: '서울 강남 A동 신축현장', siteAddress: '서울특별시 강남구 테헤란로 152',
        sender: { company: '한빛건재', manager: '김한빛', phone: '010-1234-5678' },
        recipient: { name: '이소장', phone: '010-2222-3333', email: 'lee@gangnam.co.kr' },
        driver: { name: '박영수', phone: '010-9876-5432', vehicle: '12나 3456' },
        items: [{ name: '합판 12T 1,220×2,440', qty: 40, unitPrice: 18000 }],
        total: 720000,
        memo: '',
        photo: { dataUrl: 'assets/sample-invoice.svg', sample: true }, signCode: 'SIGN-4Q8D',
        signature: null, signerName: '', signMemo: '', signedAt: null,
      },
      {
        id: 'inv_demo_003', no: 'SJ-003', status: 'done',
        createdAt: iso(8, 30, -1), updatedAt: iso(11, 20, -1), sentAt: iso(8, 31, -1), movingAt: iso(9, 5, -1), waitingAt: iso(10, 55, -1),
        signedAt: iso(11, 2, -1),
        siteId: siteB, siteName: '서울 송파 문정동 근린생활시설', siteAddress: '서울특별시 송파구 법원로 128',
        sender: { company: '한빛건재', manager: '김한빛', phone: '010-1234-5678' },
        recipient: { name: '최과장', phone: '010-4444-5555', email: 'choi@daesung.co.kr' },
        driver: { name: '김철수', phone: '010-1234-5678', vehicle: '82가 1234' },
        items: [{ name: '구조목 90×90', qty: 100, unitPrice: 3200 }],
        total: 320000,
        memo: '',
        photo: { dataUrl: 'assets/sample-invoice.svg', sample: true }, signCode: 'SIGN-9XZP',
        signature: demoSignature(), signerName: '최과장', signMemo: '자재 이상 없음',
      },
    ],
    events: [
      { id: 'ev_demo_1', invoiceId: 'inv_demo_003', invoiceNo: 'SJ-003', type: 'start', at: iso(9, 5, -1), label: '서울특별시 강남구 역삼동', lat: 37.500, lng: 127.036, accuracy: 45 },
      { id: 'ev_demo_2', invoiceId: 'inv_demo_003', invoiceNo: 'SJ-003', type: 'arrive', at: iso(10, 55, -1), label: '서울특별시 송파구 문정동', lat: 37.485, lng: 127.122, accuracy: 38 },
    ],
    tombstones: [],
    meta: { demo: true, createdAt: new Date().toISOString() },
  };
}

/* 삭제 표시 — 여러 기기 상태를 서버에서 병합할 때 지운 항목이 되살아나지 않게 한다 */
function markDeleted(kind, ids) {
  const at = new Date().toISOString();
  state.tombstones = Array.isArray(state.tombstones) ? state.tombstones : [];
  ids.filter(Boolean).forEach((id) => {
    state.tombstones = state.tombstones.filter((t) => !(t.kind === kind && t.id === id));
    state.tombstones.push({ kind, id, at });
  });
}

/* ---------------- 저장 ---------------- */
export function persistNow() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!ready) return Promise.resolve();
  return adapter.save(state).then(() => {
    dirty = false;
  }).catch((err) => {
    console.error('[store] 저장 실패', err);
    emitError(err.message || '저장에 실패했습니다.');
  });
}

function commit({ silent = false } = {}) {
  if (!ready) return;
  dirty = true;
  if (fallback) fallbackDirty = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { persistNow(); }, 120);
  if (!silent) store.notify();
}

/* 다른 탭(사인 링크 등)이 저장한 최신 상태를 반영 — 이 탭이 저장할 것이 없을 때만 */
async function adoptExternalState() {
  if (!ready || dirty) return;
  if (new URLSearchParams(location.search).get('sign')) return;
  let next = null;
  try {
    next = normalize(await adapter.load());
  } catch (err) {
    return;
  }
  if (!next) return;
  try {
    if (JSON.stringify(next) === JSON.stringify(state)) return;
  } catch (err) {
    /* 비교 실패 시 그대로 반영 */
  }
  state = next;
  if (adapter.isRemote) {
    const localProfile = readLocalProfile();
    if (localProfile) state.profile = { ...state.profile, ...localProfile };
  }
  store.notify();
}

window.addEventListener('storage', (e) => {
  if (!e.key || e.key === STORAGE_KEY) adoptExternalState();
});

window.addEventListener('pagehide', () => { if (ready && dirty) persistNow(); });
window.addEventListener('online', () => { tryReconnect(); });
document.addEventListener('visibilitychange', () => {
  if (!ready) return;
  if (document.visibilityState === 'hidden') { if (dirty) persistNow(); }
  else { adoptExternalState(); tryReconnect(); }
});

/* ---------------- 조회 ---------------- */
export function findInvoice(id) {
  return state.invoices.find((inv) => inv.id === id) || null;
}
export function findInvoiceByCode(code) {
  const key = String(code || '').trim().toUpperCase();
  if (!key) return null;
  return state.invoices.find((inv) => String(inv.signCode || '').toUpperCase() === key) || null;
}
export function findSite(id) {
  return state.sites.find((s) => s.id === id) || null;
}
export function invoiceTotal(items) {
  return (items || []).reduce((sum, it) => sum + (Number(it.qty) || 0) * (Number(it.unitPrice) || 0), 0);
}
export function nextInvoiceNo() {
  const max = state.invoices.reduce((m, inv) => {
    const n = Number(String(inv.no || '').replace(/[^0-9]/g, ''));
    return Number.isFinite(n) ? Math.max(m, n) : m;
  }, 0);
  return `SJ-${String(max + 1).padStart(3, '0')}`;
}
export function newSignCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 4; i += 1) out += chars[Math.floor(Math.random() * chars.length)];
  return `SIGN-${out}`;
}
export function newSiteCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 4; i += 1) out += chars[Math.floor(Math.random() * chars.length)];
  return `SITE-${out}`;
}
export function findSiteByCode(code) {
  const key = String(code || '').trim().toUpperCase();
  if (!key) return null;
  return state.sites.find((s) => String(s.code || '').toUpperCase() === key) || null;
}
export function updateProfile(patch) {
  state.profile = { ...state.profile, ...patch };
  if (adapter.isRemote) saveLocalProfile();
  commit();
  return state.profile;
}

/** 현장 참여 — 서버 모드에서는 서버에 코드를 확인하고 현장·송장을 받아온다 */
export async function joinSiteByCode(code, member = null) {
  const key = String(code || '').trim().toUpperCase();
  if (!key) return { ok: false, reason: 'badcode' };

  const addMember = (site) => {
    if (!member || !member.name) return;
    const role = member.role || 'dest';
    site.members = Array.isArray(site.members) ? site.members : [];
    if (site.members.some((m) => m.name === member.name && (m.role || 'dest') === role)) return;
    site.members.push({
      id: uid('mem'), role, name: member.name,
      phone: member.phone || '', email: member.email || '', vehicle: member.vehicle || '',
    });
    site.updatedAt = new Date().toISOString();
  };
  const markJoined = (site) => {
    const joined = new Set(state.profile.joinedSites || []);
    joined.add(site.id);
    state.profile.joinedSites = Array.from(joined);
  };

  if (adapter.isRemote) {
    let res;
    try {
      res = await adapter.joinSite(key, member);
    } catch (err) {
      if (err.code === 'site_not_found' || err.status === 404) return { ok: false, reason: 'notfound' };
      return { ok: false, reason: 'error', message: err.message };
    }
    if (!res || !res.site) return { ok: false, reason: 'notfound' };
    // 서버 현장 + 그 현장 송장을 이 기기 상태에 합치기
    const existing = findSite(res.site.id);
    if (existing) Object.assign(existing, res.site);
    else state.sites.unshift(res.site);
    res.invoices.forEach((inv) => {
      const cur = findInvoice(inv.id);
      if (cur) Object.assign(cur, inv, { updatedAt: inv.updatedAt || cur.updatedAt });
      else state.invoices.unshift(inv);
    });
    markJoined(res.site);
    if (adapter.isRemote) saveLocalProfile();
    commit();
    return { ok: true, site: findSite(res.site.id) || res.site, remote: true };
  }

  const site = findSiteByCode(key);
  if (!site) return { ok: false, reason: 'notfound' };
  addMember(site);
  markJoined(site);
  commit();
  return { ok: true, site };
}
export function joinedSiteIds() {
  const existing = new Set(state.sites.map((s) => s.id));
  return Array.from(new Set(state.profile?.joinedSites || [])).filter((id) => existing.has(id));
}
export function siteInvoices(siteId) {
  return state.invoices.filter((inv) => inv.siteId === siteId);
}
export function siteMembers(siteId, role) {
  const site = findSite(siteId);
  if (!site) return [];
  return role ? site.members.filter((m) => m.role === role) : site.members;
}

/* ---------------- 변경 ---------------- */
export function updateCompany(patch) {
  state.company = { ...state.company, ...patch };
  commit();
}

export function addInvoice(input) {
  const items = (input.items || []).filter((it) => it.name || it.qty || it.unitPrice);
  const now = new Date().toISOString();
  const site = input.siteId ? findSite(input.siteId) : null;
  const inv = {
    id: uid('inv'),
    no: nextInvoiceNo(),
    status: 'sent',
    createdAt: now,
    updatedAt: now,
    sentAt: now,
    siteId: input.siteId || '',
    siteName: input.siteName || site?.name || '',
    siteAddress: input.siteAddress || site?.address || '',
    sender: {
      company: input.senderCompany || state.company.name || '',
      manager: input.senderManager || state.company.manager || '',
      phone: input.senderPhone || state.company.phone || '',
    },
    recipient: { name: input.recipientName || '', phone: input.recipientPhone || '', email: input.recipientEmail || '' },
    driver: {
      name: input.driverName || '',
      phone: input.driverPhone || '',
      vehicle: input.driverVehicle || '',
    },
    items,
    total: invoiceTotal(items),
    memo: input.memo || '',
    photo: input.photo || null,
    signCode: newSignCode(),
    signature: null,
    signerName: '',
    signMemo: '',
    signedAt: null,
  };
  state.invoices.unshift(inv);
  commit();
  return inv;
}

export function updateInvoice(id, patch) {
  const inv = findInvoice(id);
  if (!inv) return null;
  Object.assign(inv, patch, { updatedAt: new Date().toISOString() });
  commit();
  return inv;
}

export function setInvoiceStatus(id, status) {
  const inv = findInvoice(id);
  if (!inv) return null;
  const now = new Date().toISOString();
  inv.status = status;
  inv.updatedAt = now;
  if (status === 'moving' && !inv.movingAt) inv.movingAt = now;
  if (status === 'waiting' && !inv.waitingAt) inv.waitingAt = now;
  if (status === 'sent' && !inv.sentAt) inv.sentAt = now;
  commit();
  return inv;
}

export function deleteInvoice(id) {
  const eventIds = state.events.filter((ev) => ev.invoiceId === id).map((ev) => ev.id);
  state.invoices = state.invoices.filter((inv) => inv.id !== id);
  state.events = state.events.filter((ev) => ev.invoiceId !== id);
  markDeleted('invoice', [id]);
  markDeleted('event', eventIds);
  commit();
}

export function signInvoice(id, { code, signature, signerName, memo }) {
  const inv = findInvoice(id);
  if (!inv) return { ok: false, reason: 'notfound' };
  if (String(inv.signCode).toUpperCase() !== String(code || '').toUpperCase()) return { ok: false, reason: 'code' };
  if (inv.status === 'done') return { ok: false, reason: 'already', invoice: inv };
  if (!signature) return { ok: false, reason: 'signature' };
  const now = new Date().toISOString();
  inv.signature = signature;
  inv.signerName = signerName || inv.recipient.name || '';
  inv.signMemo = memo || '';
  inv.signedAt = now;
  inv.status = 'done';
  inv.updatedAt = now;
  if (!inv.waitingAt) inv.waitingAt = now;
  commit();
  return { ok: true, invoice: inv };
}

/* 현장 */
export function addSite({ name, address, memo }) {
  const now = new Date().toISOString();
  const site = {
    id: uid('site'), code: newSiteCode(), name: name.trim(), address: (address || '').trim(), memo: (memo || '').trim(),
    members: [], createdAt: now, updatedAt: now,
  };
  state.sites.unshift(site);
  if (!Array.isArray(state.profile.joinedSites)) state.profile.joinedSites = [];
  if (!state.profile.joinedSites.includes(site.id)) state.profile.joinedSites.push(site.id);
  if (adapter.isRemote) saveLocalProfile();
  commit();
  return site;
}
export function updateSite(id, patch) {
  const site = findSite(id);
  if (!site) return null;
  Object.assign(site, patch, { updatedAt: new Date().toISOString() });
  state.invoices.forEach((inv) => {
    if (inv.siteId === id) {
      if (patch.name) inv.siteName = patch.name;
      if (patch.address !== undefined) inv.siteAddress = patch.address;
    }
  });
  commit();
  return site;
}
export function deleteSite(id) {
  state.sites = state.sites.filter((s) => s.id !== id);
  state.profile.joinedSites = (state.profile.joinedSites || []).filter((siteId) => siteId !== id);
  if (adapter.isRemote) saveLocalProfile();
  state.invoices.forEach((inv) => {
    if (inv.siteId === id) { inv.siteId = ''; inv.updatedAt = new Date().toISOString(); }
  });
  markDeleted('site', [id]);
  commit();
}
export function addSiteMember(siteId, member) {
  const site = findSite(siteId);
  if (!site) return null;
  const m = { id: uid('mem'), role: member.role || 'driver', name: member.name || '', phone: member.phone || '', vehicle: member.vehicle || '', email: member.email || '', company: member.company || '' };
  site.members.push(m);
  site.updatedAt = new Date().toISOString();
  commit();
  return m;
}
export function updateSiteMember(siteId, memberId, patch) {
  const site = findSite(siteId);
  if (!site) return null;
  const m = site.members.find((x) => x.id === memberId);
  if (!m) return null;
  Object.assign(m, patch);
  site.updatedAt = new Date().toISOString();
  commit();
  return m;
}
export function removeSiteMember(siteId, memberId) {
  const site = findSite(siteId);
  if (!site) return;
  site.members = site.members.filter((m) => m.id !== memberId);
  site.updatedAt = new Date().toISOString();
  commit();
}

/* 기사·거래처 */
export function addDriver({ name, phone, vehicle }) {
  const d = { id: uid('drv'), name: name.trim(), phone: (phone || '').trim(), vehicle: (vehicle || '').trim() };
  state.drivers.push(d);
  commit();
  return d;
}
export function updateDriver(id, patch) {
  const d = state.drivers.find((x) => x.id === id);
  if (!d) return null;
  Object.assign(d, patch);
  commit();
  return d;
}
export function deleteDriver(id) {
  state.drivers = state.drivers.filter((d) => d.id !== id);
  markDeleted('driver', [id]);
  commit();
}
export function addClient({ name, phone, email }) {
  const c = { id: uid('cli'), name: name.trim(), phone: (phone || '').trim(), email: (email || '').trim() };
  state.clients.push(c);
  commit();
  return c;
}
export function updateClient(id, patch) {
  const c = state.clients.find((x) => x.id === id);
  if (!c) return null;
  Object.assign(c, patch);
  commit();
  return c;
}
export function deleteClient(id) {
  state.clients = state.clients.filter((c) => c.id !== id);
  markDeleted('client', [id]);
  commit();
}

/* 기사 위치 기록 */
export function addEvent({ invoiceId, type, label, lat, lng, accuracy, at }) {
  const inv = findInvoice(invoiceId);
  const ev = {
    id: uid('ev'), invoiceId, invoiceNo: inv?.no || '', type,
    at: at || new Date().toISOString(), label: label || '', lat, lng, accuracy: accuracy ?? null,
  };
  state.events.unshift(ev);
  if (inv) {
    const now = ev.at;
    inv.updatedAt = now;
    if (type === 'start' && inv.status === 'sent') {
      inv.status = 'moving';
      inv.movingAt = now;
    }
    if (type === 'arrive' && inv.status !== 'done') {
      inv.status = 'waiting';
      inv.waitingAt = now;
    }
  }
  commit();
  return ev;
}
export function deleteEvent(id) {
  state.events = state.events.filter((e) => e.id !== id);
  markDeleted('event', [id]);
  commit();
}

/* 데이터 관리 */
export function exportStateJSON() {
  return JSON.stringify({ app: 'electronic-invoice', exportedAt: new Date().toISOString(), state }, null, 2);
}
export async function importStateJSON(text) {
  const parsed = JSON.parse(text);
  const next = normalize(parsed.state || parsed);
  if (!next) throw new Error('백업 파일 형식이 올바르지 않습니다.');
  state = next;
  await persistNow();
  store.notify();
  return state;
}
export async function resetAll({ keepCompany = false } = {}) {
  const company = keepCompany ? state.company : { name: '', manager: '', phone: '', address: '' };
  markDeleted('invoice', state.invoices.map((i) => i.id));
  markDeleted('site', state.sites.map((s) => s.id));
  markDeleted('event', state.events.map((e) => e.id));
  markDeleted('driver', state.drivers.map((d) => d.id));
  markDeleted('client', state.clients.map((c) => c.id));
  const tombstones = state.tombstones || [];
  state = {
    version: 1, company,
    profile: { name: '', phone: '', email: '', role: 'all', joinedSites: [] },
    invoices: [], sites: [], drivers: [], clients: [], events: [], tombstones,
    meta: { demo: false, createdAt: new Date().toISOString() },
  };
  try { localStorage.removeItem(PROFILE_KEY); } catch (err) { /* noop */ }
  await persistNow();
  store.notify();
}
export function storageUsage() {
  const bytes = adapter.usageBytes ? adapter.usageBytes() : 0;
  return { bytes, limit: 5 * 1024 * 1024 };
}

/* 오늘 기준 집계 */
export function counts() {
  const base = { all: state.invoices.length, sent: 0, moving: 0, waiting: 0, done: 0 };
  state.invoices.forEach((inv) => { if (base[inv.status] !== undefined) base[inv.status] += 1; });
  return base;
}
export function signedBetween(from, to) {
  const localDay = (iso) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  };
  return state.invoices.filter((inv) => {
    if (inv.status !== 'done' || !inv.signedAt) return false;
    const d = localDay(inv.signedAt);
    if (from && d < from) return false;
    if (to && d > to) return false;
    return true;
  }).sort((a, b) => (a.signedAt < b.signedAt ? 1 : -1));
}
