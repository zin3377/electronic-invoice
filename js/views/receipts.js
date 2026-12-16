/* 인수증 보관 — 서명 완료 건 검색·출력·정산 내보내기 */
import { store } from '../store.js';
import {
  esc, icon, toast, openSheet, closeSheet, won, num, fmtDate, fmtDateTime, downloadText, todayInput, photoImg,
} from '../utils.js';
import { statusBadge, driverText } from '../ui.js';

const ui = { period: 'month', from: '', to: '', siteId: '', q: '' };

function presetRange(period) {
  const now = new Date();
  const to = (d) => day(d);
  if (period === 'today') return [to(now), to(now)];
  if (period === '7d') { const f = new Date(now); f.setDate(f.getDate() - 6); return [to(f), to(now)]; }
  if (period === '30d') { const f = new Date(now); f.setDate(f.getDate() - 29); return [to(f), to(now)]; }
  if (period === 'month') {
    return [to(new Date(now.getFullYear(), now.getMonth(), 1)), to(new Date(now.getFullYear(), now.getMonth() + 1, 0))];
  }
  if (period === 'last') {
    return [to(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to(new Date(now.getFullYear(), now.getMonth(), 0))];
  }
  return ['', ''];
}
function day(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
/** 서명 시각(UTC ISO)을 사용자 로컬 날짜로 변환 — 자정 근처 오차 방지 */
export function localDay(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  return day(d);
}

function filtered() {
  const q = ui.q.trim().toLowerCase();
  return store.state.invoices
    .filter((inv) => inv.status === 'done' && inv.signedAt)
    .filter((inv) => {
      const d = localDay(inv.signedAt);
      if (ui.from && d < ui.from) return false;
      if (ui.to && d > ui.to) return false;
      if (ui.siteId && inv.siteId !== ui.siteId) return false;
      if (!q) return true;
      const hay = [inv.no, inv.siteName, inv.recipient?.name, inv.signerName, inv.driver?.name, inv.driver?.phone, inv.driver?.vehicle, ...(inv.items || []).map((i) => i.name)]
        .filter(Boolean).join(' ').toLowerCase();
      return hay.includes(q);
    })
    .sort((a, b) => (a.signedAt < b.signedAt ? 1 : -1));
}

export async function renderReceipts(ctx) {
  const { root } = ctx;
  if (ui.period !== 'custom') {
    const [f, t] = presetRange(ui.period);
    ui.from = f; ui.to = t;
  }
  const list = filtered();
  const total = list.reduce((sum, inv) => sum + (Number(inv.total) || 0), 0);

  root.innerHTML = `
    <div class="page-head">
      <div class="grow"><h1>인수증</h1><p>서명 완료 건 보관 · 인쇄/PDF · 정산 내보내기</p></div>
    </div>

    <div class="card card-pad">
      <div class="toolbar" style="margin-top:0">
        <select class="select" id="periodSel">
          <option value="today" ${ui.period === 'today' ? 'selected' : ''}>오늘</option>
          <option value="7d" ${ui.period === '7d' ? 'selected' : ''}>최근 7일</option>
          <option value="30d" ${ui.period === '30d' ? 'selected' : ''}>최근 30일</option>
          <option value="month" ${ui.period === 'month' ? 'selected' : ''}>이번 달</option>
          <option value="last" ${ui.period === 'last' ? 'selected' : ''}>지난 달</option>
          <option value="all" ${ui.period === 'all' ? 'selected' : ''}>전체 기간</option>
          <option value="custom" ${ui.period === 'custom' ? 'selected' : ''}>직접 지정</option>
        </select>
        <select class="select" id="siteSel">
          <option value="">모든 현장</option>
          ${store.state.sites.map((s) => `<option value="${s.id}" ${ui.siteId === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}
        </select>
        <div class="row" style="gap:4px">
          <input class="input" type="date" id="fromDate" value="${esc(ui.from)}" style="padding:8px 9px;font-size:12.5px" />
          <span class="muted">~</span>
          <input class="input" type="date" id="toDate" value="${esc(ui.to)}" style="padding:8px 9px;font-size:12.5px" />
        </div>
      </div>
      <div class="searchbar" style="margin-top:4px">
        ${icon('search')}
        <input id="recSearch" type="search" placeholder="송장번호 · 현장 · 수취인 · 기사 검색" value="${esc(ui.q)}" />
      </div>
      <div class="divider"></div>
      <div class="summary-bar">
        <div class="summary-item"><div class="k">인수증</div><div class="v">${num(list.length)}건</div></div>
        <div class="summary-divider"></div>
        <div class="summary-item"><div class="k">합계 금액</div><div class="v">${won(total)}</div></div>
        <div class="grow"></div>
        <button class="btn btn-sm" type="button" id="csvBtn" style="background:rgba(255,255,255,.12);border-color:rgba(255,255,255,.25);color:#fff">${icon('download')}CSV</button>
        <button class="btn btn-sm" type="button" id="printAllBtn" style="background:#fff;border-color:#fff;color:var(--navy)">${icon('printer')}일괄 인쇄</button>
      </div>
    </div>

    <div class="section-title">서명 완료 <span class="count">${list.length}건</span></div>
    <div class="stack" id="recList">
      ${list.length ? list.map(receiptCard).join('') : `<div class="empty"><div class="ico">${icon('file')}</div><h3>조건에 맞는 인수증이 없습니다</h3><p>도착지가 사인하면 이곳에 자동으로 쌓입니다.<br />기간·현장 필터를 바꿔 보세요.</p></div>`}
    </div>
  `;

  const refresh = () => renderReceipts(ctx);

  root.querySelector('#periodSel').addEventListener('change', (e) => {
    ui.period = e.target.value;
    if (ui.period !== 'custom') { const [f, t] = presetRange(ui.period); ui.from = f; ui.to = t; }
    refresh();
  });
  root.querySelector('#fromDate').addEventListener('change', (e) => { ui.period = 'custom'; ui.from = e.target.value; refresh(); });
  root.querySelector('#toDate').addEventListener('change', (e) => { ui.period = 'custom'; ui.to = e.target.value; refresh(); });
  root.querySelector('#siteSel').addEventListener('change', (e) => { ui.siteId = e.target.value; refresh(); });
  root.querySelector('#recSearch').addEventListener('input', (e) => { ui.q = e.target.value; refresh(); setTimeout(() => { const el = document.querySelector('#recSearch'); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }, 0); });

  root.querySelector('#csvBtn').addEventListener('click', () => downloadCsv(list));
  root.querySelector('#printAllBtn').addEventListener('click', () => {
    if (!list.length) { toast('인쇄할 인수증이 없습니다.', 'err'); return; }
    location.hash = `#/print/all?ids=${list.map((i) => i.id).join(',')}`;
  });

  root.querySelector('#recList').addEventListener('click', (e) => {
    const card = e.target.closest('[data-receipt]');
    if (!card) return;
    openReceiptPreview(card.dataset.receipt);
  });
}

