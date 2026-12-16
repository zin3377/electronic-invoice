/**
 * 전자송장 · 인수증 — Cloudflare Workers + D1 백엔드 (무료 플랜, R2 불필요)
 *
 *  · 데이터: D1 의 app_state 1행(JSON) + media(사진·서명 base64) 테이블
 *  · 사진·서명 본문은 app_state 에 넣지 않고 media 로 분리한다 (D1 1행 한도 1MB 회피)
 *  · 여러 기기가 같은 상태를 저장해도 서로의 데이터를 지우지 않도록 PUT 은 "병합"한다
 *  · 앱 전체 상태는 공용 토큰(ADMIN_TOKEN)으로 보호하고, 사인 화면용 조회·서명 제출·현장 참여는
 *    사인 코드 / 현장 코드만으로 열린다(도착지가 앱 토큰을 가질 필요 없음)
 *
 * 배포: wrangler d1 execute electronic-invoice --file=schema.sql --remote
 *       wrangler secret put ADMIN_TOKEN
 *       wrangler deploy
 */

const CORS_METHODS = 'GET,POST,PUT,DELETE,OPTIONS';
const CORS_HEADERS = 'content-type,authorization,x-site-code';

/** Cloudflare Pages(Functions/Advanced mode) 와 Workers 양쪽에서 쓰는 진입점 */
export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname !== '/api' && !pathname.startsWith('/api/')) {
      // API 이외의 경로는 정적 파일(안내 페이지)로 넘긴다
      if (env && env.ASSETS) return env.ASSETS.fetch(request);
      return new Response('not found', { status: 404 });
    }
    return handleApi(request, env, ctx);
  },
};

