// 서버 API 계약 점검 (로컬에서 실행) — 상태·미디어·서명·참여·병합
const BASE = process.env.BASE || 'https://electronic-invoice-api.pages.dev';
const TOKEN = process.env.TOKEN;

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const SIG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const auth = { authorization: `Bearer ${TOKEN}` };
const jh = { ...auth, 'content-type': 'application/json' };

async function call(path, opts = {}) {
  const res = await fetch(BASE + path, opts);
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch (e) { data = text.slice(0, 120); }
  return { status: res.status, data, headers: res.headers };
}

const results = [];
function check(name, cond, extra = '') {
  results.push({ name, ok: !!cond, extra });
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
}

(async () => {
  // 0. 초기 상태
  let r = await call('/api/state', { headers: auth });
  check('GET state (토큰)', r.status === 200, `status=${r.status} state=${JSON.stringify(r.data.state)?.slice(0, 40)}`);

  const now = new Date().toISOString();
  const siteId = 'site_test_' + Date.now();
  const invId = 'inv_test_' + Date.now();
  const stateA = {
    version: 1,
    company: { name: '테스트회사', manager: '홍길동', phone: '010-0000-0000', address: '서울 중구 세종대로 110' },
    profile: { name: '', phone: '', email: '', role: 'all', joinedSites: [siteId] },
    sites: [{ id: siteId, code: 'SITE-TEST', name: '서울 테스트 현장', address: '서울 중구 세종대로 110', memo: '', members: [], createdAt: now, updatedAt: now }],
    invoices: [{
      id: invId, no: 'SJ-900', status: 'sent', createdAt: now, updatedAt: now, sentAt: now,
      siteId, siteName: '서울 테스트 현장', siteAddress: '서울 중구 세종대로 110',
      sender: { company: '테스트회사', manager: '홍길동', phone: '010-0000-0000' },
      recipient: { name: '이수취', phone: '010-1111-2222', email: 'test@example.com' },
      driver: { name: '김기사', phone: '010-3333-4444', vehicle: '11가 1111' },
      items: [{ name: '합판 12T', qty: 10, unitPrice: 18000 }],
      total: 180000, memo: '', photo: { dataUrl: PNG, width: 1, height: 1, bytes: 70, originalBytes: 70 },
      signCode: 'SIGN-TEST', signature: null, signerName: '', signMemo: '', signedAt: null,
    }],
    drivers: [], clients: [], events: [], tombstones: [], meta: { demo: false, createdAt: now },
  };

  // 1. 저장 (사진 포함)
  r = await call('/api/state', { method: 'PUT', headers: jh, body: JSON.stringify({ state: stateA }) });
  check('PUT state (사진 포함)', r.status === 200 && r.data.ok, `status=${r.status}`);
  const savedInv = r.data.state?.invoices?.find((i) => i.id === invId);
  check('사진이 mediaId 로 분리됨(본문은 media)', !!savedInv?.photo?.mediaId && !String(savedInv?.photo?.dataUrl || '').startsWith('data:'), JSON.stringify(savedInv?.photo).slice(0, 160));
  check('사진 URL 응답', typeof savedInv?.photo?.dataUrl === 'string' && savedInv.photo.dataUrl.startsWith(BASE), savedInv?.photo?.dataUrl);

  // 2. 미디어 조회
  const mediaUrl = savedInv?.photo?.dataUrl;
  let res = await fetch(mediaUrl);
  check('GET media 바이트', res.ok && (await res.arrayBuffer()).byteLength > 0, `status=${res.status} type=${res.headers.get('content-type')}`);

  // 3. 새 기기에서 불러오기 (사진 URL만, 본문 없음)
  r = await call('/api/state', { headers: auth });
  const loaded = r.data.state?.invoices?.find((i) => i.id === invId);
  check('새 기기에서 송장 조회', !!loaded, loaded ? `${loaded.no} / ${loaded.siteName}` : 'none');

  // 4. 사인 링크 조회 (코드 없이/있이)
  r = await call(`/api/invoice/${invId}?code=WRONG`);
  check('사인 조회 — 잘못된 코드 403', r.status === 403, `status=${r.status}`);
  r = await call(`/api/invoice/${invId}?code=sign-test`);
  check('사인 조회 — 코드 일치(소문자 허용)', r.status === 200 && r.data.invoice?.id === invId, `status=${r.status}`);

  // 5. 서명 제출 → 인수완료
  r = await call(`/api/sign/${invId}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: 'SIGN-TEST', signature: SIG, signerName: '이수취', memo: '자재 이상 없음' }) });
  check('서명 제출', r.status === 200 && r.data.invoice?.status === 'done', `status=${r.status} sign=${String(r.data.invoice?.signature).slice(0, 60)}`);
  check('서명 이미지 URL', typeof r.data.invoice?.signature === 'string' && r.data.invoice.signature.includes('/api/media/'));
  res = await fetch(r.data.invoice.signature);
  check('서명 이미지 다운로드', res.ok, `status=${res.status}`);

  // 6. 같은 송장 재서명 → alreadySigned
  r = await call(`/api/sign/${invId}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: 'SIGN-TEST', signature: SIG, signerName: '이수취' }) });
  check('중복 서명 방지', r.status === 200 && r.data.alreadySigned === true, JSON.stringify(r.data).slice(0, 120));

  // 7. 현장 참여 (다른 기기)
  r = await call('/api/sites/join', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: 'site-test', member: { role: 'driver', name: '박참여', phone: '010-9999-8888' } }) });
  check('현장 참여', r.status === 200 && r.data.site?.id === siteId, `status=${r.status} members=${r.data.site?.members?.length}`);
  check('참여 응답에 현장 송장 포함', Array.isArray(r.data.invoices) && r.data.invoices.some((i) => i.id === invId));
  const memberJoins = r.data.site?.members?.filter((m) => m.name === '박참여').length;
  check('참여 멤버 중복 없음(같은 요청 2번째)', memberJoins === 1, `count=${memberJoins}`);

  // 8. 다른 기기의 오래된 상태로 저장해도 데이터가 지워지지 않는지 (병합)
  const staleState = { ...stateA, invoices: [], sites: [], profile: { name: '박참여', role: 'driver', joinedSites: [] } };
  r = await call('/api/state', { method: 'PUT', headers: jh, body: JSON.stringify({ state: staleState }) });
  const afterMerge = r.data.state?.invoices?.find((i) => i.id === invId);
  check('다른 기기 저장 후에도 송장 유지(병합)', !!afterMerge && afterMerge.status === 'done', `invoices=${r.data.state?.invoices?.length}`);

  // 9. 삭제 표시(tombstone) 반영
  const tombState = { ...stateA, invoices: [], sites: [], tombstones: [{ kind: 'invoice', id: invId, at: new Date(Date.now() + 1000).toISOString() }, { kind: 'site', id: siteId, at: new Date(Date.now() + 1000).toISOString() }] };
  r = await call('/api/state', { method: 'PUT', headers: jh, body: JSON.stringify({ state: tombState }) });
  const goneInv = r.data.state?.invoices?.some((i) => i.id === invId);
  check('삭제 표시 후 송장 제거', !goneInv, `invoices=${r.data.state?.invoices?.length} sites=${r.data.state?.sites?.length}`);

  // 10. 인증 없이 쓰기 차단
  r = await call('/api/state', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ state: tombState }) });
  check('토큰 없이 저장 차단', r.status === 401, `status=${r.status}`);

  // 11. CORS
  res = await fetch(BASE + '/api/state', { method: 'OPTIONS', headers: { origin: 'https://zin3377.github.io', 'access-control-request-method': 'PUT' } });
  check('CORS 프리플라이트', res.status === 204 && res.headers.get('access-control-allow-origin') === 'https://zin3377.github.io', `${res.status} ${res.headers.get('access-control-allow-origin')}`);

  const failed = results.filter((x) => !x.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})();
