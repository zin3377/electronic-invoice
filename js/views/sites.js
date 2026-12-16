/* 현장(그룹) — 현장 개설·멤버 관리·현장별 송장 */
import {
  store, ROLE, addSite, updateSite, deleteSite, addSiteMember, updateSiteMember,
  removeSiteMember, findSite, joinSiteByCode, updateProfile, joinedSiteIds,
} from '../store.js';
import { esc, icon, toast, openSheet, closeSheet, confirmDialog, fmtDate, won, copyText, addressFieldHtml, wireAddressSearch } from '../utils.js';
import { statusBadge, driverText } from '../ui.js';
import { openRegisterSheet, openInvoiceDetail } from './invoices.js';

export async function renderSites(ctx) {
  const { root, seg, navigate } = ctx;
  const id = seg[1];
  if (id && findSite(id)) return renderSiteDetail(ctx, id);
  return renderSiteList(ctx);
}

function renderSiteList(ctx) {
  const { root, navigate } = ctx;
  const sites = store.state.sites;
  root.innerHTML = `
    <div class="page-head">
      <div class="grow"><h1>현장</h1><p>전체 ${sites.length}곳 · 참여한 현장 ${joinedSiteIds().length}곳</p></div>
      <button class="btn" type="button" id="btnJoinSite">${icon('users')}현장 참여</button>
      <button class="btn btn-primary" type="button" id="btnNewSite">${icon('plus')}현장 개설</button>
    </div>
    <div class="stack" id="siteList"></div>
  `;
  const list = root.querySelector('#siteList');
  if (!sites.length) {
    list.innerHTML = `<div class="empty"><div class="ico">${icon('building')}</div><h3>등록된 현장이 없습니다</h3><p>현장을 만들고 송장을 묶어 보세요.<br />멤버(출발지·기사·도착지)도 함께 관리됩니다.</p></div>`;
  } else {
    list.innerHTML = sites.map((site) => {
      const invs = store.state.invoices.filter((i) => i.siteId === site.id);
      const done = invs.filter((i) => i.status === 'done').length;
      const drivers = site.members.filter((m) => m.role === 'driver').length;
      return `<article class="card site-card" data-site="${site.id}" role="button" tabindex="0">
        <div class="site-ico">${icon('building')}</div>
        <div class="grow">
          <div class="site-name">${esc(site.name)}</div>
          <div class="site-addr">${esc(site.address || '주소 미등록')} · 기사 ${drivers}명</div>
          <div class="site-addr tiny">${esc(site.memo || '')}</div>
          <div class="tiny" style="margin-top:4px"><span class="code-chip">${esc(site.code || '')}</span> <span class="muted">참여 코드</span></div>
        </div>
        <div class="site-counts"><strong>${invs.length}</strong>송장 중 ${done} 인수</div>
        <span class="muted">${icon('right')}</span>
      </article>`;
    }).join('');
  }

  root.querySelector('#btnNewSite').addEventListener('click', () => openSiteForm());
  root.querySelector('#btnJoinSite').addEventListener('click', () => openJoinSiteSheet({ onJoined: (site) => navigate(`/sites/${site.id}`) }));
  list.addEventListener('click', (e) => {
    const card = e.target.closest('[data-site]');
    if (card) navigate(`/sites/${card.dataset.site}`);
  });
  list.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    const card = e.target.closest('[data-site]');
    if (card) navigate(`/sites/${card.dataset.site}`);
  });
}

export function openSiteForm(site = null) {
  const body = `
    <div class="stack">
      <div class="field"><label for="siteName">현장명 <span class="muted">*</span></label>
        <input class="input" id="siteName" placeholder="예: 서울 강남 A동 신축현장" value="${esc(site?.name || '')}" /></div>
      ${addressFieldHtml({ id: 'siteAddr', label: '현장 주소', value: site?.address || '', hint: '도로명 주소를 검색해 넣으면 송장·사인 화면에 그대로 표시됩니다.' })}
      <div class="field"><label for="siteMemo">메모</label>
        <textarea class="textarea" id="siteMemo" rows="2" placeholder="예: 오전 9시 이후 하차, 3층 반입">${esc(site?.memo || '')}</textarea></div>
    </div>`;
  const foot = document.createElement('button');
  foot.type = 'button';
  foot.className = 'btn btn-primary btn-block';
  foot.textContent = site ? '현장 수정 저장' : '현장 개설하기';
  const sheet = openSheet({ title: site ? '현장 수정' : '현장 개설', body, footer: foot });
  wireAddressSearch(sheet.wrap);
  foot.addEventListener('click', () => {
    const name = sheet.wrap.querySelector('#siteName').value.trim();
    if (!name) { toast('현장명을 입력해 주세요.', 'err'); return; }
    const payload = {
      name,
      address: sheet.wrap.querySelector('#siteAddr').value.trim(),
      memo: sheet.wrap.querySelector('#siteMemo').value.trim(),
    };
    if (site) { updateSite(site.id, payload); toast('현장 정보를 수정했습니다.', 'ok'); }
    else { const created = addSite(payload); toast('현장을 개설했습니다.', 'ok'); if (created) { closeSheet(true); location.hash = `#/sites/${created.id}`; return; } }
    closeSheet(true);
  });
  setTimeout(() => sheet.wrap.querySelector('#siteName').focus(), 80);
  return sheet;
}

