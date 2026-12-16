/* 위치 — 기사 상차 출발 / 현장 도착 원터치 기록 (1회 조회, 백그라운드 추적 없음) */
import { store, addEvent, deleteEvent, findInvoice, EVENT_TYPE, STATUS } from '../store.js';
import { esc, icon, toast, confirmDialog, fmtDateTime, fmtTime, num } from '../utils.js';
import { API_MODE } from '../config.js';

const state = { invoiceId: '', busy: false };

export async function renderLocation(ctx) {
  const { root } = ctx;
  const s = store.state;
  const active = s.invoices.filter((inv) => inv.status !== 'done');
  if (!state.invoiceId || !findInvoice(state.invoiceId) || findInvoice(state.invoiceId).status === 'done') {
    state.invoiceId = active[0]?.id || '';
  }
  const sel = findInvoice(state.invoiceId);
  const todayKey = new Date().toDateString();
  const isToday = (ev) => new Date(ev.at).toDateString() === todayKey;
  const todayEvents = s.events.filter(isToday).slice(0, 24);
  const events = todayEvents.length ? todayEvents : [...s.events].slice(0, 8);
  const timelineTitle = todayEvents.length ? '오늘 기록' : '최근 기록';

  root.innerHTML = `
    <div class="page-head">
      <div class="grow"><h1>위치</h1><p>기사가 버튼을 누를 때 한 번만 위치를 기록합니다</p></div>
    </div>

    <div class="loc-hero">
      <h2>${icon('crosshair')}기사 위치 공유</h2>
      <p>상차 출발 · 현장 도착을 누르면 현재 위치를 1회 조회해 <strong>시·구·동</strong> 단위로 기록합니다.
      백그라운드 추적은 하지 않고, 좌표는 소수점 둘째 자리로 반올림해 저장합니다.</p>
      <div class="loc-actions">
        <button class="loc-btn start" type="button" data-act="start">${icon('route')}상차 출발</button>
        <button class="loc-btn arrive" type="button" data-act="arrive">${icon('pin')}현장 도착</button>
      </div>
    </div>

    <div class="card card-pad" style="margin-top:12px">
      <div class="field">
        <label for="locInvoice">진행 중 송장</label>
        <select class="select" id="locInvoice" ${active.length ? '' : 'disabled'}>
          ${active.length ? active.map((inv) => `<option value="${inv.id}" ${inv.id === state.invoiceId ? 'selected' : ''}>${esc(inv.no)} · ${esc(inv.siteName || '현장 미지정')} · ${esc(inv.driver?.name || '기사 미지정')}</option>`).join('') : '<option>진행 중인 송장이 없습니다</option>'}
        </select>
      </div>
      ${sel ? `
      <div class="driver-box">
        <div class="ava">${icon('truck')}</div>
        <div class="who">
          <strong>${esc(sel.driver?.name || '기사 미지정')} ${sel.driver?.vehicle ? `<span class="chip" style="padding:1px 7px;font-size:10.5px">${esc(sel.driver.vehicle)}</span>` : ''}</strong>
          <span>${esc(sel.driver?.phone || '전화번호 없음')}</span>
        </div>
        ${sel.status ? `<span class="badge ${STATUS[sel.status].cls}"><i class="dot"></i>${STATUS[sel.status].label}</span>` : ''}
      </div>
      <div class="small muted" style="margin-top:8px">도착지 · ${esc(sel.siteName || '-')} ${sel.siteAddress ? `(${esc(sel.siteAddress)})` : ''}</div>
      ` : `<div class="note-box" style="margin-top:10px">등록된 송장이 없습니다. <a href="#/invoices">송장을 먼저 등록</a>해 주세요.</div>`}
    </div>

    <div class="section-title">${timelineTitle} <span class="count">${events.length}건</span></div>
    <div id="locTimeline">
      ${events.length ? `<div class="timeline">${events.map(eventItem).join('')}</div>` : `<div class="empty" style="padding:26px 12px"><div class="ico">${icon('crosshair')}</div><h3>아직 위치 기록이 없습니다</h3><p>기사가 위 버튼을 누르면 시각과 대략 위치가 남습니다.</p></div>`}
    </div>

    <div class="note-box" style="margin-top:18px">
      <strong>권한 안내</strong>
      <ul>
        <li>위치 권한을 <em>차단</em>하면 기록이 되지 않습니다. 브라우저 주소창의 자물쇠 → 위치 → 허용으로 바꿔 주세요.</li>
        <li>실내·지하주차장에서는 오차가 커질 수 있어 정확도(±m)를 함께 남깁니다.</li>
        <li>${API_MODE === 'remote' ? '기록은 클라우드 서버에 저장되어 다른 기기에서도 보입니다.' : '기록은 이 브라우저에 저장되며, 설정에서 JSON으로 백업할 수 있습니다.'}</li>
      </ul>
    </div>
  `;

  root.querySelector('#locInvoice')?.addEventListener('change', (e) => {
    state.invoiceId = e.target.value;
    renderLocation(ctx);
  });

  root.querySelectorAll('[data-act]').forEach((btn) => {
    btn.disabled = !sel || state.busy;
    btn.addEventListener('click', () => recordLocation(ctx, btn.dataset.act, btn));
  });

  root.querySelector('#locTimeline')?.addEventListener('click', async (e) => {
    const del = e.target.closest('[data-del-event]');
    if (!del) return;
    const ok = await confirmDialog('이 위치 기록을 삭제할까요?', { okText: '삭제' });
    if (!ok) return;
    deleteEvent(del.dataset.delEvent);
    toast('기록을 삭제했습니다.');
  });
}