function receiptCard(inv) {
  return `<article class="card receipt-card" data-receipt="${inv.id}" role="button" tabindex="0">
    <img class="sig" src="${inv.signature}" alt="서명" loading="lazy" />
    <div class="body">
      <div class="no">${esc(inv.no)} ${statusBadge(inv.status)}</div>
      <div class="sub">${esc(inv.siteName || '-')} · ${esc(inv.signerName || inv.recipient?.name || '-')}</div>
      <div class="sub tiny">${esc(fmtDateTime(inv.signedAt))} 서명 · ${esc(inv.driver?.name || '기사 미지정')}</div>
    </div>
    <div class="amt">${won(inv.total)}<div class="tiny muted" style="font-weight:600">${inv.items?.length || 0}개 품목</div></div>
  </article>`;
}

export function openReceiptPreview(id) {
  const inv = store.state.invoices.find((i) => i.id === id);
  if (!inv) return;
  const items = (inv.items || []).map((it) => `<tr><td>${esc(it.name)}</td><td style="text-align:right">${num(it.qty)}</td><td style="text-align:right">${num(it.unitPrice)}</td><td style="text-align:right">${num(it.qty * it.unitPrice)}</td></tr>`).join('');
  const body = `
    <div class="stack">
      <div class="row"><div class="grow"><div style="font-weight:800;font-size:17px">${esc(inv.no)}</div>
        <div class="small muted">${esc(fmtDateTime(inv.signedAt))} 인수 완료</div></div>${statusBadge(inv.status)}</div>
      ${inv.photo?.dataUrl ? `<div class="photo-block photo-preview--zoom" data-photo-zoom="송장 사진 크게 보기" role="button" tabindex="0" aria-label="송장 사진 크게 보기">
        <div class="photo-block-head"><span>송장 사진</span><span class="photo-zoom-hint">${icon('search')}크게 보기</span></div>
        <div class="photo-preview">${photoImg(inv.photo.dataUrl, '송장 사진')}</div>
      </div>` : ''}
      <dl class="kv">
        <dt>현장</dt><dd>${esc(inv.siteName || '-')}</dd>
        <dt>발송처</dt><dd>${esc(inv.sender?.company || '-')}</dd>
        <dt>수취인</dt><dd>${esc(inv.signerName || inv.recipient?.name || '-')}</dd>
        <dt>운송기사</dt><dd>${esc(driverText(inv.driver))}</dd>
        <dt>품목</dt><dd>${esc((inv.items || []).map((i) => i.name).join(', '))}</dd>
        <dt>합계</dt><dd><strong>${won(inv.total)}</strong></dd>
        ${inv.signMemo ? `<dt>특이사항</dt><dd>${esc(inv.signMemo)}</dd>` : ''}
      </dl>
      <div class="card card-pad" style="box-shadow:none">
        <div class="label" style="margin-bottom:8px">도착지 서명</div>
        <img src="${inv.signature}" alt="서명 이미지" style="background:#fff;border:1px solid var(--line);border-radius:10px;max-width:260px" />
        <div class="small muted" style="margin-top:8px">${esc(fmtDateTime(inv.signedAt))} · ${esc(inv.signerName || '')}</div>
      </div>
      <table class="sign-items">
        <thead><tr><th>품명</th><th style="text-align:right">수량</th><th style="text-align:right">단가</th><th style="text-align:right">금액</th></tr></thead>
        <tbody>${items}</tbody>
      </table>
    </div>`;
  const foot = document.createElement('div');
  foot.className = 'row';
  foot.style.width = '100%';
  foot.innerHTML = `<button class="btn btn-primary" type="button" data-print>${icon('printer')}인수증 인쇄 / PDF</button>
    <button class="btn" type="button" data-close>닫기</button>`;
  const sheet = openSheet({ title: '인수증 보기', body, footer: foot });
  foot.querySelector('[data-print]').addEventListener('click', () => {
    closeSheet(true);
    location.hash = `#/print/${inv.id}`;
  });
  foot.querySelector('[data-close]').addEventListener('click', () => closeSheet());
  return sheet;
}