function memberRow(site, m) {
  return `<div class="member" data-member="${m.id}">
    <div class="who">
      <strong>${esc(m.name || '이름 없음')}</strong>
      <span>${esc([m.phone, m.email, m.role === 'driver' ? `차량 ${m.vehicle || '-'}` : '', m.company].filter(Boolean).join(' · '))}</span>
    </div>
    <button class="rm" type="button" data-edit="${m.id}" aria-label="수정">${icon('pen')}</button>
    <button class="rm" type="button" data-remove="${m.id}" aria-label="삭제">${icon('trash')}</button>
  </div>`;
}

function renderSiteDetail(ctx, id) {
  const { root, navigate } = ctx;
  const site = findSite(id);
  const invs = store.state.invoices.filter((i) => i.siteId === id);
  const grouped = { origin: [], driver: [], dest: [] };
  site.members.forEach((m) => { (grouped[m.role] || grouped.dest).push(m); });

  root.innerHTML = `
    <div class="row" style="margin-bottom:10px">
      <a class="btn btn-sm btn-ghost" href="#/sites">${icon('left')}현장 목록</a>
      <div class="grow"></div>
      <button class="btn btn-sm" type="button" id="editSite">${icon('pen')}수정</button>
      <button class="btn btn-sm btn-danger" type="button" id="delSite">${icon('trash')}삭제</button>
    </div>

    <div class="card card-pad">
      <div class="row">
        <div class="site-ico">${icon('building')}</div>
        <div class="grow">
          <h1 style="font-size:19px;font-weight:800;letter-spacing:-.02em">${esc(site.name)}</h1>
          <div class="small muted" style="margin-top:3px">${esc(site.address || '주소 미등록')}</div>
        </div>
      </div>
      ${site.memo ? `<div class="note-box" style="margin-top:12px">${esc(site.memo)}</div>` : ''}
      <div class="row wrap" style="margin-top:12px">
        <span class="chip">${icon('truck')}송장 ${invs.length}건</span>
        <span class="chip">${icon('check')}인수 ${invs.filter((i) => i.status === 'done').length}건</span>
        <span class="chip">${icon('users')}멤버 ${site.members.length}명</span>
      </div>
      <div class="invite-box">
        <div class="grow">
          <div class="tiny muted">현장 참여 코드</div>
          <code class="code-big">${esc(site.code || '-')}</code>
        </div>
        <button class="btn btn-sm" type="button" id="copyCode">${icon('copy')}코드 복사</button>
      </div>
      <div class="tiny muted" style="margin-top:6px">기사·도착지에게 이 코드를 알려주면 앱에서 같은 현장 송장을 함께 봅니다. 다른 기기에서도 코드로 바로 참여할 수 있습니다.</div>
    </div>

    <div class="section-title">멤버 <span class="count">출발지 · 운송기사 · 도착지</span></div>
    <div class="card card-pad">
      ${['origin', 'driver', 'dest'].map((role) => `
        <div class="member-group ${role}">
          <h4><i class="role-dot"></i>${ROLE[role].label} <span class="count muted">${grouped[role].length}</span>
            <button class="btn btn-sm btn-ghost" type="button" data-add-role="${role}" style="margin-left:auto">${icon('plus')}추가</button>
          </h4>
          ${grouped[role].length ? grouped[role].map((m) => memberRow(site, m)).join('') : '<div class="tiny muted" style="padding:2px 2px 8px">아직 없습니다.</div>'}
        </div>`).join('')}
    </div>

    <div class="section-title">현장 송장 <span class="count">${invs.length}건</span>
      <button class="btn btn-primary btn-sm" type="button" id="siteRegister" style="margin-left:auto">${icon('plus')}송장 등록</button>
    </div>
    <div class="stack" id="siteInvoices">
      ${invs.length ? invs.map((inv) => `
        <article class="card card-pad" data-inv="${inv.id}" role="button" tabindex="0" style="cursor:pointer">
          <div class="row">
            <div class="grow">
              <div class="inv-no">${esc(inv.no)} ${statusBadge(inv.status)}</div>
              <div class="small muted" style="margin-top:4px">${esc(inv.recipient?.name || '-')} · ${esc(driverText(inv.driver))}</div>
              <div class="tiny muted" style="margin-top:2px">${esc(fmtDate(inv.createdAt))} 등록</div>
            </div>
            <div class="inv-amt">${won(inv.total)}</div>
          </div>
        </article>`).join('') : `<div class="empty" style="padding:28px 12px"><div class="ico">${icon('truck')}</div><h3>이 현장 송장이 없습니다</h3><p>위 <strong>송장 등록</strong> 버튼으로 바로 추가할 수 있습니다.</p></div>`}
    </div>
  `;

  root.querySelector('#editSite').addEventListener('click', () => openSiteForm(site));
  root.querySelector('#copyCode')?.addEventListener('click', async () => {
    const ok = await copyText(site.code || '');
    toast(ok ? `현장 참여 코드 ${site.code}를 복사했습니다.` : '복사에 실패했습니다.', ok ? 'ok' : 'err');
  });
  root.querySelector('#delSite').addEventListener('click', async () => {
    const ok = await confirmDialog(`"${site.name}" 현장을 삭제할까요?\n현장에 묶인 송장은 지워지지 않고 '현장 미지정'으로 남습니다.`, { okText: '삭제' });
    if (!ok) return;
    deleteSite(site.id);
    toast('현장을 삭제했습니다.');
    navigate('/sites');
  });
  root.querySelector('#siteRegister').addEventListener('click', () => openRegisterSheet(ctx, { siteId: site.id }));

  root.querySelectorAll('[data-add-role]').forEach((btn) => {
    btn.addEventListener('click', () => openMemberForm(site, null, btn.dataset.addRole));
  });

  root.querySelectorAll('[data-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = site.members.find((x) => x.id === btn.dataset.edit);
      if (m) openMemberForm(site, m);
    });
  });
  root.querySelectorAll('[data-remove]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const m = site.members.find((x) => x.id === btn.dataset.remove);
      if (!m) return;
      const ok = await confirmDialog(`"${m.name}" 멤버를 이 현장에서 뺄까요?`, { okText: '빼기' });
      if (ok) { removeSiteMember(site.id, m.id); toast('멤버를 뺐습니다.'); }
    });
  });

  const invList = root.querySelector('#siteInvoices');
  const openInv = (e) => {
    const card = e.target.closest('[data-inv]');
    if (card) openInvoiceDetail(ctx, card.dataset.inv);
  };
  invList.addEventListener('click', openInv);
  invList.addEventListener('keydown', (e) => { if (e.key === 'Enter') openInv(e); });
}

