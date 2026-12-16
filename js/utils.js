/* 공통 유틸: DOM·포맷·아이콘·토스트·시트·이미지 압축·내려받기 */

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

export const SAMPLE_PHOTO_URL = 'assets/sample-invoice.svg';
/** 송장 사진 — 원본 주소가 깨져도(만료·AccessDenied 등) 저장소 내 샘플 이미지로 대체한다 */
export function photoImg(src, alt, attrs = '') {
  const url = src || SAMPLE_PHOTO_URL;
  return `<img src="${esc(url)}" alt="${esc(alt)}" ${attrs} onerror="this.onerror=null;this.src='${SAMPLE_PHOTO_URL}'" />`;
}

export function uid(prefix = 'id') {
  const rnd = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}${rnd}`;
}

/* ---------- 숫자·날짜 ---------- */
export function won(n) {
  const num = Number(n || 0);
  return num.toLocaleString('ko-KR') + '원';
}
export function num(n) {
  return Number(n || 0).toLocaleString('ko-KR');
}
const pad = (n) => String(n).padStart(2, '0');

export function fmtDate(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function fmtDateTime(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return `${fmtDate(iso)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function fmtTime(iso) {
  if (!iso) return '-';
  const d = new Date(iso);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function todayInput(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function monthRange() {
  const now = new Date();
  const first = new Date(now.getFullYear(), now.getMonth(), 1);
  const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  return [toDay(first), toDay(last)];
}
function toDay(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function relTime(iso) {
  if (!iso) return '';
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return '방금 전';
  if (diff < 3600) return `${Math.floor(diff / 60)}분 전`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}시간 전`;
  if (diff < 86400 * 7) return `${Math.floor(diff / 86400)}일 전`;
  return fmtDate(iso);
}

/* ---------- 아이콘 ---------- */
const ICONS = {
  truck: '<path d="M10 17h4V5H2v12h3"/><path d="M20 17h2v-3.34a4 4 0 0 0-1.17-2.83L19 9h-5v8h1"/><circle cx="7.5" cy="17.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3Z"/><circle cx="12" cy="13" r="3"/>',
  pin: '<path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
  pen: '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  share: '<path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="m16 6-4-4-4 4"/><path d="M12 2v13"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
  printer: '<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect width="12" height="8" x="6" y="14"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M10 11v6"/><path d="M14 11v6"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>',
  left: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  file: '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M16 13H8"/><path d="M16 17H8"/><path d="M10 9H8"/>',
  image: '<rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  crosshair: '<circle cx="12" cy="12" r="10"/><path d="M22 12h-4"/><path d="M6 12H2"/><path d="M12 6V2"/><path d="M12 22v-4"/>',
  route: '<circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/>',
  clipboard: '<rect width="8" height="4" x="8" y="2" rx="1" ry="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>',
  building: '<rect width="16" height="20" x="4" y="2" rx="2" ry="2"/><path d="M9 22v-4h6v4"/><path d="M8 6h.01"/><path d="M16 6h.01"/><path d="M12 6h.01"/><path d="M12 10h.01"/><path d="M12 14h.01"/><path d="M16 10h.01"/><path d="M16 14h.01"/><path d="M8 10h.01"/><path d="M8 14h.01"/>',
  cloud: '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>',
  alert: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4"/><path d="M12 16h.01"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
  user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  flask: '<path d="M10 2v7.31"/><path d="M14 9.3V1.99"/><path d="M8.5 2h7"/><path d="M14 9.3a6.5 6.5 0 1 1-4 0"/><path d="M5.52 16h12.96"/>',
};

export function icon(name, cls = '') {
  const body = ICONS[name] || ICONS.circle || '';
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" class="${cls}" aria-hidden="true">${body}</svg>`;
}

/* ---------- 토스트 ---------- */
let toastTimer = null;
export function toast(message, kind = '') {
  const root = $('#toast-root');
  if (!root) return;
  const node = document.createElement('div');
  node.className = `toast ${kind}`;
  node.textContent = message;
  root.innerHTML = '';
  root.appendChild(node);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { node.remove(); }, 2600);
}

/* ---------- 바텀시트 ---------- */
let activeSheet = null;
export function openSheet({ title, body, footer, onClose, wide = false, headExtra = '' }) {
  closeSheet(true);
  const wrap = document.createElement('div');
  wrap.className = 'sheet-backdrop';
  wrap.innerHTML = `
    <div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}" ${wide ? 'style="max-width:760px"' : ''}>
      <div class="sheet-head">
        <h2 class="grow">${esc(title)}</h2>
        ${headExtra}
        <button class="sheet-close" type="button" aria-label="닫기">${icon('x')}</button>
      </div>
      <div class="sheet-body"></div>
      ${footer ? '<div class="sheet-foot"></div>' : ''}
    </div>`;
  const bodyEl = wrap.querySelector('.sheet-body');
  if (typeof body === 'string') bodyEl.innerHTML = body; else if (body) bodyEl.appendChild(body);
  if (footer) {
    const foot = wrap.querySelector('.sheet-foot');
    if (typeof footer === 'string') foot.innerHTML = footer; else if (footer) foot.appendChild(footer);
  }
  const close = () => closeSheet();
  wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
  wrap.querySelector('.sheet-close').addEventListener('click', close);
  document.addEventListener('keydown', escClose);
  $('#sheet-root').appendChild(wrap);
  activeSheet = { wrap, onClose };
  document.body.style.overflow = 'hidden';
  return { wrap, body: bodyEl, close };
}
function escClose(e) { if (e.key === 'Escape') closeSheet(); }
export function closeSheet(silent = false) {
  document.removeEventListener('keydown', escClose);
  document.body.style.overflow = '';
  if (!activeSheet) return;
  const { wrap, onClose } = activeSheet;
  wrap.remove();
  activeSheet = null;
  if (!silent && typeof onClose === 'function') onClose();
}
export function isSheetOpen() { return !!activeSheet; }

/* ---------- 사진 크게 보기(라이트박스) ---------- */
let photoZoomReady = false;
let activePhotoViewer = null;

/** [data-photo-zoom] 요소(송장 사진 미리보기)를 누르면 전체 화면 확대 보기를 연다. */
export function setupPhotoZoom() {
  if (photoZoomReady || typeof document === 'undefined') return;
  photoZoomReady = true;

  const openFrom = (el) => {
    const img = el && el.querySelector('img');
    if (!img) return;
    openPhotoViewer(img.currentSrc || img.src, img.alt || '송장 사진', el.dataset.photoZoom || '송장 사진 크게 보기');
  };

  document.addEventListener('click', (e) => {
    const el = e.target.closest && e.target.closest('[data-photo-zoom]');
    if (!el || e.target.closest('button, a, input, label')) return;
    openFrom(el);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const el = e.target.closest && e.target.closest('[data-photo-zoom]');
    if (!el || e.target.closest('button, a, input, label')) return;
    e.preventDefault();
    openFrom(el);
  });
}

/** 전체 화면 사진 확대 보기 — 핀치·휠·버튼 확대, 끌어서 이동, 두 번 탭 원복 */
export function openPhotoViewer(src, alt = '송장 사진', title = '송장 사진 크게 보기') {
  if (!src) return null;
  if (activePhotoViewer) activePhotoViewer.close(true);

  const MAX_SCALE = 6;
  const prevOverflow = document.body.style.overflow;
  const prevFocus = document.activeElement;
  document.body.style.overflow = 'hidden';

  const wrap = document.createElement('div');
  wrap.className = 'photo-lightbox';
  wrap.innerHTML = `
    <div class="pl-top">
      <div class="pl-title">${esc(title)}</div>
      <button class="pl-close" type="button" aria-label="닫기">${icon('x')}</button>
    </div>
    <div class="pl-stage">
      <img class="pl-img" src="${esc(src)}" alt="${esc(alt)}" draggable="false" />
    </div>
    <div class="pl-bar" role="group" aria-label="사진 확대 도구">
      <button class="pl-tool" type="button" data-zoom-out aria-label="축소" disabled>−</button>
      <button class="pl-pct" type="button" data-zoom-reset aria-label="원래 크기로 보기">100%</button>
      <button class="pl-tool" type="button" data-zoom-in aria-label="확대">+</button>
    </div>
    <div class="pl-hint">핀치·휠·버튼으로 확대 · 두 번 탭하면 크기 전환</div>`;
  document.body.appendChild(wrap);

  const stage = wrap.querySelector('.pl-stage');
  const img = wrap.querySelector('.pl-img');
  const pct = wrap.querySelector('.pl-pct');
  const zoomOutBtn = wrap.querySelector('[data-zoom-out]');
  const zoomInBtn = wrap.querySelector('[data-zoom-in]');
  const closeBtn = wrap.querySelector('.pl-close');

  let scale = 1;
  let tx = 0;
  let ty = 0;
  let drag = null;
  let pinch = null;
  let downAt = 0;
  let downPt = null;
  let moved = false;
  let lastTap = null;
  let lastTapAt = 0;
  let closed = false;
  const pointers = new Map();

  const clamp = (min, max, v) => Math.min(max, Math.max(min, v));

  function clampPan() {
    if (scale <= 1.001) { tx = 0; ty = 0; return; }
    const sw = stage.clientWidth;
    const sh = stage.clientHeight;
    const iw = img.clientWidth * scale;
    const ih = img.clientHeight * scale;
    const maxX = Math.max(0, (iw - sw) / 2);
    const maxY = Math.max(0, (ih - sh) / 2);
    tx = clamp(-maxX, maxX, tx);
    ty = clamp(-maxY, maxY, ty);
  }

  function apply(animated = false) {
    img.style.transition = animated ? 'transform .16s cubic-bezier(.2,.8,.2,1)' : 'none';
    img.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${scale})`;
    pct.textContent = `${Math.round(scale * 100)}%`;
    wrap.classList.toggle('is-zoomed', scale > 1.01);
    zoomOutBtn.disabled = scale <= 1.001;
    zoomInBtn.disabled = scale >= MAX_SCALE - 0.001;
  }

  function zoomTo(nextScale, clientX = null, clientY = null, animated = true) {
    const next = clamp(1, MAX_SCALE, nextScale);
    if (Math.abs(next - scale) < 0.001) return;
    if (clientX != null && clientY != null) {
      const rect = stage.getBoundingClientRect();
      const px = clientX - (rect.left + rect.width / 2);
      const py = clientY - (rect.top + rect.height / 2);
      const ratio = next / scale;
      tx = px - (px - tx) * ratio;
      ty = py - (py - ty) * ratio;
    } else {
      const ratio = next / scale;
      tx *= ratio;
      ty *= ratio;
    }
    scale = next;
    clampPan();
    apply(animated);
  }

  function toggleZoom(clientX, clientY) {
    if (scale > 1.01) {
      scale = 1; tx = 0; ty = 0; apply(true);
    } else {
      zoomTo(2.5, clientX, clientY, true);
    }
  }

  function pointerPair() {
    const [a, b] = [...pointers.values()];
    return {
      dist: Math.hypot(a.x - b.x, a.y - b.y),
      mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    };
  }

  stage.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    img.style.transition = 'none';
    if (pointers.size === 1) {
      downAt = performance.now();
      downPt = { x: e.clientX, y: e.clientY };
      moved = false;
      pinch = null;
      drag = { x: e.clientX, y: e.clientY, tx, ty };
    } else if (pointers.size === 2) {
      const pair = pointerPair();
      pinch = { dist: pair.dist, scale, tx, ty, mid: pair.mid };
      drag = null;
      moved = true;
    }
  });

  stage.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size >= 2 && pinch) {
      const pair = pointerPair();
      if (pinch.dist > 0) {
        scale = clamp(1, MAX_SCALE, pinch.scale * (pair.dist / pinch.dist));
        tx = pinch.tx + (pair.mid.x - pinch.mid.x);
        ty = pinch.ty + (pair.mid.y - pinch.mid.y);
        clampPan();
        apply(false);
      }
      moved = true;
      return;
    }
    if (pointers.size === 1 && drag) {
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (Math.hypot(dx, dy) > 6) moved = true;
      if (scale > 1.01) {
        tx = drag.tx + dx;
        ty = drag.ty + dy;
        clampPan();
        apply(false);
      }
    }
  });

  function endPointer(e, cancelled = false) {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    try { stage.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    if (pointers.size === 1) {
      const only = [...pointers.values()][0];
      drag = { x: only.x, y: only.y, tx, ty };
      pinch = null;
      moved = true;
      return;
    }
    if (pointers.size > 0) return;

    const wasTap = !cancelled && !pinch && !moved && downPt
      && Math.hypot(e.clientX - downPt.x, e.clientY - downPt.y) < 10
      && performance.now() - downAt < 500;
    drag = null;
    pinch = null;
    if (!wasTap) return;
    const now = performance.now();
    if (lastTap && now - lastTapAt < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 28) {
      lastTap = null;
      lastTapAt = 0;
      toggleZoom(e.clientX, e.clientY);
    } else {
      lastTap = { x: e.clientX, y: e.clientY };
      lastTapAt = now;
    }
  }
  stage.addEventListener('pointerup', (e) => endPointer(e, false));
  stage.addEventListener('pointercancel', (e) => endPointer(e, true));
  stage.addEventListener('dragstart', (e) => e.preventDefault());

  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.22 : 1 / 1.22;
    zoomTo(scale * factor, e.clientX, e.clientY, false);
  }, { passive: false });

  zoomInBtn.addEventListener('click', () => zoomTo(scale * 1.5, null, null, true));
  zoomOutBtn.addEventListener('click', () => zoomTo(scale / 1.5, null, null, true));
  pct.addEventListener('click', () => { scale = 1; tx = 0; ty = 0; apply(true); });
  img.addEventListener('load', () => { clampPan(); apply(false); });

  const onResize = () => { clampPan(); apply(false); };
  window.addEventListener('resize', onResize);

  function close(silent = false) {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', onResize);
    wrap.remove();
    document.body.style.overflow = prevOverflow;
    if (activePhotoViewer && activePhotoViewer.wrap === wrap) activePhotoViewer = null;
    if (!silent && prevFocus && typeof prevFocus.focus === 'function') {
      try { prevFocus.focus({ preventScroll: true }); } catch (err) { prevFocus.focus(); }
    }
  }

  function onKey(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      close();
      return;
    }
    if (e.key === '+' || e.key === '=') {
      e.preventDefault(); e.stopPropagation(); zoomTo(scale * 1.3, null, null, true); return;
    }
    if (e.key === '-' || e.key === '_') {
      e.preventDefault(); e.stopPropagation(); zoomTo(scale / 1.3, null, null, true); return;
    }
    if (e.key === '0') {
      e.preventDefault(); e.stopPropagation(); scale = 1; tx = 0; ty = 0; apply(true); return;
    }
    if (e.key === 'Tab') {
      const focusables = [...wrap.querySelectorAll('button:not([disabled])')];
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && (document.activeElement === first || !wrap.contains(document.activeElement))) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !wrap.contains(document.activeElement))) {
        e.preventDefault(); first.focus();
      }
    }
  }
  document.addEventListener('keydown', onKey, true);
  closeBtn.addEventListener('click', () => close());
  closeBtn.focus({ preventScroll: true });

  activePhotoViewer = { wrap, close };
  return activePhotoViewer;
}

export function confirmDialog(message, { okText = '확인', danger = true } = {}) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div');
    wrap.className = 'sheet-backdrop';
    wrap.innerHTML = `
      <div class="sheet" style="max-width:380px" role="alertdialog" aria-modal="true">
        <div class="sheet-body" style="padding:22px 20px 12px">
          <h2 style="font-size:16px;font-weight:800;letter-spacing:-.02em">확인해 주세요</h2>
          <p style="font-size:13.5px;color:var(--ink-2);margin-top:10px;line-height:1.6;white-space:pre-line">${esc(message)}</p>
        </div>
        <div class="sheet-foot">
          <button class="btn" type="button" data-no>취소</button>
          <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" type="button" data-yes>${esc(okText)}</button>
        </div>
      </div>`;
    document.body.style.overflow = 'hidden';
    const done = (v) => { wrap.remove(); document.body.style.overflow = ''; resolve(v); };
    wrap.querySelector('[data-no]').addEventListener('click', () => done(false));
    wrap.querySelector('[data-yes]').addEventListener('click', () => done(true));
    wrap.addEventListener('click', (e) => { if (e.target === wrap) done(false); });
    $('#sheet-root').appendChild(wrap);
  });
}

/* ---------- 주소 검색 (다음 우편번호 API) ---------- */
/** 주소 입력칸 + [주소 검색] 버튼 한 벌 */
export function addressFieldHtml({ id, label = '주소', value = '', placeholder = '예: 서울특별시 강남구 테헤란로 152', hint = '' }) {
  return `<div class="field">
    <label for="${esc(id)}">${esc(label)}</label>
    <div class="addr-row">
      <input class="input" id="${esc(id)}" value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off" />
      <button class="btn btn-sm" type="button" data-addr-search="${esc(id)}">${icon('search')}주소 검색</button>
    </div>
    ${hint ? `<span class="hint">${esc(hint)}</span>` : ''}
  </div>`;
}

/** root 안의 [주소 검색] 버튼을 연결한다 (시트를 열 때마다 한 번 호출) */
export function wireAddressSearch(root) {
  root.querySelectorAll('[data-addr-search]').forEach((btn) => {
    if (btn.dataset.addrWired) return;
    btn.dataset.addrWired = '1';
    btn.addEventListener('click', () => {
      const input = root.querySelector(`#${btn.dataset.addrSearch}`);
      openAddressSearch({
        onSelect: (address) => {
          if (!input) return;
          input.value = address;
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
        },
      });
    });
  });
}

