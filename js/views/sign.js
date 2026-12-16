/* 도착지 비로그인 손가락 사인 화면 (?sign=<id>&code=<code>) */
import { findInvoice, signInvoice, store } from '../store.js';
import {
  esc, icon, toast, won, num, fmtDateTime, fmtDate, openSheet, closeSheet, telHref,
} from '../utils.js';

export async function renderSign({ root, params }) {
  const id = params.get('sign');
  const code = params.get('code') || '';
  let inv = store.state ? findInvoice(id) : null;
  let remoteError = '';

  if (!inv && typeof store.adapter.fetchInvoice === 'function') {
    // 서버 모드: 사인 링크를 연 기기에는 해당 송장만 내려간다 (사인 코드 검증 포함)
    root.innerHTML = '<div class="sign-wrap"><div class="sign-card"><div class="note-box">송장을 불러오는 중…</div></div></div>';
    const res = await store.adapter.fetchInvoice(id, code).catch(() => ({ error: 'error' }));
    if (res.invoice) inv = res.invoice;
    remoteError = res.error || '';
  }

  if (!inv) {
    if (remoteError === 'badcode') {
      root.innerHTML = errorScreen('사인 코드가 맞지 않습니다', '전달받은 링크를 그대로 열어 주세요.<br />링크가 잘렸다면 발송처에 다시 요청하세요.', code);
      return;
    }
    const remote = typeof store.adapter.fetchInvoice === 'function';
    root.innerHTML = errorScreen(
      '송장을 찾을 수 없습니다',
      remoteError === 'error'
        ? '서버에 연결하지 못했습니다.<br />인터넷 연결을 확인한 뒤 다시 열어 주세요.'
        : remote
          ? '링크가 만료되었거나 삭제된 송장입니다.<br />발송처에 새 링크를 요청해 주세요.'
          : '링크가 만료되었거나 다른 기기에서 만들어진 송장입니다.<br />발송처에 새 링크를 요청해 주세요.',
      code,
    );
    return;
  }
  if (String(inv.signCode || '').toUpperCase() !== String(code).toUpperCase()) {
    root.innerHTML = errorScreen(
      '사인 코드가 맞지 않습니다',
      `전달받은 링크를 그대로 열어 주세요.<br />사인 코드: <code>${esc(inv.signCode)}</code>`,
    );
    return;
  }
  if (inv.status === 'done' && inv.signature) {
    root.innerHTML = completedScreen(inv, true);
    root.querySelector('[data-close]')?.addEventListener('click', () => window.close());
    return;
  }

  const items = (inv.items || []).map((it) => `<tr>
    <td>${esc(it.name)}</td>
    <td style="text-align:right">${num(it.qty)}</td>
    <td style="text-align:right">${won(it.unitPrice)}</td>
    <td style="text-align:right">${num(it.qty * it.unitPrice)}</td>
  </tr>`).join('');
  const driver = inv.driver || {};
  const phone = telHref(driver.phone);

  root.innerHTML = `
    <div class="sign-wrap">
      <div class="sign-head">
        <div class="brand-mark">${icon('truck')}</div>
        <div class="grow">
          <strong>${esc(inv.sender?.company || '전자송장')}</strong>
          <span>전자송장 인수 확인 · ${esc(inv.no)}</span>
        </div>
        <span class="badge waiting"><i class="dot"></i>사인대기</span>
      </div>

      <div class="sign-card">
        <div class="hero">
          <div class="no">${esc(inv.no)} · ${esc(fmtDate(inv.createdAt))} 발행</div>
          <div class="site">${esc(inv.siteName || '현장 미지정')}</div>
          ${inv.siteAddress ? `<div class="addr">${esc(inv.siteAddress)}</div>` : ''}
        </div>
        <div class="sign-body">
          <table class="sign-items">
            <thead><tr><th>품명</th><th style="text-align:right">수량</th><th style="text-align:right">단가</th><th style="text-align:right">금액</th></tr></thead>
            <tbody>${items || '<tr><td colspan="4" class="muted">품목 없음</td></tr>'}</tbody>
          </table>
          <div class="sign-total"><span>합계</span><span>${won(inv.total)}</span></div>

          ${inv.photo?.dataUrl ? `<div class="photo-preview" style="margin-top:14px">
            <img src="${inv.photo.dataUrl}" alt="송장 원본 사진" />
            <div class="meta"><span>송장 원본 사진</span><span>탭하면 크게 보기</span></div>
          </div>` : ''}

          <div class="driver-box">
            <div class="ava">${icon('truck')}</div>
            <div class="who">
              <strong>${esc(driver.name || '기사 미지정')}${driver.vehicle ? ` · ${esc(driver.vehicle)}` : ''}</strong>
              <span>${esc(driver.phone || '연락처 없음')}</span>
            </div>
            ${phone ? `<a class="call" href="${esc(phone)}">${icon('phone')}전화</a>` : ''}
          </div>

          <div class="divider"></div>

          <div class="field">
            <label for="signerName">인수자 이름 <span class="muted">*</span></label>
            <input class="input" id="signerName" value="${esc(inv.recipient?.name || '')}" placeholder="성명을 입력해 주세요" autocomplete="name" />
          </div>

          <div class="field" style="margin-top:12px">
            <label>손가락 서명 <span class="muted">*</span></label>
            <div class="sig-area" id="sigArea">
              <canvas id="sigCanvas" aria-label="서명 영역"></canvas>
              <div class="placeholder">이곳에 손가락(또는 마우스)으로<br />서명해 주세요</div>
            </div>
            <div class="sig-tools">
              <span class="tiny muted" id="sigHint">서명하면 인수 확인 버튼이 활성화됩니다.</span>
              <button class="btn btn-sm" type="button" id="clearSig">${icon('refresh')}지우기</button>
            </div>
          </div>

          <div class="field" style="margin-top:12px">
            <label for="signMemo">특이사항 <span class="muted tiny">(선택)</span></label>
            <textarea class="textarea" id="signMemo" rows="2" placeholder="예: 자재 일부 파손, 수량 확인 완료"></textarea>
          </div>

          <div class="note-box tiny" style="margin-top:12px">
            인수 확인을 누르면 <strong>서명 이미지 · 이름 · 시각</strong>이 송장에 저장되고 상태가 <strong>인수완료</strong>로 바뀝니다.
          </div>

          <button class="btn btn-primary btn-lg btn-block" type="button" id="confirmSign" style="margin-top:14px" disabled>${icon('check')}인수 확인</button>
        </div>
      </div>
      <p class="tiny muted" style="text-align:center;margin-top:14px">앱 설치 없이 웹에서 서명 · ${esc(store.state?.company?.name || inv.sender?.company || '')}</p>
    </div>
  `;

  /* 사진 확대 */
  const photoEl = root.querySelector('.photo-preview');
  if (photoEl) {
    photoEl.style.cursor = 'zoom-in';
    photoEl.addEventListener('click', () => {
      openSheet({ title: `${inv.no} 송장 원본`, body: `<img src="${inv.photo.dataUrl}" alt="송장 원본" style="width:100%;border-radius:10px" />` });
    });
  }

  /* 서명 패드 */
  const canvas = root.querySelector('#sigCanvas');
  const area = root.querySelector('#sigArea');
  const hint = root.querySelector('#sigHint');
  const confirmBtn = root.querySelector('#confirmSign');
  const nameInput = root.querySelector('#signerName');
  const pad = setupSignaturePad(canvas, area, (hasInk) => {
    confirmBtn.disabled = !hasInk || !nameInput.value.trim();
    hint.textContent = hasInk ? '서명이 입력되었습니다. 인수 확인을 눌러 주세요.' : '서명하면 인수 확인 버튼이 활성화됩니다.';
  });
  const syncName = () => {
    confirmBtn.disabled = !pad.hasInk() || !nameInput.value.trim();
  };
  nameInput.addEventListener('input', syncName);
  root.querySelector('#clearSig').addEventListener('click', () => { pad.clear(); syncName(); });

  let submitting = false;
  confirmBtn.addEventListener('click', async () => {
    if (submitting) return;
    const signerName = nameInput.value.trim();
    if (!signerName) { toast('인수자 이름을 입력해 주세요.', 'err'); nameInput.focus(); return; }
    if (!pad.hasInk()) { toast('서명을 먼저 해 주세요.', 'err'); return; }
    submitting = true;
    confirmBtn.disabled = true;
    confirmBtn.innerHTML = `${icon('refresh')}저장 중…`;
    const signature = canvas.toDataURL('image/png');
    const memo = root.querySelector('#signMemo').value.trim();

    const showCompleted = (invoice) => {
      toast('인수 확인이 완료되었습니다.', 'ok');
      root.innerHTML = completedScreen(invoice, false);
      root.querySelector('[data-close]')?.addEventListener('click', () => {
        if (window.opener) window.close(); else window.location.href = location.pathname;
      });
    };
    const restore = () => {
      submitting = false;
      confirmBtn.disabled = false;
      confirmBtn.innerHTML = `${icon('check')}인수 확인`;
    };

    if (typeof store.adapter.submitSignature === 'function') {
      // 서버 모드: 서명은 서버에 바로 저장한다 (다른 기기의 최신 상태를 덮어쓰지 않음)
      try {
        const invoice = await store.adapter.submitSignature(inv.id, { code, signature, signerName, memo });
        if (!invoice) throw new Error('서버에서 응답이 없습니다. 잠시 후 다시 시도해 주세요.');
        showCompleted(invoice);
      } catch (err) {
        restore();
        toast(err.message || '서명을 저장하지 못했습니다. 다시 시도해 주세요.', 'err');
      }
      return;
    }

    const res = signInvoice(inv.id, { code, signature, signerName, memo });
    if (!res.ok) {
      restore();
      if (res.reason === 'already') { toast('이미 인수 완료된 송장입니다.', 'err'); renderSign({ root, params }); return; }
      toast('서명을 저장하지 못했습니다. 다시 시도해 주세요.', 'err');
      return;
    }
    showCompleted(res.invoice);
  });
}

