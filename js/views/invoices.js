/* 송장(홈) — 목록·필터·등록·상세 */
import {
  STATUS, store, addInvoice, addSite, addDriver, updateDriver, deleteInvoice,
  findInvoice, setInvoiceStatus, updateProfile, addClient, joinedSiteIds,
} from '../store.js';
import {
  esc, icon, toast, openSheet, closeSheet, confirmDialog, compressImage, kb, won, num,
  fmtDate, fmtDateTime, addressFieldHtml, wireAddressSearch, prepareOcrImage, photoImg,
} from '../utils.js';
import { captureLocationEvent } from './location.js';
import { recognizeInvoiceOnDevice } from '../ocr.js';
import {
  statusBadge, driverText, openSendSheet, signUrl, openSignCodeSheet, copySignLink, sendSms,
} from '../ui.js';

const ui = { filter: 'all', q: '' };

export async function renderInvoices(ctx) {
  const { root } = ctx;
  const s = store.state;
  const visibleInvoices = s.invoices.filter(matchesRoleInvoice);
  const counts = { all: visibleInvoices.length, sent: 0, moving: 0, waiting: 0, done: 0 };
  visibleInvoices.forEach((inv) => { if (counts[inv.status] !== undefined) counts[inv.status] += 1; });

  root.innerHTML = `
    <div class="page-head">
      <div class="grow">
        <h1>송장</h1>
        <p>사진 한 장으로 등록하고, 도착지 손가락 사인까지</p>
      </div>
    </div>

    ${roleSwitcher()}
    <div class="stats" role="tablist" aria-label="상태 필터">
      ${statCard('all', '전체', counts.all, ui.filter === 'all')}
      ${statCard('sent', '발송', counts.sent, ui.filter === 'sent', 'sent')}
      ${statCard('moving', '배송중', counts.moving, ui.filter === 'moving', 'moving')}
      ${statCard('waiting', '사인대기', counts.waiting, ui.filter === 'waiting', 'waiting')}
      ${statCard('done', '인수완료', counts.done, ui.filter === 'done', 'done')}
    </div>

    <div class="searchbar">
      ${icon('search')}
      <input id="invSearch" type="search" placeholder="송장번호 · 현장 · 수취인 · 기사 · 차량번호 검색" value="${esc(ui.q)}" autocomplete="off" />
    </div>

    <div class="fab-row">
      <button class="btn btn-primary btn-lg grow" type="button" id="btnRegister">${icon('plus')}송장 촬영/등록</button>
      <button class="btn btn-lg" type="button" id="btnCode" title="받은 사인 코드로 열기">${icon('clipboard')}<span class="nowrap">사인 코드</span></button>
    </div>

    <div class="inv-list" id="invList"></div>
  `;

  const list = root.querySelector('#invList');
  list.innerHTML = visibleInvoices.length
    ? visibleInvoices.map(invoiceCard).join('')
    : (s.invoices.length
      ? `<div class="empty"><div class="ico">${icon('search')}</div><h3>내 역할에 배정된 송장이 없습니다</h3><p>위 역할에서 전체를 선택하거나 설정에서 내 이름을 확인해 주세요.</p></div>`
      : emptyState());

  const apply = () => applyFilter(root);
  apply();

  root.querySelectorAll('[data-stat]').forEach((el) => {
    el.addEventListener('click', () => {
      ui.filter = el.dataset.stat;
      root.querySelectorAll('[data-stat]').forEach((x) => x.classList.toggle('is-active', x.dataset.stat === ui.filter));
      apply();
    });
  });

  const search = root.querySelector('#invSearch');
  search.addEventListener('input', () => { ui.q = search.value; apply(); });

  root.querySelectorAll('[data-role]').forEach((btn) => {
    btn.addEventListener('click', () => {
      updateProfile({ role: btn.dataset.role });
      toast(`내 역할을 "${ROLE_LABEL[btn.dataset.role]}"로 바꿨습니다.`);
    });
  });

  root.querySelector('#btnRegister').addEventListener('click', () => openRegisterSheet(ctx));
  root.querySelector('#btnCode').addEventListener('click', () => openSignCodeSheet({
    onFound: (code) => {
      const inv = store.state.invoices.find((i) => String(i.signCode).toUpperCase() === code.toUpperCase());
      if (!inv) { toast('해당 사인 코드의 송장이 없습니다.', 'err'); return; }
      location.href = signUrl(inv);
    },
  }));

  list.addEventListener('click', (e) => {
    const card = e.target.closest('.inv');
    if (!card) return;
    const id = card.dataset.id;
    if (e.target.closest('[data-copy]')) { const inv = findInvoice(id); if (inv) copySignLink(inv); return; }
    if (e.target.closest('[data-share]')) { const inv = findInvoice(id); if (inv) openSendSheet(inv); return; }
    if (e.target.closest('[data-sms]')) { const inv = findInvoice(id); if (inv) sendSms(inv); return; }
    if (e.target.closest('[data-sign]')) {
      const inv = findInvoice(id);
      if (inv) location.href = signUrl(inv);
      return;
    }
    const quick = e.target.closest('[data-quick]');
    if (quick) {
      const inv = findInvoice(id);
      if (!inv) return;
      quick.disabled = true;
      const type = quick.dataset.quick;
      quick.innerHTML = `${icon('refresh')}확인 중`;
      captureLocationEvent(inv, type).then((res) => {
        if (res.ok) toast(`${type === 'start' ? '상차 출발' : '현장 도착'} 기록 완료 · ${res.label}`, 'ok');
        else toast(res.message, 'err');
      }).finally(() => { renderInvoices(ctx); });
      return;
    }
    openInvoiceDetail(ctx, id);
  });
}