/** 다음 우편번호 검색창을 별도 레이어로 띄운다(열려 있던 입력 시트를 닫지 않음). 스크립트가 없으면 직접 입력을 안내. */
export function openAddressSearch({ onSelect } = {}) {
  const wrap = document.createElement('div');
  wrap.className = 'sheet-backdrop addr-backdrop';
  wrap.innerHTML = `
    <div class="sheet" role="dialog" aria-modal="true" aria-label="주소 검색" style="max-width:760px">
      <div class="sheet-head">
        <h2 class="grow">주소 검색</h2>
        <button class="sheet-close" type="button" aria-label="닫기">${icon('x')}</button>
      </div>
      <div class="sheet-body">
        <div class="stack">
          <div class="note-box tiny">도로명·지번·건물명으로 검색해 주소를 고르면 입력칸에 그대로 들어갑니다.</div>
          <div class="postcode-layer"></div>
          <div class="postcode-fallback note-box" style="display:none">
            주소 검색 서비스(다음 우편번호)를 불러오지 못했습니다.<br />
            인터넷 연결을 확인해 다시 시도하거나, 이 창을 닫고 <strong>주소를 직접 입력</strong>해 주세요.
          </div>
        </div>
      </div>
    </div>`;
  const layer = wrap.querySelector('.postcode-layer');
  const fallback = wrap.querySelector('.postcode-fallback');
  const prevOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
  $('#sheet-root').appendChild(wrap);

  let timer = null;
  let tries = 0;
  const close = () => {
    if (timer) clearInterval(timer);
    wrap.remove();
    document.body.style.overflow = isSheetOpen() ? 'hidden' : (prevOverflow || '');
  };
  wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
  wrap.querySelector('.sheet-close').addEventListener('click', close);
  const onKey = (e) => { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', onKey); } };
  document.addEventListener('keydown', onKey);

  const mount = () => {
    const daum = window.daum;
    if (!daum || !daum.Postcode) return false;
    try {
      new daum.Postcode({
        width: '100%',
        height: '100%',
        oncomplete: (data) => {
          const base = data.roadAddress || data.jibunAddress || data.address || '';
          const extra = data.buildingName ? ` (${data.buildingName})` : '';
          close();
          document.removeEventListener('keydown', onKey);
          onSelect?.(`${base}${extra}`.trim(), data);
        },
      }).embed(layer);
      return true;
    } catch (err) {
      console.warn('[address] 주소 검색 초기화 실패', err);
      return false;
    }
  };

  if (!mount()) {
    // 스크립트가 늦게 도착할 수 있어 잠시 기다린다 (오프라인이면 직접 입력 안내)
    timer = setInterval(() => {
      if (!document.body.contains(layer)) { clearInterval(timer); return; }
      tries += 1;
      if (mount()) { clearInterval(timer); return; }
      if (tries >= 12) {
        clearInterval(timer);
        layer.style.display = 'none';
        fallback.style.display = '';
      }
    }, 300);
  }
  return { close };
}

/* ---------- 클립보드 ---------- */
export async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch (err) { /* fallthrough */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch (err) {
    return false;
  }
}

/* ---------- 이미지 압축 ---------- */
export async function compressImage(file, { maxDim = 1440, quality = 0.75, targetBytes = 240 * 1024 } = {}) {
  const originalBytes = file.size;
  const dataUrl = await readAsDataURL(file);
  const img = await loadImage(dataUrl);
  let { width, height } = img;
  const scale = Math.min(1, maxDim / Math.max(width, height));
  width = Math.round(width * scale);
  height = Math.round(height * scale);

  let q = quality;
  let out = draw(img, width, height, q);
  let guard = 0;
  while (bytesOf(out) > targetBytes && guard < 6) {
    q = Math.max(0.4, q - 0.1);
    out = draw(img, width, height, q);
    guard += 1;
    if (guard === 3 && Math.max(width, height) > 960) {
      width = Math.round(width * 0.8);
      height = Math.round(height * 0.8);
    }
  }
  return { dataUrl: out, width, height, originalBytes, bytes: bytesOf(out), quality: q };
}
function readAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result));
    fr.onerror = () => reject(new Error('사진을 읽지 못했습니다.'));
    fr.readAsDataURL(file);
  });
}
function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('사진 형식을 확인해 주세요.'));
    img.src = src;
  });
}
function draw(img, width, height, quality) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', quality);
}
export function bytesOf(dataUrl) {
  if (!dataUrl) return 0;
  const base64 = dataUrl.split(',')[1] || '';
  return Math.round(base64.length * 0.75);
}