function setupSignaturePad(canvas, area, onChange) {
  const ctx = canvas.getContext('2d');
  let dpr = window.devicePixelRatio || 1;
  let drawing = false;
  let ink = false;
  let last = null;

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(200, rect.width);
    const cssH = 190;
    dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#101828';
    ink = false;
    area.classList.remove('has-ink');
    onChange(false);
  };
  resize();
  window.addEventListener('resize', () => { if (!ink) resize(); });

  const pos = (e) => {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };
  const down = (e) => {
    e.preventDefault();
    drawing = true;
    last = pos(e);
    canvas.setPointerCapture?.(e.pointerId);
    ctx.beginPath();
    ctx.moveTo(last.x, last.y);
  };
  const move = (e) => {
    if (!drawing) return;
    e.preventDefault();
    const p = pos(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    if (!ink) {
      ink = true;
      area.classList.add('has-ink');
      onChange(true);
    }
    last = p;
  };
  const up = (e) => {
    if (!drawing) return;
    drawing = false;
    try { canvas.releasePointerCapture?.(e.pointerId); } catch (err) { /* noop */ }
    if (ink) onChange(true);
  };

  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('pointerleave', (e) => { if (drawing) up(e); });

  return {
    hasInk: () => ink,
    clear: () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ink = false;
      area.classList.remove('has-ink');
      onChange(false);
    },
  };
}