export function roleSwitcher() {
  const p = store.state.profile || { role: 'all' };
  const role = p.role || 'all';
  const hint = {
    all: '전체 송장을 봅니다.',
    origin: joinedSiteIds().length ? `참여한 현장 ${joinedSiteIds().length}곳의 송장을 봅니다.` : '참여한 현장이 없어 전체 송장을 봅니다.',
    driver: p.name ? `${p.name} 기사에게 배정된 송장만 봅니다.` : '설정에서 내 이름을 등록하면 내 송장만 골라 볼 수 있습니다.',
    dest: p.name ? `${p.name} 님 앞으로 온 송장만 봅니다.` : '설정에서 내 이름·이메일을 등록하면 내 송장만 골라 볼 수 있습니다.',
  }[role];
  return `
    <div class="seg" role="tablist" aria-label="내 역할">
      ${Object.entries(ROLE_LABEL).map(([k, label]) => `<button type="button" data-role="${k}" aria-selected="${k === role}">${label}</button>`).join('')}
    </div>
    <div class="tiny muted" style="margin:6px 2px 2px">${esc(hint)} <a href="#/settings" style="font-weight:700">내 정보 변경</a></div>`;
}
const ROLE_LABEL = { all: '전체', origin: '출발지', driver: '운송기사', dest: '도착지' };

function matchesRoleInvoice(inv) {
  const p = store.state.profile || { role: 'all' };
  const role = p.role || 'all';
  if (role === 'all') return true;
  const joined = joinedSiteIds();
  if (role === 'origin') return joined.length ? joined.includes(inv.siteId || '') : true;
  if (role === 'driver') return p.name ? (inv.driver?.name || '') === p.name : true;
  if (role === 'dest') {
    if (!p.name && !p.email) return true;
    return (p.name && (inv.recipient?.name || '') === p.name) || (p.email && (inv.recipient?.email || '') === p.email);
  }
  return true;
}
function statCard(key, label, n, active, cls = '') {
  return `<button class="stat ${cls} ${active ? 'is-active' : ''}" type="button" data-stat="${key}" aria-pressed="${active}">
    <div class="n">${n}</div><div class="l">${label}</div></button>`;
}

function invoiceCard(inv) {
  const haystack = [
    inv.no, inv.siteName, inv.recipient?.name, inv.recipient?.phone,
    inv.driver?.name, inv.driver?.phone, inv.driver?.vehicle, inv.sender?.company,
    ...(inv.items || []).map((it) => it.name),
  ].filter(Boolean).join(' ').toLowerCase();
  const thumb = inv.photo?.dataUrl
    ? photoImg(inv.photo.dataUrl, `${inv.no} 송장 사진`, 'loading="lazy"')
    : icon('image');
  const driver = driverText(inv.driver);
  const role = store.state.profile?.role || 'all';
  const actions = role === 'driver'
    ? `<button class="btn btn-sm btn-primary" type="button" data-quick="start">${icon('route')}출발</button>
       <button class="btn btn-sm btn-amber" type="button" data-quick="arrive">${icon('pin')}도착</button>
       <button class="btn btn-sm btn-dark" type="button" data-open>${icon('file')}상세</button>`
    : role === 'dest'
      ? `<button class="btn btn-sm btn-primary" type="button" data-sign>${icon('pen')}사인하기</button>
         <button class="btn btn-sm" type="button" data-share>${icon('share')}이메일</button>
         <button class="btn btn-sm btn-dark" type="button" data-open>${icon('file')}상세</button>`
      : `<button class="btn btn-sm btn-primary" type="button" data-share>${icon('share')}이메일</button>
         <button class="btn btn-sm" type="button" data-sms>${icon('phone')}문자</button>
         <button class="btn btn-sm" type="button" data-copy>${icon('copy')}링크 복사</button>
         <button class="btn btn-sm btn-dark" type="button" data-open>${icon('file')}상세</button>`;
  return `
  <article class="inv ${inv.status === 'done' ? 'signed' : ''}" data-id="${inv.id}" data-status="${inv.status}"
    data-site="${esc(inv.siteId || '')}" data-driver="${esc(inv.driver?.name || '')}"
    data-recipient="${esc(inv.recipient?.name || '')}" data-email="${esc(inv.recipient?.email || '')}"
    data-search="${esc(haystack)}">
    <div class="inv-top" data-open>
      <div class="inv-thumb">${thumb}</div>
      <div class="inv-head">
        <div class="inv-no">${esc(inv.no)} ${statusBadge(inv.status)}</div>
        <div class="inv-site">${icon('pin')}<span>${esc(inv.siteName || '현장 미지정')}</span></div>
        <div class="inv-site" style="margin-top:2px">${icon('clock')}<span>${esc(fmtDate(inv.createdAt))} 등록</span></div>
      </div>
      <div class="inv-amt">${won(inv.total)}<small>합계</small></div>
    </div>
    <div class="inv-meta">
      <div><span class="k">수취인</span> ${esc(inv.recipient?.name || '-')}${inv.recipient?.phone ? ` · ${esc(inv.recipient.phone)}` : ''}</div>
      <div><span class="k">기사</span> ${esc(driver)}</div>
    </div>
    <div class="inv-actions">
      ${actions}
    </div>
  </article>`;
}