function eventItem(ev) {
  const meta = EVENT_TYPE[ev.type] || EVENT_TYPE.start;
  const mapUrl = ev.lat != null ? `https://map.naver.com/p/search/${encodeURIComponent(ev.label || `${ev.lat},${ev.lng}`)}` : '';
  return `<div class="tl-item ${meta.cls}">
    <div class="tl-dot">${icon(meta.cls === 'arrive' ? 'pin' : 'route')}</div>
    <div class="tl-body">
      <div class="row" style="gap:6px">
        <strong>${esc(ev.invoiceNo || '')} ${meta.label}</strong>
        <span class="tiny muted">${esc(fmtTime(ev.at))}</span>
        <button class="rm" type="button" data-del-event="${ev.id}" aria-label="기록 삭제" style="margin-left:auto;border:0;background:none;color:var(--muted)">${icon('x')}</button>
      </div>
      <div class="loc">${esc(ev.label || '위치 확인 안 됨')}${ev.accuracy != null ? ` <span class="tiny muted">±${Math.round(ev.accuracy)}m</span>` : ''}</div>
      <div class="time">${esc(fmtDateTime(ev.at))}${mapUrl ? ` · <a href="${mapUrl}" target="_blank" rel="noopener">지도에서 보기</a>` : ''}</div>
    </div>
  </div>`;
}

async function recordLocation(ctx, type, btn) {
  const inv = findInvoice(state.invoiceId);
  if (!inv) { toast('진행 중인 송장을 선택해 주세요.', 'err'); return; }
  state.busy = true;
  btn.classList.add('busy');
  const old = btn.innerHTML;
  btn.innerHTML = `${icon('refresh')}위치 확인 중…`;
  const res = await captureLocationEvent(inv, type);
  if (res.ok) toast(`${EVENT_TYPE[type].label} 기록 완료 · ${res.label}`, 'ok');
  else toast(res.message, 'err');
  state.busy = false;
  btn.classList.remove('busy');
  btn.innerHTML = old;
  await renderLocation(ctx);
}

const EVENT_TYPE_LOCAL = EVENT_TYPE;

/** 위치 1회 조회 → 시·구·동 라벨 → 기록. 어느 화면에서든 호출 가능. */
export async function captureLocationEvent(inv, type) {
  try {
    const pos = await getPosition();
    const { latitude, longitude, accuracy } = pos.coords;
    const label = await reverseGeocode(latitude, longitude);
    addEvent({
      invoiceId: inv.id,
      type,
      label,
      lat: round2(latitude),
      lng: round2(longitude),
      accuracy,
      at: new Date().toISOString(),
    });
    return { ok: true, label };
  } catch (err) {
    return { ok: false, message: locationError(err) };
  }
}

function locationError(err) {
  if (err && err.code === 1) return '위치 권한이 차단되어 있습니다. 주소창 자물쇠 → 위치 → 허용으로 바꿔 주세요.';
  if (err && err.code === 3) return '위치 확인 시간이 초과됐습니다. 잠시 후 다시 눌러 주세요.';
  if (err && err.code === 2) return '위치를 사용할 수 없습니다. 실외에서 다시 시도해 주세요.';
  return (err && err.message) || '위치를 확인하지 못했습니다.';
}

function round2(v) { return Math.round(v * 100) / 100; }

function getPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('이 브라우저는 위치 기능을 지원하지 않습니다.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true, timeout: 15000, maximumAge: 60000,
    });
  });
}

async function fetchJson(url, ms = 6000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function reverseGeocode(lat, lng) {
  /* 1순위: BigDataCloud (키 불필요, CORS 허용) */
  try {
    const d = await fetchJson(`https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lng}&localityLanguage=ko`);
    const names = (d.localityInfo?.administrative || [])
      .slice()
      .sort((a, b) => (a.order || 0) - (b.order || 0))
      .map((a) => a.name)
      .filter((n) => n && n !== d.countryName);
    const parts = [...new Set(names)].slice(-3);
    if (parts.length) return parts.join(' ');
    if (d.city || d.locality) return [d.city, d.locality].filter(Boolean).filter((v, i, arr) => arr.indexOf(v) === i).join(' ');
  } catch (err) { /* 다음 후보 */ }

  /* 2순위: OpenStreetMap Nominatim */
  try {
    const d = await fetchJson(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=16&accept-language=ko&lat=${lat}&lon=${lng}`);
    const a = d.address || {};
    const parts = [a.state, a.city || a.county || a.municipality, a.borough || a.suburb || a.quarter || a.neighbourhood || a.town || a.village]
      .filter(Boolean);
    const uniq = [...new Set(parts)];
    if (uniq.length) return uniq.slice(-3).join(' ');
  } catch (err) { /* 좌표 표기로 대체 */ }

  return `위도 ${round2(lat)} · 경도 ${round2(lng)} 부근`;
}
