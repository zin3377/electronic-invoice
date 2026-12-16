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
 *
 *  AI 송장 인식(POST /api/ocr)은 프로젝트 시크릿 GEMINI_API_KEY 를 쓴다(코드·저장소에 키를 넣지 않는다).
 */

const CORS_METHODS = 'GET,POST,PUT,DELETE,OPTIONS';
const CORS_HEADERS = 'content-type,authorization,x-site-code';

// 2026-12 기준 gemini-2.5-flash 는 신규 사용자에게 제공되지 않는다("no longer available to new users").
// 빠르고 안정적인 gemini-3.1-flash-lite(thinking 끔)를 먼저 쓰고, 혼잡(503)·시간 초과 때
// 같은 계열 preview → 한 번 더 재시도 → gemini-3.8-flash 순으로 넘어간다.
// (gemini-3.5-flash-lite 는 이름·품목을 잘못 읽는 경우가 있어 쓰지 않는다)
const OCR_ATTEMPTS = [
  { model: 'gemini-3.1-flash-lite', thinking: 0, timeoutMs: 12000 },
  { model: 'gemini-3.1-flash-lite-preview', thinking: 0, timeoutMs: 12000 },
  { model: 'gemini-3.1-flash-lite', thinking: 0, timeoutMs: 15000 },
  { model: 'gemini-3.8-flash', thinking: 0, timeoutMs: 18000 },
];
const OCR_TOTAL_BUDGET_MS = 30000; // 전체 응답은 30초 안에 끝낸다(넘으면 오류 응답 → 화면이 직접 입력 안내)
const OCR_MAX_BASE64 = 8 * 1024 * 1024; // 약 6MB 이미지까지 (앱은 240KB 내외로 압축해 보냄)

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

      /* ---------- AI 송장 인식 (Gemini) ---------- */
      if (request.method === 'POST' && path === '/api/ocr') {
        if (!(await authorizeApp(env, request))) return json({ error: 'unauthorized' }, 401, cors);
        const body = await request.json().catch(() => ({}));
        let dataUrl = typeof body?.dataUrl === 'string' ? body.dataUrl : '';
        if (!dataUrl && typeof body?.imageBase64 === 'string' && body.imageBase64) {
          const mime = String(body.mimeType || 'image/jpeg').trim().toLowerCase();
          const raw = body.imageBase64.replace(/^data:[^,]*,/, '');
          dataUrl = `data:${mime};base64,${raw}`;
        }
        const image = parseImageDataUrl(dataUrl);
        if (!image) return json({ error: 'image_required' }, 400, cors);
        if (!image.mime.startsWith('image/')) return json({ error: 'unsupported_image_type' }, 400, cors);
        if (image.data.length > OCR_MAX_BASE64) return json({ error: 'image_too_large' }, 413, cors);
        if (!env.GEMINI_API_KEY) return json({ error: 'ocr_not_configured' }, 500, cors);
        try {
          const extracted = await recognizeInvoice(env.GEMINI_API_KEY, image.mime, image.data);
          // 내부 계산용 amount 는 빼고 계약된 필드만 돌려준다
          const items = (extracted.items || []).map(({ name, qty, price }) => ({ name, qty, price }));
          return json({ ok: true, ...extracted, items }, 200, cors);
        } catch (err) {
          return json({ error: 'ocr_failed', message: String((err && err.message) || err) }, 502, cors);
        }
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

/* ============================ AI 송장 인식 (Gemini) ============================ */

const OCR_PROMPT = `너는 한국 건설자재 납품 거래명세서·납품서·송장 사진에서 정보를 읽어 JSON으로 정리하는 도우미다.
사진(휴대폰 스크린샷 안에 작게 들어 있는 문서 이미지 포함)에서 아래 항목을 찾아 정확히 추출하라.

문서의 칸 이름과 JSON 필드 대응:
- '공급받는 자'(도착지) 칸의 '상호' → siteName (예: "반달건설 현장A")
- 같은 칸의 '납품장소' 또는 주소 → siteAddress
- 같은 칸의 '담당자' → recipientName
- 같은 칸의 '연락처' → recipientPhone, '이메일' → recipientEmail
- '배송기사'(운송기사) 칸의 기사명 → driverName, 연락처 → driverPhone, 차량번호 → driverVehicle
- 품목 표의 각 행: 품목(품명)과 규격을 자연스럽게 합친 이름 → items[].name, 수량 → items[].qty(숫자), 단가 → items[].price(숫자, 원), 금액 → items[].amount(숫자, 원)
- 송장번호·거래일자·납품일시·특이사항 등을 짧게 요약 → memo (예: "송장번호 SAMPLE-20261216-001 · 거래일자 2026-12-16")

규칙:
1. 맨 위 '공급자' 칸(보내는 회사)의 상호·담당자·연락처는 절대 쓰지 않는다. 반드시 '공급받는 자' 칸과 '배송기사' 칸에서만 읽는다.
2. 문서에 "(가상)", "(샘플)", "SAMPLE" 같은 예시 표기가 이름·차량번호에 붙어 있으면 실제 값에서는 빼고 적는다. (예: "김철수(가상)" → "김철수", "12가 3456 (샘플)" → "12가 3456")
3. 보이는 글자만 근거로 한다. 흐리거나 확실하지 않은 값(특히 이메일·주소)은 지어내지 말고 빈 문자열 "" 로 둔다. 문서에 없는 이메일·전화번호·이름을 만들어내지 않는다.
4. 전화번호는 문서에 적힌 형식 그대로 쓴다. (예: 010-1234-5678)
5. 단가가 없고 금액만 있으면 수량으로 나누어 단가를 구한다.
6. 단위 열의 "포·㎥·본·장" 같은 단위는 품명에 넣지 않는다.
7. 수량·단가는 숫자(정수 또는 소수)로만 적는다. 금액 단위는 원이다.
8. 품목 표에 금액 열이 있으면 각 행의 금액(amount)을 함께 읽고, 수량 × 단가 = 금액 이 맞는지 확인한다. 맞지 않으면 흐린 숫자를 다시 보고 수량·단가·금액을 바로잡는다. (예: 수량 5, 단가 12,000, 금액 60,000)`;

const OCR_SCHEMA = {
  type: 'OBJECT',
  properties: {
    siteName: { type: 'STRING' },
    siteAddress: { type: 'STRING' },
    recipientName: { type: 'STRING' },
    recipientPhone: { type: 'STRING' },
    recipientEmail: { type: 'STRING' },
    driverName: { type: 'STRING' },
    driverPhone: { type: 'STRING' },
    driverVehicle: { type: 'STRING' },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING' },
          qty: { type: 'NUMBER' },
          price: { type: 'NUMBER' },
          amount: { type: 'NUMBER' },
        },
        required: ['name', 'qty', 'price', 'amount'],
      },
    },
    memo: { type: 'STRING' },
  },
  required: ['siteName', 'siteAddress', 'recipientName', 'recipientPhone', 'recipientEmail', 'driverName', 'driverPhone', 'driverVehicle', 'items', 'memo'],
};