function emptyState() {
  return `<div class="empty">
    <div class="ico">${icon('truck')}</div>
    <h3>아직 등록한 송장이 없습니다</h3>
    <p>사진을 찍고 품목·기사를 넣으면<br />도착지 사인 링크가 바로 만들어집니다.</p>
  </div>`;
}

function applyFilter(root) {
  const normSearch = (v) => String(v || '').toLowerCase().replace(/[\s-]/g, '');
  const q = normSearch(ui.q);
  let shown = 0;
  root.querySelectorAll('.inv').forEach((el) => {
    const okStatus = ui.filter === 'all' || el.dataset.status === ui.filter;
    const okQ = !q || normSearch(el.dataset.search || '').includes(q);
    const show = okStatus && okQ;
    el.style.display = show ? '' : 'none';
    if (show) shown += 1;
  });
  const list = root.querySelector('#invList');
  let none = list.querySelector('.no-result');
  if (shown === 0 && list.querySelector('.inv')) {
    if (!none) {
      none = document.createElement('div');
      none.className = 'empty no-result';
      none.innerHTML = `<div class="ico">${icon('search')}</div><h3>조건에 맞는 송장이 없습니다</h3><p>필터를 바꾸거나 검색어를 지워 보세요.</p>`;
      list.appendChild(none);
    }
    none.style.display = '';
  } else if (none) {
    none.style.display = 'none';
  }
}

/* ---------------- 송장 등록 ---------------- */
function itemRowTemplate(name = '', qty = '', price = '') {
  return `<div class="item-row">
    <input class="input" data-item="name" placeholder="품명 (예: 각재 30×30)" value="${esc(name)}" />
    <input class="input" data-item="qty" type="number" inputmode="numeric" min="0" placeholder="수량" value="${qty}" />
    <input class="input" data-item="unitPrice" type="number" inputmode="numeric" min="0" step="100" placeholder="단가" value="${price}" />
    <button class="del" type="button" data-del-item aria-label="품목 삭제">${icon('trash')}</button>
  </div>`;
}