/* ---------- AI 자동 인식용 이미지 준비 ---------- */
/**
 * 사진 안에서 흰 종이(송장 문서) 영역을 찾아 잘라내고 키운다.
 * 스크린샷처럼 문서가 작게 들어 있거나 여백이 넓은 사진일수록 글자가 커져 인식률이 올라간다.
 * 종이 영역을 찾지 못하거나 이미 문서가 화면을 가득 채우면 원본 압축 사진을 그대로 돌립니다.
 */
export async function prepareOcrImage(dataUrl) {
  try {
    const img = await loadImage(dataUrl);
    const nw = img.naturalWidth || img.width;
    const nh = img.naturalHeight || img.height;
    if (!nw || !nh) return { dataUrl, cropped: false };

    /* 1) 작은 해상도로 줄여 '밝은 종이' 영역을 찾는다 */
    const WORK = 320;
    const scale = Math.min(1, WORK / Math.max(nw, nh));
    if (scale >= 1) return { dataUrl, cropped: false };
    const w = Math.round(nw * scale);
    const h = Math.round(nh * scale);
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const px = ctx.getImageData(0, 0, w, h).data;

    const mask = new Uint8Array(w * h);
    for (let i = 0, p = 0; i < w * h; i += 1, p += 4) {
      const r = px[p], g = px[p + 1], b = px[p + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum >= 175 && Math.max(r, g, b) - Math.min(r, g, b) <= 45) mask[i] = 1;
    }

    /* 2) 연결 요소(덩이) 중 사진 가장자리에 닿지 않은 '종이처럼 꽉 찬 흰 영역' 중 가장 큰 것 */
    const labels = new Int32Array(w * h);
    const stack = new Int32Array(w * h);
    let best = null;
    let cur = 0;
    for (let start = 0; start < w * h; start += 1) {
      if (!mask[start] || labels[start]) continue;
      cur += 1;
      let top = 0;
      stack[top++] = start;
      labels[start] = cur;
      let area = 0, x0 = w, y0 = h, x1 = 0, y1 = 0;
      while (top > 0) {
        const idx = stack[--top];
        const x = idx % w;
        const y = (idx - x) / w;
        area += 1;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
        if (x > 0 && mask[idx - 1] && !labels[idx - 1]) { labels[idx - 1] = cur; stack[top++] = idx - 1; }
        if (x < w - 1 && mask[idx + 1] && !labels[idx + 1]) { labels[idx + 1] = cur; stack[top++] = idx + 1; }
        if (y > 0 && mask[idx - w] && !labels[idx - w]) { labels[idx - w] = cur; stack[top++] = idx - w; }
        if (y < h - 1 && mask[idx + w] && !labels[idx + w]) { labels[idx + w] = cur; stack[top++] = idx + w; }
      }
      const touchesEdge = x0 <= 0 || y0 <= 0 || x1 >= w - 1 || y1 >= h - 1;
      if (touchesEdge) continue;
      const bw = x1 - x0 + 1;
      const bh = y1 - y0 + 1;
      const bboxArea = bw * bh;
      const fill = area / bboxArea;
      const ratio = bw / bh;
      const share = bboxArea / (w * h);
      if (fill < 0.45 || share < 0.01 || share > 0.8 || ratio < 0.25 || ratio > 4) continue;
      if (!best || area > best.area) best = { area, x0, y0, x1, y1 };
    }
    if (!best) return { dataUrl, cropped: false };

    /* 3) 잘라내고, 글자가 작으면 긴 변이 640px 정도 되게 키워 JPEG 로 다시 만든다
       (너무 크게 키우면 모델이 다시 줄여 글자가 뭉개져서 640px 안팎이 가장 잘 읽혔다) */
    const pad = Math.max(2, Math.round(Math.max(best.x1 - best.x0, best.y1 - best.y0) * 0.04));
    const sx = Math.max(0, (best.x0 - pad) / scale);
    const sy = Math.max(0, (best.y0 - pad) / scale);
    const sw = Math.min(nw - sx, (best.x1 - best.x0 + 1 + pad * 2) / scale);
    const sh = Math.min(nh - sy, (best.y1 - best.y0 + 1 + pad * 2) / scale);
    if (sw >= nw * 0.95 && sh >= nh * 0.95) return { dataUrl, cropped: false };
    const up = Math.min(4, Math.max(1, 640 / Math.max(sw, sh)));
    const outW = Math.round(sw * up);
    const outH = Math.round(sh * up);
    const out = document.createElement('canvas');
    out.width = outW;
    out.height = outH;
    const octx = out.getContext('2d');
    octx.imageSmoothingQuality = 'high';
    octx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
    const croppedUrl = out.toDataURL('image/jpeg', 0.9);
    if (!croppedUrl || croppedUrl.length > dataUrl.length * 5) return { dataUrl, cropped: false };
    return { dataUrl: croppedUrl, cropped: true, width: outW, height: outH };
  } catch (err) {
    return { dataUrl, cropped: false };
  }
}
export function kb(bytes) {
  if (!bytes) return '0KB';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)}KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
}

/* ---------- 파일 내려받기 ---------- */
export function downloadBlob(filename, blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
export function downloadText(filename, text, mime = 'text/plain;charset=utf-8') {
  const BOM = mime.includes('csv') ? '\uFEFF' : '';
  downloadBlob(filename, new Blob([BOM, text], { type: mime }));
}

/* ---------- 기타 ---------- */
export function debounce(fn, ms = 250) {
  let t = null;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}
export function telHref(phone) {
  const digits = String(phone || '').replace(/[^0-9+]/g, '');
  return digits ? `tel:${digits}` : '';
}
export function digits(phone) { return String(phone || '').replace(/[^0-9]/g, ''); }
export function isMobileShareSupported() {
  return typeof navigator !== 'undefined' && !!navigator.share;
}