export function openMemberForm(site, member = null, role = 'driver') {
  const body = `
    <div class="stack">
      <div class="field"><label for="mRole">구분</label>
        <select class="select" id="mRole">
          ${Object.entries(ROLE).map(([k, v]) => `<option value="${k}" ${k === (member?.role || role) ? 'selected' : ''}>${v.label}</option>`).join('')}
        </select>
      </div>
      <div class="field"><label for="mName">이름 <span class="muted">*</span></label>
        <input class="input" id="mName" placeholder="예: 김철수 기사 / 이소장" value="${esc(member?.name || '')}" /></div>
      <div class="field"><label for="mPhone">전화번호</label>
        <input class="input" id="mPhone" type="tel" inputmode="tel" placeholder="010-0000-0000" value="${esc(member?.phone || '')}" /></div>
      <div class="field"><label for="mEmail">이메일 <span class="muted tiny">(사인 요청 받을 주소)</span></label>
        <input class="input" id="mEmail" type="email" inputmode="email" placeholder="manager@company.co.kr" value="${esc(member?.email || '')}" /></div>
      <div class="field" id="vehicleField"><label for="mVehicle">차량번호 <span class="muted tiny">(운송기사)</span></label>
        <input class="input" id="mVehicle" placeholder="예: 82가 1234" value="${esc(member?.vehicle || '')}" /></div>
    </div>`;
  const foot = document.createElement('button');
  foot.type = 'button';
  foot.className = 'btn btn-primary btn-block';
  foot.textContent = member ? '저장' : '멤버 추가';
  const sheet = openSheet({ title: member ? '멤버 수정' : '멤버 추가', body, footer: foot });
  const roleSel = sheet.wrap.querySelector('#mRole');
  const vehicleField = sheet.wrap.querySelector('#vehicleField');
  const toggleVehicle = () => { vehicleField.style.display = roleSel.value === 'driver' ? '' : 'none'; };
  roleSel.addEventListener('change', toggleVehicle);
  toggleVehicle();

  foot.addEventListener('click', () => {
    const name = sheet.wrap.querySelector('#mName').value.trim();
    if (!name) { toast('이름을 입력해 주세요.', 'err'); return; }
    const payload = {
      role: roleSel.value,
      name,
      phone: sheet.wrap.querySelector('#mPhone').value.trim(),
      email: sheet.wrap.querySelector('#mEmail').value.trim(),
      vehicle: roleSel.value === 'driver' ? sheet.wrap.querySelector('#mVehicle').value.trim() : '',
    };
    if (member) { updateSiteMember(site.id, member.id, payload); toast('멤버 정보를 저장했습니다.', 'ok'); }
    else { addSiteMember(site.id, payload); toast('멤버를 추가했습니다.', 'ok'); }
    closeSheet(true);
  });
  setTimeout(() => sheet.wrap.querySelector('#mName').focus(), 80);
  return sheet;
}