export function openRegisterSheet(ctx, { siteId = '' } = {}) {
  const s = store.state;
  const siteOptions = s.sites.map((site) => `<option value="${site.id}" ${site.id === siteId ? 'selected' : ''}>${esc(site.name)}</option>`).join('');
  const driverOptions = s.drivers.map((d) => `<option value="${d.id}">${esc([d.name, d.vehicle].filter(Boolean).join(' · '))}</option>`).join('');
  const clientOptions = s.clients.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('');

  const body = document.createElement('div');
  body.innerHTML = `
    <form id="regForm" autocomplete="off" novalidate>
      <div class="form-section">
        <span class="label">송장 사진</span>
        <input type="file" id="cameraInput" class="sr-only" accept="image/*" capture="environment" />
        <input type="file" id="uploadInput" class="sr-only" accept="image/*" />
        <div id="photoArea"></div>
      </div>

      <div class="form-section">
        <span class="label">현장</span>
        <select class="select" id="siteSel">
          ${siteOptions}
          <option value="__none" ${!siteId && !s.sites.length ? 'selected' : ''}>현장 미지정</option>
          <option value="__new" ${!siteId && s.sites.length ? '' : ''}>＋ 새 현장 직접 입력</option>
        </select>
        <div id="newSiteFields" style="display:none;margin-top:8px" class="stack">
          <input class="input" id="newSiteName" placeholder="현장명 (예: 서울 강남 B동 신축현장)" />
          ${addressFieldHtml({ id: 'newSiteAddr', label: '현장 주소', value: '', hint: '' })}
        </div>
      </div>

      <div class="form-section">
        <span class="label">도착지(수취인)</span>
        <div class="field-grid">
          <select class="select span2" id="clientSel"><option value="">자주 쓰는 거래처 선택</option>${clientOptions}</select>
          <div class="field"><label for="recipientName">수취인 이름 <span class="muted">*</span></label><input class="input" id="recipientName" placeholder="예: 이소장" /></div>
          <div class="field"><label for="recipientPhone">연락처</label><input class="input" id="recipientPhone" type="tel" inputmode="tel" placeholder="010-0000-0000" /></div>
          <div class="field span2"><label for="recipientEmail">이메일 <span class="muted tiny">(사인 요청 메일 받는 곳)</span></label><input class="input" id="recipientEmail" type="email" inputmode="email" placeholder="manager@company.co.kr" /></div>
        </div>
      </div>

      <div class="form-section">
        <span class="label">운송기사</span>
        <div class="field-grid">
          <select class="select span2" id="driverSel"><option value="">자주 쓰는 기사 선택</option>${driverOptions}</select>
          <div class="field"><label for="driverName">기사 이름 <span class="muted">*</span></label><input class="input" id="driverName" placeholder="예: 김철수" /></div>
          <div class="field"><label for="driverPhone">기사 전화번호</label><input class="input" id="driverPhone" type="tel" inputmode="tel" placeholder="010-0000-0000" /></div>
          <div class="field span2"><label for="driverVehicle">차량번호</label><input class="input" id="driverVehicle" placeholder="예: 82가 1234" /></div>
        </div>
        <label class="checkline" style="margin-top:8px"><input type="checkbox" id="saveDriver" /> 이 기사를 자주 쓰는 기사로 저장</label>
      </div>

      <div class="form-section">
        <span class="label">품목</span>
        <div class="item-head"><span>품명</span><span>수량</span><span>단가</span><span></span></div>
        <div class="items" id="items">${itemRowTemplate()}</div>
        <button class="btn btn-sm" type="button" id="addItem" style="margin-top:8px">${icon('plus')}품목 추가</button>
        <div class="total-line"><span class="small muted">합계</span><strong id="totalText">0원</strong></div>
      </div>

      <div class="form-section">
        <span class="label">전달 메모</span>
        <textarea class="textarea" id="memo" rows="2" placeholder="예: 오전 중 하차 요청, 3층 반입"></textarea>
      </div>
    </form>`;

  const footer = document.createElement('div');
  footer.className = 'row';
  footer.style.width = '100%';
  footer.innerHTML = `<button class="btn btn-primary btn-lg btn-block" type="button" id="btnSaveInvoice">${icon('check')}등록하고 사인 링크 만들기</button>`;

  const sheet = openSheet({ title: '송장 등록', body, footer });
  wireAddressSearch(sheet.wrap);
  const q = (sel) => sheet.wrap.querySelector(sel);

  /* 사진 (카메라 촬영 + 앨범·파일 업로드 분리) */
  let photo = null;
  let ocrSeq = 0;
  const cameraInput = q('#cameraInput');
  const uploadInput = q('#uploadInput');
  const photoArea = q('#photoArea');

  /* 사용자가 직접 고친 칸은 AI 인식 결과로 덮어쓰지 않는다 */
  ['#recipientName', '#recipientPhone', '#recipientEmail', '#driverName', '#driverPhone', '#driverVehicle', '#newSiteName', '#newSiteAddr', '#memo'].forEach((sel) => {
    const el = q(sel);
    if (el) el.addEventListener('input', () => { el.dataset.touched = '1'; });
  });
  ['#siteSel', '#clientSel', '#driverSel'].forEach((sel) => {
    const el = q(sel);
    if (el) el.addEventListener('change', () => { el.dataset.touched = '1'; });
  });

  async function handlePhotoFile(file) {
    if (!file) return;
    const seq = ++ocrSeq;
    photo = null;
    photoArea.innerHTML = `<div class="photo-drop">${icon('refresh')}<span>사진을 압축하는 중…</span></div>`;
    try {
      const out = await compressImage(file);
      if (seq !== ocrSeq) return;
      photo = {
        dataUrl: out.dataUrl, width: out.width, height: out.height,
        bytes: out.bytes, originalBytes: out.originalBytes,
      };
      photoArea.innerHTML = `<div class="photo-preview photo-preview--upload" data-photo-zoom="송장 사진 크게 보기" role="button" tabindex="0" aria-label="송장 사진 크게 보기">
        <img src="${photo.dataUrl}" alt="송장 사진 미리보기" />
        <button class="x" type="button" id="photoRemove" aria-label="사진 삭제">${icon('x')}</button>
        <div class="meta"><span>${photo.width}×${photo.height}</span><span>원본 ${kb(photo.originalBytes)} → 압축 ${kb(photo.bytes)}</span></div>
      </div>
      <div class="ocr-actions"><button class="btn btn-primary" type="button" id="btnOcr">${icon('search')}AI 송장 자동 인식</button></div>
      <div id="ocrStatus" class="ocr-status" aria-live="polite"></div>`;
      photoArea.querySelector('#photoRemove').addEventListener('click', () => {
        ocrSeq += 1;
        photo = null;
        cameraInput.value = '';
        uploadInput.value = '';
        renderPhotoDrop();
      });
      photoArea.querySelector('#btnOcr').addEventListener('click', () => runOcr(photo));
      runOcr(photo);
    } catch (err) {
      toast(err.message, 'err');
      renderPhotoDrop();
    }
  }

  function renderPhotoDrop() {
    photoArea.innerHTML = `
      <div class="row" style="gap:8px">
        <button class="photo-drop grow" type="button" id="photoCamera" style="flex:1;min-height:92px">
          ${icon('camera')}
          <span><strong style="color:var(--ink-2)">카메라 촬영</strong></span>
        </button>
        <button class="photo-drop grow" type="button" id="photoUpload" style="flex:1;min-height:92px">
          ${icon('upload')}
          <span><strong style="color:var(--ink-2)">앨범·파일 업로드</strong></span>
        </button>
      </div>
      <div class="ocr-actions"><button class="btn btn-primary" type="button" disabled>${icon('search')}AI 송장 자동 인식</button></div>
      <div class="tiny muted" style="margin-top:6px">사진을 촬영하거나 올리면 AI가 품목·금액·수취인·기사를 읽어 빈 칸을 채웁니다. 인식이 안 되면 직접 입력해 주세요.</div>`;
    photoArea.querySelector('#photoCamera').addEventListener('click', () => cameraInput.click());
    photoArea.querySelector('#photoUpload').addEventListener('click', () => uploadInput.click());
  }

  cameraInput.addEventListener('change', () => handlePhotoFile(cameraInput.files && cameraInput.files[0]));
  uploadInput.addEventListener('change', () => handlePhotoFile(uploadInput.files && uploadInput.files[0]));
  renderPhotoDrop();

  /* 현장 */
  const siteSel = q('#siteSel');
  const newSiteFields = q('#newSiteFields');
  const toggleNewSite = () => { newSiteFields.style.display = siteSel.value === '__new' ? '' : 'none'; };
  siteSel.addEventListener('change', toggleNewSite);
  toggleNewSite();

  /* 거래처 → 수취인 자동 채움 */
  q('#clientSel').addEventListener('change', (e) => {
    const c = s.clients.find((x) => x.id === e.target.value);
    if (!c) return;
    const parts = String(c.name).split('·').map((p) => p.trim()).filter(Boolean);
    q('#recipientName').value = parts.length > 1 ? parts[parts.length - 1] : parts[0] || '';
    q('#recipientPhone').value = c.phone || '';
    q('#recipientEmail').value = c.email || '';
  });

  /* 기사 → 자동 채움 */
  q('#driverSel').addEventListener('change', (e) => {
    const d = s.drivers.find((x) => x.id === e.target.value);
    if (!d) return;
    q('#driverName').value = d.name || '';
    q('#driverPhone').value = d.phone || '';
    q('#driverVehicle').value = d.vehicle || '';
  });

  /* 품목 */
  const itemsBox = q('#items');
  const recalcTotal = () => {
    let total = 0;
    itemsBox.querySelectorAll('.item-row').forEach((row) => {
      const qty = Number(row.querySelector('[data-item="qty"]').value) || 0;
      const price = Number(row.querySelector('[data-item="unitPrice"]').value) || 0;
      total += qty * price;
    });
    q('#totalText').textContent = won(total);
    return total;
  };
  itemsBox.addEventListener('input', () => { itemsBox.dataset.touched = '1'; recalcTotal(); });
  q('#addItem').addEventListener('click', () => {
    itemsBox.dataset.touched = '1';
    itemsBox.insertAdjacentHTML('beforeend', itemRowTemplate());
    const rows = itemsBox.querySelectorAll('.item-row');
    rows[rows.length - 1].querySelector('[data-item="name"]').focus();
  });
  itemsBox.addEventListener('click', (e) => {
    const del = e.target.closest('[data-del-item]');
    if (!del) return;
    itemsBox.dataset.touched = '1';
    const rows = itemsBox.querySelectorAll('.item-row');
    if (rows.length === 1) {
      rows[0].querySelectorAll('input').forEach((i) => { i.value = ''; });
    } else {
      del.closest('.item-row').remove();
    }
    recalcTotal();
  });

  /* ---------- AI 자동 인식 (사진 → 빈 칸 자동 채움) ---------- */
  function applyOcrResult(r) {
    let filled = false;
    const all = store.state;
    const norm = (v) => String(v || '').replace(/\s+/g, '').toLowerCase();
    const setField = (sel, value) => {
      const el = q(sel);
      const v = String(value || '').trim();
      if (!el || !v || el.dataset.touched || el.value.trim()) return false;
      el.value = v;
      filled = true;
      return true;
    };

    /* 현장 — 기존 현장과 이름이 같으면 그 현장, 없으면 새 현장 직접 입력으로 */
    const siteName = String(r.siteName || '').trim();
    if (siteName && !siteSel.dataset.touched) {
      const match = all.sites.find((x) => norm(x.name) === norm(siteName));
      siteSel.value = match ? match.id : '__new';
      filled = true;
      toggleNewSite();
      if (siteSel.value === '__new') {
        setField('#newSiteName', siteName);
        if (r.siteAddress) setField('#newSiteAddr', r.siteAddress);
      }
    } else if (siteSel.value === '__new' && r.siteAddress) {
      setField('#newSiteAddr', r.siteAddress);
    }

    /* 수취인 */
    setField('#recipientName', r.recipientName);
    setField('#recipientPhone', r.recipientPhone);
    setField('#recipientEmail', r.recipientEmail);

    /* 운송기사 */
    setField('#driverName', r.driverName);
    setField('#driverPhone', r.driverPhone);
    setField('#driverVehicle', r.driverVehicle);

    /* 품목 — 사용자가 아직 손대지 않았고 비어 있을 때만 인식 결과로 행을 채운다 */
    const ocrItems = Array.isArray(r.items) ? r.items.filter((it) => it && String(it.name || '').trim()) : [];
    if (ocrItems.length && !itemsBox.dataset.touched) {
      const rows = Array.from(itemsBox.querySelectorAll('.item-row'));
      const hasUserInput = rows.some((row) => Array.from(row.querySelectorAll('input')).some((el) => el.value.trim()));
      if (!hasUserInput) {
        itemsBox.innerHTML = ocrItems.map((it) => itemRowTemplate(
          String(it.name || '').trim(),
          Number(it.qty) > 0 ? String(it.qty) : '',
          Number(it.price) > 0 ? String(Math.round(Number(it.price))) : '',
        )).join('');
        recalcTotal();
        filled = true;
      }
    }

    /* 전달 메모 */
    setField('#memo', r.memo);
    return filled;
  }

  async function runOcr(target) {
    const seq = ++ocrSeq;
    const btn = () => photoArea.querySelector('#btnOcr');
    const statusEl = () => photoArea.querySelector('#ocrStatus');
    const show = (cls, html) => {
      const el = statusEl();
      if (!el) return;
      el.className = `ocr-status ${cls}`;
      el.innerHTML = html;
    };
    const hasContent = (r) => !!(r && ((r.items && r.items.length) || r.recipientName || r.driverName || r.siteName));
    if (btn()) btn().disabled = true;
    show('is-busy', `${icon('refresh')}<span>AI가 송장 내용을 자동 인식하는 중…</span>`);
    try {
      const prep = await prepareOcrImage(target.dataUrl);
      let result = null;
      const adapter = store.adapter;
      if (adapter && typeof adapter.ocrInvoice === 'function') {
        try {
          result = await adapter.ocrInvoice(prep.dataUrl);
          if (seq !== ocrSeq || photo !== target) return;
          if (!hasContent(result) && prep.cropped) {
            result = await adapter.ocrInvoice(target.dataUrl);
            if (seq !== ocrSeq || photo !== target) return;
          }
        } catch (err) {
          result = null; // 서버 인식 실패 시 기기 내 무료 OCR로 이어간다
        }
      }
      if (!hasContent(result)) {
        show('is-busy', `${icon('refresh')}<span>기기 내 무료 OCR로 송장을 읽는 중… 처음에는 조금 걸릴 수 있습니다.</span>`);
        result = await recognizeInvoiceOnDevice(prep.dataUrl, (pct) => {
          if (seq === ocrSeq && photo === target) {
            show('is-busy', `${icon('refresh')}<span>기기 내 무료 OCR로 송장을 읽는 중… ${pct}%</span>`);
          }
        });
        if (seq !== ocrSeq || photo !== target) return;
      }
      const filled = applyOcrResult(result || {});
      if (filled) {
        const itemCount = Array.isArray(result.items) ? result.items.length : 0;
        show('is-done', `${icon('check')}<span>AI 자동 인식 완료 · 품목 ${itemCount}개와 수취인·기사 정보를 채웠습니다. 내용을 확인해 주세요.</span>`);
        toast('송장 내용을 자동으로 채웠습니다. 확인 후 등록을 눌러주세요.', 'ok');
      } else {
        show('is-err', `${icon('alert')}<span>사진에서 읽을 내용을 찾지 못했습니다. 내용을 직접 입력해 주세요.</span>`);
      }
    } catch (err) {
      if (seq !== ocrSeq || photo !== target) return;
      show('is-err', `${icon('alert')}<span>자동 인식에 실패했습니다. 내용을 직접 입력해 주세요.</span>`);
      toast('자동 인식에 실패했습니다. 직접 입력해 주세요.', 'err');
    } finally {
      if (seq === ocrSeq && photo === target && btn()) btn().disabled = false;
    }
  }

  /* 저장 */
  q('#btnSaveInvoice').addEventListener('click', async () => {
    const siteValue = siteSel.value;
    let finalSiteId = siteValue;
    let finalSiteName = '';
    let finalSiteAddress = '';
    if (siteValue === '__new') {
      const name = q('#newSiteName').value.trim();
      if (!name) { toast('새 현장명을 입력해 주세요.', 'err'); q('#newSiteName').focus(); return; }
      const site = addSite({ name, address: q('#newSiteAddr').value, memo: '' });
      finalSiteId = site.id;
      finalSiteName = site.name;
      finalSiteAddress = site.address;
    } else if (siteValue === '__none') {
      finalSiteId = '';
    } else {
      const site = s.sites.find((x) => x.id === siteValue);
      finalSiteName = site?.name || '';
      finalSiteAddress = site?.address || '';
    }

    const items = Array.from(itemsBox.querySelectorAll('.item-row')).map((row) => ({
      name: row.querySelector('[data-item="name"]').value.trim(),
      qty: Number(row.querySelector('[data-item="qty"]').value) || 0,
      unitPrice: Number(row.querySelector('[data-item="unitPrice"]').value) || 0,
    })).filter((it) => it.name && it.qty > 0);

    if (!items.length) { toast('품목을 1개 이상 입력해 주세요. (품명·수량)', 'err'); return; }
    const recipientName = q('#recipientName').value.trim();
    if (!recipientName) { toast('수취인 이름을 입력해 주세요.', 'err'); q('#recipientName').focus(); return; }
    const driverName = q('#driverName').value.trim();
    if (!driverName) { toast('운송기사 이름을 입력해 주세요.', 'err'); q('#driverName').focus(); return; }

    const driverPhone = q('#driverPhone').value.trim();
    const driverVehicle = q('#driverVehicle').value.trim();
    const recipientPhone = q('#recipientPhone').value.trim();
    const recipientEmail = q('#recipientEmail').value.trim();

    /* 새 수취인은 자주 쓰는 거래처에 자동 저장 */
    if (!s.clients.some((c) => {
      const short = String(c.name).split('·').pop().trim();
      return short === recipientName && ((c.phone || '') === recipientPhone || (c.email || '') === recipientEmail);
    })) {
      addClient({ name: recipientName, phone: recipientPhone, email: recipientEmail });
    }
    if (q('#saveDriver').checked) {
      const existing = s.drivers.find((d) => d.name === driverName && d.phone === driverPhone);
      if (existing) updateDriver(existing.id, { name: driverName, phone: driverPhone, vehicle: driverVehicle });
      else addDriver({ name: driverName, phone: driverPhone, vehicle: driverVehicle });
    }

    const inv = addInvoice({
      siteId: finalSiteId, siteName: finalSiteName, siteAddress: finalSiteAddress,
      senderCompany: s.company.name, senderManager: s.company.manager, senderPhone: s.company.phone,
      recipientName, recipientPhone, recipientEmail,
      driverName, driverPhone, driverVehicle,
      items, memo: q('#memo').value.trim(), photo,
    });

    closeSheet(true);
    toast(`${inv.no} 송장을 등록했습니다. 이메일로 사인 링크를 보내세요.`, 'ok');
    openSendSheet(inv);
  });
}

