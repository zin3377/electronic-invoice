/**
 * 전자송장 · 인수증 — Cloudflare Workers 백엔드 초안
 * 런타임: Workers + D1(데이터) + R2(사진·서명)
 *
 * 배포 전에 반드시: ADMIN_TOKEN 시크릿 설정, CORS ALLOWED_ORIGIN 제한, rate limit 추가.
 * 이 파일은 "바로 연결 가능한 스캐폴드"이며, 프로덕션 보안 하드닝은 포함하지 않습니다.
 */

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8' };

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('origin') || '';
    const cors = corsHeaders(origin, env);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    try {
      const path = url.pathname.replace(/\/$/, '');

      /* ---------- 공개: 사인 화면용 단건 조회 ---------- */
      if (request.method === 'GET' && path.startsWith('/api/invoice/')) {
        const id = decodeURIComponent(path.split('/').pop());
        const code = url.searchParams.get('code') || '';
        const row = await env.DB.prepare('SELECT * FROM invoices WHERE id = ?').bind(id).first();
        if (!row) return json({ error: 'not_found' }, 404, cors);
        if (String(row.sign_code).toUpperCase() !== code.toUpperCase()) return json({ error: 'bad_code' }, 403, cors);
        return json({ invoice: rowToInvoice(row) }, 200, cors);
      }

      /* ---------- 공개: 도착지 서명 제출 ---------- */
      if (request.method === 'POST' && path.startsWith('/api/sign/')) {
        const id = decodeURIComponent(path.split('/').pop());
        const body = await request.json();
        const row = await env.DB.prepare('SELECT * FROM invoices WHERE id = ?').bind(id).first();
        if (!row) return json({ error: 'not_found' }, 404, cors);
        if (String(row.sign_code).toUpperCase() !== String(body.code || '').toUpperCase()) return json({ error: 'bad_code' }, 403, cors);
        if (row.status === 'done') return json({ invoice: rowToInvoice(row) }, 200, cors);

        let signatureKey = '';
        if (body.signature) {
          signatureKey = `signatures/${id}-${Date.now()}.png`;
          await putDataUrl(env.PHOTOS, signatureKey, body.signature);
        }
        const now = new Date().toISOString();
        const payload = JSON.parse(row.payload);
        payload.signature = body.signature || null;
        payload.signerName = body.signerName || payload.recipient?.name || '';
        payload.signMemo = body.memo || '';
        payload.signedAt = now;
        await env.DB.prepare(
          `UPDATE invoices SET status='done', signed_at=?, signed_by=?, sign_memo=?, signature_key=?, payload=?, updated_at=? WHERE id=?`
        ).bind(now, payload.signerName, payload.signMemo, signatureKey, JSON.stringify(payload), now, id).run();
        const updated = await env.DB.prepare('SELECT * FROM invoices WHERE id=?').bind(id).first();
        return json({ invoice: rowToInvoice(updated) }, 200, cors);
      }

      /* ---------- 참여: 현장 코드로 합류 ---------- */
      if (request.method === 'POST' && path === '/api/sites/join') {
        const { code, member } = await request.json();
        const site = await env.DB.prepare('SELECT * FROM sites WHERE code = ?').bind(String(code || '').toUpperCase()).first();
        if (!site) return json({ error: 'site_not_found' }, 404, cors);
        if (member && member.name) {
          await env.DB.prepare(
            `INSERT INTO site_members (id, site_id, role, name, phone, email, vehicle, joined_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(crypto.randomUUID(), site.id, member.role || 'dest', member.name, member.phone || '', member.email || '', member.vehicle || '', new Date().toISOString()).run();
        }
        const invoices = await env.DB.prepare('SELECT * FROM invoices WHERE site_id = ? ORDER BY created_at DESC').bind(site.id).all();
        return json({ site: rowToSite(site), invoices: (invoices.results || []).map(rowToInvoice) }, 200, cors);
      }

      /* ---------- 참여: 현장 송장 목록 (코드 = 현장 범위 토큰) ---------- */
      if (request.method === 'GET' && /^\/api\/sites\/[^/]+\/invoices$/.test(path)) {
        const code = decodeURIComponent(path.split('/')[3]);
        if (!(await authorizeSite(env, request, code))) return json({ error: 'unauthorized' }, 401, cors);
        const site = await env.DB.prepare('SELECT * FROM sites WHERE code = ?').bind(code.toUpperCase()).first();
        if (!site) return json({ error: 'site_not_found' }, 404, cors);
        const invoices = await env.DB.prepare('SELECT * FROM invoices WHERE site_id = ? ORDER BY created_at DESC').bind(site.id).all();
        return json({ site: rowToSite(site), invoices: (invoices.results || []).map(rowToInvoice) }, 200, cors);
      }

      /* ---------- 기사 위치 기록 ---------- */
      if (request.method === 'POST' && path.startsWith('/api/location/')) {
        const invoiceId = decodeURIComponent(path.split('/').pop());
        const body = await request.json();
        if (!(await authorizeAdmin(env, request))) return json({ error: 'unauthorized' }, 401, cors);
        await env.DB.prepare(
          `INSERT INTO events (id, invoice_id, type, at, label, lat, lng, accuracy) VALUES (?,?,?,?,?,?,?,?)`
        ).bind(crypto.randomUUID(), invoiceId, body.type === 'arrive' ? 'arrive' : 'start', body.at || new Date().toISOString(), body.label || '', body.lat ?? null, body.lng ?? null, body.accuracy ?? null).run();
        const nextStatus = body.type === 'arrive' ? 'waiting' : 'moving';
        await env.DB.prepare(`UPDATE invoices SET status=?, updated_at=? WHERE id=? AND status <> 'done'`)
          .bind(nextStatus, new Date().toISOString(), invoiceId).run();
        return json({ ok: true }, 200, cors);
      }

      /* ---------- 관리자: 전체 상태 ---------- */
      if (path === '/api/state' && request.method === 'GET') {
        if (!(await authorizeAdmin(env, request))) return json({ error: 'unauthorized' }, 401, cors);
        const row = await env.DB.prepare("SELECT json FROM app_state WHERE id='default'").first();
        return json({ state: row ? JSON.parse(row.json) : null }, 200, cors);
      }
      if (path === '/api/state' && request.method === 'PUT') {
        if (!(await authorizeAdmin(env, request))) return json({ error: 'unauthorized' }, 401, cors);
        const { state } = await request.json();
        await env.DB.prepare(
          `INSERT INTO app_state (id, json, updated_at) VALUES ('default', ?, ?)
           ON CONFLICT(id) DO UPDATE SET json=excluded.json, updated_at=excluded.updated_at`
        ).bind(JSON.stringify(state), new Date().toISOString()).run();
        await syncState(env, state);
        return json({ ok: true }, 200, cors);
      }

      /* ---------- 사진 업로드 / 조회 ---------- */
      if (path === '/api/photo' && request.method === 'POST') {
        if (!(await authorizeAdmin(env, request))) return json({ error: 'unauthorized' }, 401, cors);
        const { dataUrl, kind } = await request.json();
        const key = `${kind || 'photos'}/${crypto.randomUUID()}.jpg`;
        await putDataUrl(env.PHOTOS, key, dataUrl);
        return json({ key, url: `/api/photo/${key}` }, 200, cors);
      }
      if (request.method === 'GET' && path.startsWith('/api/photo/')) {
        const key = decodeURIComponent(path.slice('/api/photo/'.length));
        const obj = await env.PHOTOS.get(key);
        if (!obj) return new Response('not found', { status: 404 });
        return new Response(obj.body, { headers: { 'content-type': obj.httpMetadata?.contentType || 'image/jpeg', 'cache-control': 'public, max-age=86400' } });
      }

      return json({ error: 'not_found' }, 404, cors);
    } catch (err) {
      return json({ error: 'server_error', message: String(err && err.message || err) }, 500, cors);
    }
  },
};

/* ---------------- helpers ---------------- */
function corsHeaders(origin, env) {
  const allowed = (env.ALLOWED_ORIGIN || 'https://zin3377.github.io').split(',').map((s) => s.trim());
  return {
    'access-control-allow-origin': allowed.includes(origin) || origin === '' ? (origin || allowed[0]) : allowed[0],
    'access-control-allow-methods': 'GET,POST,PUT,OPTIONS',
    'access-control-allow-headers': 'content-type,authorization',
    'access-control-max-age': '86400',
    vary: 'origin',
    ...JSON_HEADERS,
  };
}
function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers });
}
async function authorizeAdmin(env, request) {
  const auth = request.headers.get('authorization') || '';
  return !!env.ADMIN_TOKEN && auth === `Bearer ${env.ADMIN_TOKEN}`;
}
async function authorizeSite(env, request, code) {
  if (await authorizeAdmin(env, request)) return true;
  const token = request.headers.get('x-site-code') || new URL(request.url).searchParams.get('site') || '';
  return String(token).toUpperCase() === String(code).toUpperCase();
}
async function putDataUrl(bucket, key, dataUrl) {
  const match = /^data:([^;]+);base64,(.*)$/.exec(dataUrl || '');
  if (!match) throw new Error('invalid data url');
  const bytes = Uint8Array.from(atob(match[2]), (c) => c.charCodeAt(0));
  await bucket.put(key, bytes, { httpMetadata: { contentType: match[1] } });
}
function rowToInvoice(row) {
  const payload = JSON.parse(row.payload || '{}');
  return {
    ...payload,
    id: row.id,
    no: row.no,
    status: row.status,
    siteId: row.site_id,
    signCode: row.sign_code,
    total: row.total,
    signedAt: row.signed_at || payload.signedAt || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    recipient: { ...(payload.recipient || {}), email: payload.recipient?.email || row.recipient_email || '' },
    signature: payload.signature || null,
    signatureKey: row.signature_key || '',
    photoKey: row.photo_key || '',
  };
}
function rowToSite(row) {
  return { id: row.id, code: row.code, name: row.name, address: row.address, memo: row.memo, createdAt: row.created_at, members: [] };
}
/** 로컬 JSON 백업을 D1 정규 테이블로 이관 */
async function syncState(env, state) {
  if (!state) return;
  for (const site of state.sites || []) {
    await env.DB.prepare(
      `INSERT INTO sites (id, code, name, address, memo, created_at) VALUES (?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET code=excluded.code, name=excluded.name, address=excluded.address, memo=excluded.memo`
    ).bind(site.id, site.code, site.name, site.address || '', site.memo || '', site.createdAt || new Date().toISOString()).run();
    for (const m of site.members || []) {
      await env.DB.prepare(
        `INSERT INTO site_members (id, site_id, role, name, phone, email, vehicle, joined_at) VALUES (?,?,?,?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET role=excluded.role, name=excluded.name, phone=excluded.phone, email=excluded.email, vehicle=excluded.vehicle`
      ).bind(m.id, site.id, m.role || 'dest', m.name, m.phone || '', m.email || '', m.vehicle || '', new Date().toISOString()).run();
    }
  }
  for (const inv of state.invoices || []) {
    await env.DB.prepare(
      `INSERT INTO invoices (id, no, site_id, site_code, status, sign_code, recipient_email, total, payload, photo_key, signature_key, signed_by, sign_memo, created_at, updated_at, signed_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET status=excluded.status, payload=excluded.payload, total=excluded.total, updated_at=excluded.updated_at`
    ).bind(
      inv.id, inv.no, inv.siteId || null, inv.siteCode || '', inv.status, inv.signCode, inv.recipient?.email || '', inv.total || 0,
      JSON.stringify(inv), inv.photoKey || '', inv.signatureKey || '', inv.signerName || '', inv.signMemo || '',
      inv.createdAt || new Date().toISOString(), inv.updatedAt || new Date().toISOString(), inv.signedAt || null,
    ).run();
  }
  for (const ev of state.events || []) {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO events (id, invoice_id, type, at, label, lat, lng, accuracy) VALUES (?,?,?,?,?,?,?,?)`
    ).bind(ev.id, ev.invoiceId, ev.type, ev.at, ev.label || '', ev.lat ?? null, ev.lng ?? null, ev.accuracy ?? null).run();
  }
}