function parseImageDataUrl(dataUrl) {
  const m = /^data:([^;,]+);base64,(.*)$/s.exec(String(dataUrl || '').trim());
  if (!m) return null;
  const data = m[2].replace(/\s+/g, '');
  if (!data) return null;
  return { mime: m[1].trim().toLowerCase(), data };
}

async function recognizeInvoice(apiKey, mime, base64) {
  const startedAt = Date.now();
  let lastErr = null;
  let collected = [];
  for (let i = 0; i < OCR_ATTEMPTS.length; i += 1) {
    const remaining = OCR_TOTAL_BUDGET_MS - (Date.now() - startedAt);
    if (remaining < 1500) break;
    const attempt = OCR_ATTEMPTS[i];
    const timeoutMs = Math.min(attempt.timeoutMs, remaining);
    // 첫 모델은 3번 동시에 물어 필드별 다수결(합의)로 값을 정한다 — 가끔 한 번씩 생기는 오독을 걸러낸다
    const copies = i === 0 ? 3 : 1;
    const settled = await Promise.allSettled(
      Array.from({ length: copies }, () => callGeminiOcr(apiKey, attempt.model, attempt.thinking, timeoutMs, mime, base64)),
    );
    const ok = settled.filter((s) => s.status === 'fulfilled').map((s) => s.value);
    const failed = settled.filter((s) => s.status === 'rejected');
    if (failed.length) lastErr = failed[0].reason;
    collected = collected.concat(ok);
    if (collected.length >= 2) return mergeOcrResults(collected);
  }
  if (collected.length === 1) return collected[0];
  throw lastErr || new Error('인식 모델을 호출하지 못했습니다.');
}

function voteTextValues(values, fallback = '') {
  const counts = new Map();
  for (const v of values) {
    const s = String(v ?? '').trim();
    if (!s) continue;
    counts.set(s, (counts.get(s) || 0) + 1);
  }
  let best = '', bn = 0;
  for (const [v, c] of counts) if (c > bn) { bn = c; best = v; }
  const need = Math.floor(values.length / 2) + 1;
  return bn >= need ? best : fallback;
}