/* ---------------- 송장 상세 ---------------- */
export function openInvoiceDetail(ctx, id) {
  const inv = findInvoice(id);
  if (!inv) { toast('송장을 찾을 수 없습니다.', 'err'); return; }
  const url = signUrl(inv);
  const items = (inv.items || []).map((it) => `<tr>
      <td>${esc(it.name)}</td><td style="text-align:right">${num(it.qty)}</td>
      <td style="text-align:right">${num(it.unitPrice)}</td>
      <td style="text-align:right">${num(it.qty * it.unitPrice)}</td></tr>`).join('');

  const body = `
    <div class="stack">
      <div class="row">
        <div class="grow"><div style="font-weight:800;font-size:17px;letter-spacing:-.02em">${esc(inv.no)}</div>
        <div class="small muted">${esc(fmtDateTime(inv.createdAt))} 등록</div></div>
        ${statusBadge(inv.status)}
      </div>

      ${inv.photo?.dataUrl ? `<div class="photo-block photo-preview--zoom" data-photo-zoom="송장 사진 크게 보기" role="button" tabindex="0" aria-label="송장 사진 크게 보기">
        <div class="photo-block-head"><span>송장 사진</span><span class="photo-zoom-hint">${icon('search')}크게 보기</span></div>
        <div class="photo-preview">${photoImg(inv.photo.dataUrl, '송장 사진')}</div>
      </div>` : ''}

      <dl class="kv">
        <dt>현장</dt><dd>${esc(inv.siteName || '-')}${inv.siteAddress ? `<br /><span class="muted tiny">${esc(inv.siteAddress)}</span>` : ''}</dd>
        <dt>발송처</dt><dd>${esc(inv.sender?.company || '-')}${inv.sender?.manager ? ` · ${esc(inv.sender.manager)}` : ''}${inv.sender?.phone ? `<br /><span class="muted tiny">${esc(inv.sender.phone)}</span>` : ''}</dd>
        <dt>수취인</dt><dd>${esc(inv.recipient?.name || '-')}${inv.recipient?.phone ? ` · ${esc(inv.recipient.phone)}` : ''}${inv.recipient?.email ? `<br /><span class="muted tiny">${esc(inv.recipient.email)}</span>` : '<br /><span class="tiny" style="color:var(--red)">이메일 미등록</span>'}</dd>
        <dt>운송기사</dt><dd>${esc(inv.driver?.name || '-')}${inv.driver?.phone ? `<br /><span class="tiny">${esc(inv.driver.phone)}</span>` : ''}${inv.driver?.vehicle ? `<br /><span class="muted tiny">차량 ${esc(inv.driver.vehicle)}</span>` : ''}</dd>
        <dt>사인 코드</dt><dd><code>${esc(inv.signCode)}</code></dd>
        ${inv.signedAt ? `<dt>서명 일시</dt><dd>${esc(fmtDateTime(inv.signedAt))} · ${esc(inv.signerName || inv.recipient?.name || '')}</dd>` : ''}
        ${inv.memo ? `<dt>메모</dt><dd>${esc(inv.memo)}</dd>` : ''}
      </dl>

      <div>
        <div class="label" style="margin-bottom:6px">품목</div>
        <table class="sign-items">
          <thead><tr><th>품명</th><th style="text-align:right">수량</th><th style="text-align:right">단가</th><th style="text-align:right">금액</th></tr></thead>
          <tbody>${items || '<tr><td colspan="4" class="muted">품목 없음</td></tr>'}</tbody>
        </table>
        <div class="sign-total"><span>합계</span><span>${won(inv.total)}</span></div>
      </div>

      <div class="field">
        <label>사인 링크 (이메일 전달용)</label>
        <div class="linkbox">
          <input class="input" id="detailUrl" readonly value="${esc(url)}" />
          <button class="btn btn-sm" type="button" id="detailCopy">${icon('copy')}복사</button>
        </div>
        <div class="row wrap" style="margin-top:6px">
          <button class="btn btn-sm btn-primary" type="button" id="detailShare">${icon('share')}이메일로 보내기</button>
          <button class="btn btn-sm" type="button" id="detailSms">${icon('phone')}문자 보내기</button>
          <a class="btn btn-sm" href="${esc(url)}" target="_blank" rel="noopener">${icon('right')}사인 화면 열기</a>
        </div>
      </div>

      ${inv.signature ? `<div class="card card-pad" style="box-shadow:none">
        <div class="label" style="margin-bottom:6px">도착지 서명</div>
        <img src="${inv.signature}" alt="서명 이미지" style="max-width:200px;border:1px solid var(--line);border-radius:8px;background:#fff" />
        ${inv.signMemo ? `<div class="small" style="margin-top:8px">특이사항: ${esc(inv.signMemo)}</div>` : ''}
      </div>` : ''}

      <div>
        <div class="label" style="margin-bottom:6px">상태 변경</div>
        <div class="row wrap">
          ${['sent', 'moving', 'waiting'].map((k) => `<button class="btn btn-sm ${inv.status === k ? 'btn-dark' : ''}" type="button" data-status="${k}">${STATUS[k].label}</button>`).join('')}
        </div>
        <div class="tiny muted" style="margin-top:6px">인수완료는 도착지가 사인했을 때 자동으로 바뀝니다.</div>
      </div>
    </div>`;

  const footer = document.createElement('div');
  footer.className = 'row';
  footer.style.width = '100%';
  footer.innerHTML = `
    <button class="btn ${inv.status === 'done' ? 'btn-primary' : ''}" type="button" id="detailPrint" ${inv.status === 'done' ? '' : 'disabled'}>${icon('printer')}인수증 보기</button>
    <button class="btn btn-danger" type="button" id="detailDelete">${icon('trash')}삭제</button>`;

  const sheet = openSheet({ title: '송장 상세', body, footer });
  const $q = (sel) => sheet.wrap.querySelector(sel);

  $q('#detailCopy').addEventListener('click', async () => {
    const ok = await copySignLink(inv);
    if (ok) toast('사인 링크를 복사했습니다.', 'ok');
  });
  $q('#detailShare').addEventListener('click', () => { closeSheet(true); openSendSheet(findInvoice(inv.id) || inv); });
  $q('#detailSms').addEventListener('click', () => { sendSms(findInvoice(inv.id) || inv); });
  $q('#detailUrl').addEventListener('focus', (e) => e.target.select());
  sheet.wrap.querySelectorAll('[data-status]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setInvoiceStatus(inv.id, btn.dataset.status);
      closeSheet(true);
      toast(`상태를 "${STATUS[btn.dataset.status].label}"로 바꿨습니다.`, 'ok');
    });
  });
  $q('#detailPrint').addEventListener('click', () => { location.hash = `#/print/${inv.id}`; });
  $q('#detailDelete').addEventListener('click', async () => {
    const ok = await confirmDialog(`${inv.no} 송장을 삭제할까요?\n사진·서명 기록도 함께 지워집니다.`, { okText: '삭제' });
    if (!ok) return;
    deleteInvoice(inv.id);
    closeSheet(true);
    toast('송장을 삭제했습니다.');
  });
}