/* ---------------- CSV ---------------- */
export function csvRows(invoices) {
  const header = ['송장번호', '상태', '등록일', '서명일시', '현장', '현장주소', '발송처',
    '수취인', '수취인 연락처', '수취인 이메일', '기사 이름', '기사 전화번호', '차량번호',
    '품목', '수량합계', '합계금액', '특이사항'];
  const rows = invoices.map((inv) => {
    const items = inv.items || [];
    return [
      inv.no,
      '인수완료',
      (inv.createdAt || '').slice(0, 10),
      fmtDateTime(inv.signedAt),
      inv.siteName || '',
      inv.siteAddress || '',
      inv.sender?.company || '',
      inv.signerName || inv.recipient?.name || '',
      inv.recipient?.phone || '',
      inv.recipient?.email || '',
      inv.driver?.name || '',
      inv.driver?.phone || '',
      inv.driver?.vehicle || '',
      items.map((it) => `${it.name} ${it.qty}×${it.unitPrice}`).join(' | '),
      items.reduce((sum, it) => sum + (Number(it.qty) || 0), 0),
      inv.total || 0,
      inv.signMemo || '',
    ];
  });
  return [header, ...rows];
}

function csvEscape(v) {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function downloadCsv(list) {
  if (!list.length) { toast('내보낼 인수증이 없습니다.', 'err'); return; }
  const rows = csvRows(list);
  const csv = rows.map((r) => r.map(csvEscape).join(',')).join('\r\n');
  const name = `인수증_정산_${(ui.from || 'all')}_${(ui.to || 'all')}.csv`;
  downloadText(name, csv, 'text/csv;charset=utf-8');
  toast(`${list.length}건 CSV를 내려받았습니다. 엑셀에서 바로 열립니다.`, 'ok');
}