function voteNumValues(values, fallback = 0) {
  const counts = new Map();
  for (const v of values) {
    const n = Number(v) > 0 ? Number(v) : 0;
    counts.set(n, (counts.get(n) || 0) + 1);
  }
  let best = fallback, bn = 0;
  for (const [v, c] of counts) if (c > bn) { bn = c; best = v; }
  return best;
}

/** 2~3개의 인식 결과를 필드별 다수결로 합친다. 합의가 없는 글자는 지어내지 않고 빈 값으로 둔다. */
function mergeOcrResults(list) {
  const results = list.filter(Boolean);
  if (!results.length) throw new Error('인식 결과가 없습니다.');
  if (results.length === 1) return results[0];

  const lenCounts = new Map();
  for (const r of results) lenCounts.set(r.items.length, (lenCounts.get(r.items.length) || 0) + 1);
  let len = 0, ln = 0;
  for (const [l, c] of lenCounts) if (c > ln) { ln = c; len = l; }
  const pool = results.filter((r) => r.items.length === len);
  const items = [];
  for (let i = 0; i < len; i += 1) {
    const its = pool.map((r) => r.items[i]);
    items.push(fixItemAmount({
      name: voteTextValues(its.map((it) => it.name), its[0].name),
      qty: voteNumValues(its.map((it) => it.qty), its[0].qty),
      price: voteNumValues(its.map((it) => it.price), its[0].price),
      amount: voteNumValues(its.map((it) => it.amount), its[0].amount || 0),
    }));
  }
  return {
    siteName: voteTextValues(results.map((r) => r.siteName)),
    siteAddress: voteTextValues(results.map((r) => r.siteAddress)),
    recipientName: voteTextValues(results.map((r) => r.recipientName)),
    recipientPhone: voteTextValues(results.map((r) => r.recipientPhone)),
    recipientEmail: voteTextValues(results.map((r) => r.recipientEmail)),
    driverName: voteTextValues(results.map((r) => r.driverName)),
    driverPhone: voteTextValues(results.map((r) => r.driverPhone)),
    driverVehicle: voteTextValues(results.map((r) => r.driverVehicle)),
    items,
    memo: voteTextValues(results.map((r) => r.memo), results[0].memo),
  };
}

async function callGeminiOcr(apiKey, model, thinking, timeoutMs, mime, base64) {
  const generationConfig = {
    temperature: 0.1,
    maxOutputTokens: 4096,
    responseMimeType: 'application/json',
    responseSchema: OCR_SCHEMA,
  };
  if (thinking !== null && thinking !== undefined) generationConfig.thinkingConfig = { thinkingBudget: thinking };
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      contents: [{
        role: 'user',
        parts: [
          { text: OCR_PROMPT },
          { inlineData: { mimeType: mime, data: base64 } },
        ],
      }],
      generationConfig,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || `gemini error (${res.status})`;
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const text = parts.map((p) => p?.text || '').join('').trim();
  if (!text) throw new Error('인식 결과가 비어 있습니다(안전 필터 등).');
  let raw;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    const m = /\{[\s\S]*\}/.exec(text);
    if (!m) throw new Error('인식 결과를 해석하지 못했습니다.');
    raw = JSON.parse(m[0]);
  }
  return normalizeOcr(raw);
}

/** 수량 × 단가가 금액과 어긋나면(흐린 숫자 오독) 나누어떨어지는 쪽으로 수량이나 단가를 보정한다 */
function fixItemAmount(item) {
  const { amount } = item;
  if (amount > 0 && item.qty > 0 && item.price > 0 && Math.abs(item.qty * item.price - amount) > Math.max(1, amount * 0.02)) {
    const q2 = amount / item.price;
    const p2 = amount / item.qty;
    if (q2 > 0 && Math.abs(q2 - Math.round(q2)) < 0.01) item.qty = Math.round(q2);
    else if (p2 > 0 && Math.abs(p2 - Math.round(p2)) < 0.01) item.price = Math.round(p2);
  }
  return item;
}

function normalizeOcr(raw) {
  const obj = (raw && typeof raw === 'object') ? raw : {};  const str = (v) => (v == null ? '' : String(v)).replace(/\s+/g, ' ').trim().slice(0, 300);
  const num = (v) => {
    if (typeof v === 'number' && Number.isFinite(v)) return v > 0 ? v : 0;
    const n = Number(String(v ?? '').replace(/[^0-9.\-]/g, ''));
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  const items = (Array.isArray(obj.items) ? obj.items : [])
    .map((it) => fixItemAmount({
      name: str(it?.name),
      qty: num(it?.qty),
      price: num(it?.price),
      amount: num(it?.amount),
    }))
    .filter((it) => it.name)
    .slice(0, 80);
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