async function handleApi(request, env) {
    const url = new URL(request.url);
    const origin = url.origin;
    const cors = corsHeaders(request.headers.get('origin') || '', env);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    try {
      const path = url.pathname.replace(/\/+$/, '') || '/';

      /* ---------- 상태 확인 ---------- */
      if (request.method === 'GET' && path === '/api/health') {
        const row = await env.DB.prepare("SELECT updated_at FROM app_state WHERE id='default'").first();
        return json({ ok: true, service: 'electronic-invoice-api', stateUpdatedAt: row?.updated_at || null }, 200, cors);
      }

      /* ---------- 미디어(사진·서명) ---------- */
      if (request.method === 'POST' && path === '/api/media') {
        if (!(await authorizeApp(env, request))) return json({ error: 'unauthorized' }, 401, cors);
        const body = await request.json();
        const saved = await saveMedia(env, body?.dataUrl, body?.kind);
        return json(saved, 200, cors);
      }
      if (request.method === 'GET' && path.startsWith('/api/media/')) {
        const id = decodeURIComponent(path.slice('/api/media/'.length));
        const row = await env.DB.prepare('SELECT mime, data FROM media WHERE id = ?').bind(id).first();
        if (!row) return new Response('not found', { status: 404, headers: cors });
        return new Response(b64ToBytes(row.data), {
          headers: {
            'content-type': row.mime || 'application/octet-stream',
            'cache-control': 'public, max-age=31536000, immutable',
            'access-control-allow-origin': cors['access-control-allow-origin'],
            vary: 'origin',
          },
        });
      }

      /* ---------- 공개: 사인 화면용 단건 조회 (사인 코드 필요) ---------- */
      if (request.method === 'GET' && path.startsWith('/api/invoice/')) {
        const id = decodeURIComponent(path.split('/').pop());
        const code = url.searchParams.get('code') || '';
        const state = await readState(env);
        const inv = state ? (state.invoices || []).find((i) => i.id === id) : null;
        if (!inv) return json({ error: 'not_found' }, 404, cors);
        if (String(inv.signCode || '').toUpperCase() !== String(code).toUpperCase()) return json({ error: 'bad_code' }, 403, cors);
        return json({ invoice: presentInvoice(inv, origin) }, 200, cors);
      }

      /* ---------- 공개: 도착지 서명 제출 ---------- */
      if (request.method === 'POST' && path.startsWith('/api/sign/')) {
        const id = decodeURIComponent(path.split('/').pop());
        const body = await request.json().catch(() => ({}));
        const state = await readState(env);
        const inv = state ? (state.invoices || []).find((i) => i.id === id) : null;
        if (!inv || !state) return json({ error: 'not_found' }, 404, cors);
        if (String(inv.signCode || '').toUpperCase() !== String(body?.code || '').toUpperCase()) return json({ error: 'bad_code' }, 403, cors);
        if (inv.status === 'done' && inv.signatureMediaId) return json({ invoice: presentInvoice(inv, origin), alreadySigned: true }, 200, cors);
        if (!body?.signature) return json({ error: 'signature_required' }, 400, cors);

        const saved = await saveMedia(env, body.signature, 'signature');
        const now = new Date().toISOString();
        inv.signatureMediaId = saved.id;
        inv.signature = null;
        inv.signerName = body.signerName || inv.recipient?.name || '';
        inv.signMemo = body.memo || '';
        inv.signedAt = now;
        inv.status = 'done';
        if (!inv.waitingAt) inv.waitingAt = now;
        inv.updatedAt = now;
        await writeState(env, state);
        return json({ invoice: presentInvoice(inv, origin) }, 200, cors);
      }

      /* ---------- 공개: 현장 참여 코드로 합류 ---------- */
      if (request.method === 'POST' && path === '/api/sites/join') {
        const body = await request.json().catch(() => ({}));
        const code = String(body?.code || '').trim().toUpperCase();
        if (!code) return json({ error: 'code_required' }, 400, cors);
        const state = await readState(env);
        const site = state ? (state.sites || []).find((s) => String(s.code || '').toUpperCase() === code) : null;
        if (!site) return json({ error: 'site_not_found' }, 404, cors);

        const member = body?.member;
        if (member && member.name) {
          site.members = Array.isArray(site.members) ? site.members : [];
          const exists = site.members.some((m) => m.name === member.name && (m.role || 'dest') === (member.role || 'dest'));
          if (!exists) {
            site.members.push({
              id: `mem_${crypto.randomUUID()}`,
              role: ['origin', 'driver', 'dest'].includes(member.role) ? member.role : 'dest',
              name: member.name,
              phone: member.phone || '',
              email: member.email || '',
              vehicle: member.vehicle || '',
            });
            site.updatedAt = new Date().toISOString();
            await writeState(env, state);
          }
        }
        const invoices = (state.invoices || [])
          .filter((i) => i.siteId === site.id)
          .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
          .slice(0, 200)
          .map((i) => presentInvoice(i, origin));
        return json({ site: presentSite(site), invoices }, 200, cors);
      }

      /* ---------- 기사 위치 기록 (사진 없이 이벤트만 추가) ---------- */
      if (request.method === 'POST' && path.startsWith('/api/location/')) {
        const invoiceId = decodeURIComponent(path.split('/').pop());
        const body = await request.json().catch(() => ({}));
        if (!(await authorizeApp(env, request))) return json({ error: 'unauthorized' }, 401, cors);
        const state = await readState(env);
        if (!state) return json({ error: 'not_found' }, 404, cors);
        const inv = (state.invoices || []).find((i) => i.id === invoiceId);
        if (!inv) return json({ error: 'not_found' }, 404, cors);
        const now = new Date().toISOString();
        const ev = {
          id: `ev_${crypto.randomUUID()}`,
          invoiceId,
          invoiceNo: inv.no || '',
          type: body.type === 'arrive' ? 'arrive' : 'start',
          at: body.at || now,
          label: body.label || '',
          lat: body.lat ?? null,
          lng: body.lng ?? null,
          accuracy: body.accuracy ?? null,
        };
        state.events = Array.isArray(state.events) ? state.events : [];
        state.events.unshift(ev);
        if (inv.status !== 'done') {
          inv.status = ev.type === 'arrive' ? 'waiting' : 'moving';
          if (ev.type === 'arrive' && !inv.waitingAt) inv.waitingAt = ev.at;
          if (ev.type === 'start' && !inv.movingAt) inv.movingAt = ev.at;
          inv.updatedAt = ev.at;
        }
        await writeState(env, state);
        return json({ ok: true, event: ev }, 200, cors);
      }

      /* ---------- 앱 전체 상태 ---------- */
      if (path === '/api/state' && request.method === 'GET') {
        if (!(await authorizeApp(env, request))) return json({ error: 'unauthorized' }, 401, cors);
        const state = await readState(env);
        return json({ state: state ? presentState(state, origin) : null }, 200, cors);
      }
      if (path === '/api/state' && request.method === 'PUT') {
        if (!(await authorizeApp(env, request))) return json({ error: 'unauthorized' }, 401, cors);
        const body = await request.json();
        if (!body || typeof body.state !== 'object' || !body.state) return json({ error: 'bad_state' }, 400, cors);
        const prev = await readState(env);
        const merged = mergeStates(prev, body.state);
        const stored = await extractMedia(env, merged);
        await writeState(env, stored);
        return json({ ok: true, state: presentState(stored, origin) }, 200, cors);
      }

      return json({ error: 'not_found' }, 404, cors);
    } catch (err) {
      return json({ error: 'server_error', message: String((err && err.message) || err) }, 500, cors);
    }
}