function completedScreen(inv, already) {
  return `
    <div class="sign-wrap">
      <div class="sign-head">
        <div class="brand-mark">${icon('truck')}</div>
        <div class="grow">
          <strong>${esc(inv.sender?.company || '전자송장')}</strong>
          <span>${already ? '이미 인수 완료된 송장' : '인수 확인 완료'}</span>
        </div>
      </div>
      <div class="sign-card">
        <div class="sign-complete">
          <div class="check">${icon('check')}</div>
          <h2>${already ? '인수 완료된 송장입니다' : '인수 확인 완료'}</h2>
          <p>${esc(inv.no)} · ${esc(inv.siteName || '')}<br />${esc(fmtDateTime(inv.signedAt))} · ${esc(inv.signerName || inv.recipient?.name || '')}</p>
          ${inv.signature ? `<img class="sign-signed-img" src="${inv.signature}" alt="서명 이미지" />` : ''}
          <div class="card card-pad" style="text-align:left;box-shadow:none;margin-top:16px">
            <dl class="kv">
              <dt>송장번호</dt><dd>${esc(inv.no)}</dd>
              <dt>현장</dt><dd>${esc(inv.siteName || '-')}</dd>
              <dt>운송기사</dt><dd>${esc([inv.driver?.name, inv.driver?.phone, inv.driver?.vehicle].filter(Boolean).join(' · ') || '-')}</dd>
              <dt>합계</dt><dd>${won(inv.total)}</dd>
              ${inv.signMemo ? `<dt>특이사항</dt><dd>${esc(inv.signMemo)}</dd>` : ''}
            </dl>
          </div>
          <button class="btn btn-primary btn-block" type="button" data-close style="margin-top:16px">닫기</button>
          <p class="tiny muted" style="margin-top:12px">인수증은 발송처 앱의 <strong>인수증</strong> 탭에 저장되어 인쇄·정산에 쓸 수 있습니다.</p>
        </div>
      </div>
    </div>`;
}

function errorScreen(title, message, code = '') {
  return `
    <div class="sign-wrap">
      <div class="sign-card">
        <div class="error-box">
          <div class="ico">${icon('alert')}</div>
          <h2>${esc(title)}</h2>
          <p>${message}</p>
          ${code ? `<p class="tiny" style="margin-top:10px">입력된 사인 코드: <code>${esc(code)}</code></p>` : ''}
          <p style="margin-top:18px"><a class="btn btn-primary" href="${esc(location.pathname)}">전자송장 앱 열기</a></p>
        </div>
      </div>
    </div>`;
}