/** 현장 참여 코드 입력 → 현장 합류 + 내 이름으로 멤버 등록 */
export function openJoinSiteSheet({ onJoined } = {}) {
  const p = store.state.profile || {};
  const body = `
    <div class="stack">
      <div class="note-box">
        <strong>현장 참여 코드</strong>를 입력하면 같은 현장의 송장을 함께 볼 수 있습니다.<br />
        코드는 현장 상세 화면 위쪽에 <code>SITE-XXXX</code> 형태로 표시됩니다.
      </div>
      <div class="field"><label for="joinCode">참여 코드</label>
        <input class="input" id="joinCode" placeholder="SITE-" autocapitalize="characters" autocomplete="off" style="font-family:ui-monospace,monospace;letter-spacing:.08em" />
      </div>
      <div class="field"><label for="joinName">내 이름</label>
        <input class="input" id="joinName" value="${esc(p.name || '')}" placeholder="예: 김철수" /></div>
      <div class="field"><label for="joinRole">내 역할</label>
        <select class="select" id="joinRole">
          ${Object.entries(ROLE).map(([k, v]) => `<option value="${k}" ${p.role === k ? 'selected' : ''}>${v.label}</option>`).join('')}
        </select>
      </div>
      <label class="checkline"><input type="checkbox" id="joinSetProfile" checked /> 이 이름·역할을 내 정보로 저장</label>
      <div class="note-box tiny">현장 상세 화면 위쪽의 <code>SITE-XXXX</code> 코드를 넣으면 같은 현장의 송장을 이 기기에서도 함께 봅니다.</div>
    </div>`;
  const foot = document.createElement('button');
  foot.type = 'button';
  foot.className = 'btn btn-primary btn-block';
  foot.textContent = '현장 참여';
  const sheet = openSheet({ title: '현장 참여', body, footer: foot });
  const codeInput = sheet.wrap.querySelector('#joinCode');
  foot.addEventListener('click', async () => {
    const code = codeInput.value.trim().toUpperCase();
    if (!code) { toast('참여 코드를 입력해 주세요.', 'err'); codeInput.focus(); return; }
    const name = sheet.wrap.querySelector('#joinName').value.trim();
    const role = sheet.wrap.querySelector('#joinRole').value;
    if (sheet.wrap.querySelector('#joinSetProfile').checked) {
      updateProfile({ name, role: role === 'driver' ? 'driver' : role === 'dest' ? 'dest' : role === 'origin' ? 'origin' : 'all' });
    }
    foot.disabled = true;
    const old = foot.textContent;
    foot.textContent = '확인 중…';
    const res = await joinSiteByCode(code, { name, role, phone: p.phone || '', email: p.email || '' });
    foot.disabled = false;
    foot.textContent = old;
    if (!res.ok) {
      toast(res.reason === 'badcode'
        ? '참여 코드를 입력해 주세요.'
        : res.reason === 'error'
          ? `서버에 연결하지 못했습니다. (${res.message || '네트워크 확인'})`
          : '해당 코드의 현장을 찾을 수 없습니다. 코드를 다시 확인해 주세요.', 'err');
      return;
    }
    closeSheet(true);
    toast(`"${res.site.name}" 현장에 참여했습니다.`, 'ok');
    onJoined?.(res.site);
  });
  setTimeout(() => codeInput.focus(), 80);
  return sheet;
}