/* ============================ 저장소 ============================ */

async function readState(env) {
  const row = await env.DB.prepare("SELECT json FROM app_state WHERE id='default'").first();
  if (!row) return null;
  try {
    return sanitizeState(JSON.parse(row.json));
  } catch (err) {
    return null;
  }
}

async function writeState(env, state) {
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO app_state (id, json, updated_at) VALUES ('default', ?, ?)
     ON CONFLICT(id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at`,
  ).bind(JSON.stringify(state), now).run();
}

async function saveMedia(env, dataUrl, kind = 'photo') {
  const match = /^data:([^;,]+)(?:;base64)?,(.*)$/s.exec(String(dataUrl || ''));
  if (!match) throw new Error('invalid data url');
  const mime = match[1];
  const data = match[2];
  const id = await sha256hex(data);
  await env.DB.prepare(
    `INSERT OR IGNORE INTO media (id, kind, mime, bytes, data, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
  ).bind(id, kind === 'signature' ? 'signature' : 'photo', mime, Math.round(data.length * 0.75), data, new Date().toISOString()).run();
  return { id, mime, kind: kind === 'signature' ? 'signature' : 'photo', bytes: Math.round(data.length * 0.75) };
}

/* ============================ 상태 병합 ============================ */

const COLLECTIONS = [
  ['invoices', 'invoice', (e) => e.updatedAt || e.createdAt || ''],
  ['sites', 'site', (e) => e.updatedAt || e.createdAt || ''],
  ['drivers', 'driver', (e) => e.updatedAt || e.createdAt || ''],
  ['clients', 'client', (e) => e.updatedAt || e.createdAt || ''],
  ['events', 'event', (e) => e.at || ''],
];

function sanitizeState(raw) {
  const s = (raw && typeof raw === 'object') ? raw : {};
  return {
    version: 1,
    company: asObject(s.company),
    profile: asObject(s.profile),
    invoices: asArray(s.invoices),
    sites: asArray(s.sites).map((site) => ({ ...site, members: asArray(site.members) })),
    drivers: asArray(s.drivers),
    clients: asArray(s.clients),
    events: asArray(s.events),
    tombstones: asArray(s.tombstones),
    meta: asObject(s.meta),
  };
}
function asArray(v) { return Array.isArray(v) ? v.filter((x) => x && typeof x === 'object' && x.id) : []; }
function asObject(v) { return (v && typeof v === 'object' && !Array.isArray(v)) ? v : {}; }

function mergeStates(prev, incoming) {
  const next = sanitizeState(incoming);
  if (!prev) return next;
  const base = sanitizeState(prev);

  const out = {
    version: 1,
    company: mergeScalarObject(base.company, next.company),
    profile: mergeScalarObject(base.profile, next.profile),
    meta: { ...base.meta, ...next.meta },
    tombstones: mergeTombstones(base.tombstones, next.tombstones),
  };

  for (const [key, , stamp] of COLLECTIONS) {
    const map = new Map();
    for (const item of base[key]) map.set(item.id, item);
    for (const item of next[key]) {
      const cur = map.get(item.id);
      if (!cur) { map.set(item.id, item); continue; }
      if (String(stamp(item)) >= String(stamp(cur))) map.set(item.id, item);
    }
    out[key] = Array.from(map.values());
  }

  // 삭제 표시(tombstone) 반영 — 표시 이후에 수정된 항목만 살린다
  const dead = new Map(out.tombstones.map((t) => [`${t.kind}:${t.id}`, String(t.at || '')]));
  for (const [key, kind, stamp] of COLLECTIONS) {
    out[key] = out[key].filter((item) => {
      const at = dead.get(`${kind}:${item.id}`);
      return !at || at < String(stamp(item));
    });
  }
  return out;
}

function mergeScalarObject(base, next) {
  const blank = (obj) => !Object.values(obj || {}).some((v) => (Array.isArray(v) ? v.length : v !== '' && v != null));
  if (blank(next) && !blank(base)) return base;
  return { ...base, ...next };
}

function mergeTombstones(a, b) {
  const cutoff = Date.now() - 1000 * 60 * 60 * 24 * 60; // 60일 지난 표시는 버린다
  const map = new Map();
  for (const t of [...a, ...b]) {
    if (!t || !t.id || !t.kind) continue;
    const at = String(t.at || '');
    const key = `${t.kind}:${t.id}`;
    const cur = map.get(key);
    if (!cur || String(cur.at || '') < at) map.set(key, { kind: t.kind, id: t.id, at });
  }
  return Array.from(map.values()).filter((t) => {
    const time = Date.parse(t.at);
    return !Number.isFinite(time) || time >= cutoff;
  }).slice(-500);
}

/* ---------- 사진·서명 분리(저장) / 되살리기(응답) ---------- */

async function extractMedia(env, state) {
  const out = JSON.parse(JSON.stringify(state));
  for (const inv of out.invoices) {
    if (inv.photo) {
      const dataUrl = inv.photo.dataUrl;
      if (typeof dataUrl === 'string' && dataUrl.startsWith('data:')) {
        const saved = await saveMedia(env, dataUrl, 'photo');
        inv.photo = {
          mediaId: saved.id,
          mime: saved.mime,
          bytes: saved.bytes,
          width: inv.photo.width,
          height: inv.photo.height,
          originalBytes: inv.photo.originalBytes,
        };
      } else {
        const mediaId = inv.photo.mediaId || mediaIdFromUrl(dataUrl);
        inv.photo = mediaId
          ? { mediaId, mime: inv.photo.mime, bytes: inv.photo.bytes, width: inv.photo.width, height: inv.photo.height, originalBytes: inv.photo.originalBytes }
          : null;
      }
    }
    if (typeof inv.signature === 'string' && inv.signature) {
      if (inv.signature.startsWith('data:')) {
        const saved = await saveMedia(env, inv.signature, 'signature');
        inv.signatureMediaId = saved.id;
      } else {
        const mediaId = mediaIdFromUrl(inv.signature);
        if (mediaId) inv.signatureMediaId = mediaId;
      }
    }
    inv.signature = null;
    if (!inv.signatureMediaId) delete inv.signatureMediaId;
  }
  return out;
}

function presentState(state, origin) {
  return { ...state, invoices: (state.invoices || []).map((inv) => presentInvoice(inv, origin)) };
}
function presentSite(site) {
  return { ...site, members: Array.isArray(site.members) ? site.members : [] };
}
function presentInvoice(inv, origin) {
  const out = { ...inv };
  if (out.photo && out.photo.mediaId) {
    out.photo = { ...out.photo, dataUrl: `${origin}/api/media/${out.photo.mediaId}` };
  }
  out.signature = out.signatureMediaId ? `${origin}/api/media/${out.signatureMediaId}` : null;
  return out;
}
function mediaIdFromUrl(url) {
  const m = /\/api\/media\/([^/?#]+)/.exec(String(url || ''));
  return m ? decodeURIComponent(m[1]) : '';
}

/* ============================ 인증·유틸 ============================ */

function corsHeaders(origin, env) {
  const allowed = String(env.ALLOWED_ORIGIN || 'https://zin3377.github.io')
    .split(',').map((s) => s.trim()).filter(Boolean);
  const allowOrigin = origin && allowed.includes(origin) ? origin : allowed[0];
  return {
    'access-control-allow-origin': allowOrigin,
    'access-control-allow-methods': CORS_METHODS,
    'access-control-allow-headers': CORS_HEADERS,
    'access-control-max-age': '86400',
    vary: 'origin',
    'content-type': 'application/json; charset=utf-8',
  };
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers });
}

async function authorizeApp(env, request) {
  // 앱(js/config.js)이 들고 있는 공용 키. 현장 코드만 가진 참여자는
  // /api/sites/join · /api/invoice · /api/sign 공개 경로만 쓸 수 있다.
  const token = String(env.ADMIN_TOKEN || '');
  if (!token) return false;
  return (request.headers.get('authorization') || '') === `Bearer ${token}`;
}

async function sha256hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 40);
}

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}
