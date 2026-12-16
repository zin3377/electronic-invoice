/* 설정 — 회사 정보·자주 쓰는 기사/거래처·데이터 백업·저장 방식 */
import {
  store, updateCompany, addDriver, updateDriver, deleteDriver, addClient, updateClient, deleteClient,
  exportStateJSON, importStateJSON, resetAll, storageUsage, updateProfile, ROLE,
} from '../store.js';
import { APP_VERSION, API_MODE } from '../config.js';
import {
  esc, icon, toast, openSheet, closeSheet, confirmDialog, kb, downloadText, num,
} from '../utils.js';

export async function renderSettings(ctx) {
  const { root } = ctx;
  const s = store.state;
  const usage = storageUsage();
  const pct = Math.min(100, Math.round((usage.bytes / usage.limit) * 100));
  root.innerHTML = `
    <div class="page-head">
      <div class="grow"><h1>설정</h1><p>발송자 기본값·기사·거래처·데이터 관리</p></div>
    </div>

    <div class="settings-grid">
      <div class="card card-pad">
        <div class="section-title" style="margin-top:0">내 정보 <span class="count">역할별 송장 보기</span></div>
        <div class="stack">
          <div class="field"><label for="meName">내 이름</label><input class="input" id="meName" value="${esc(s.profile?.name || '')}" placeholder="예: 김철수 (기사) / 이소장 (도착지)" /></div>
          <div class="field-grid">
            <div class="field"><label for="mePhone">전화번호</label><input class="input" id="mePhone" type="tel" value="${esc(s.profile?.phone || '')}" placeholder="010-0000-0000" /></div>
            <div class="field"><label for="meEmail">이메일</label><input class="input" id="meEmail" type="email" value="${esc(s.profile?.email || '')}" placeholder="me@company.co.kr" /></div>
          </div>
          <div class="field"><label for="meRole">내 역할</label>
            <select class="select" id="meRole">
              ${[['all', '전체 보기'], ['origin', '출발지'], ['driver', '운송기사'], ['dest', '도착지']].map(([k, label]) => `<option value="${k}" ${(s.profile?.role || 'all') === k ? 'selected' : ''}>${label}</option>`).join('')}
            </select>
          </div>
          <button class="btn btn-primary" type="button" id="saveProfile">${icon('check')}내 정보 저장</button>
          <div class="tiny muted">이름을 등록하면 홈에서 내게 배정된 송장만 골라 보고, 기사는 [출발/도착], 도착지는 [사인하기]를 바로 누를 수 있습니다.</div>
          <div class="tiny muted">참여한 현장: ${(s.profile?.joinedSites || []).length}곳</div>
        </div>
      </div>

      <div class="card card-pad">
        <div class="section-title" style="margin-top:0">회사 정보 <span class="count">송장 발송자 기본값</span></div>
        <div class="stack">
          <div class="field"><label for="coName">회사명</label><input class="input" id="coName" value="${esc(s.company.name || '')}" placeholder="예: ㈜폼컴퍼니" /></div>
          <div class="field-grid">
            <div class="field"><label for="coManager">담당자</label><input class="input" id="coManager" value="${esc(s.company.manager || '')}" placeholder="이름" /></div>
            <div class="field"><label for="coPhone">연락처</label><input class="input" id="coPhone" type="tel" value="${esc(s.company.phone || '')}" placeholder="010-0000-0000" /></div>
          </div>
          <div class="field"><label for="coAddr">주소</label><input class="input" id="coAddr" value="${esc(s.company.address || '')}" placeholder="기본 주소" /></div>
          <button class="btn btn-primary" type="button" id="saveCompany">${icon('check')}회사 정보 저장</button>
          <div class="tiny muted">저장하면 새 송장의 발송처에 자동으로 들어갑니다.</div>
        </div>
      </div>

      <div class="card card-pad">
        <div class="section-title" style="margin-top:0">자주 쓰는 기사 <span class="count">${s.drivers.length}명</span>
          <button class="btn btn-sm btn-ghost" type="button" id="addDriver" style="margin-left:auto">${icon('plus')}추가</button>
        </div>
        <div id="driverList">
          ${s.drivers.length ? s.drivers.map((d) => `
            <div class="list-row">
              <div class="who"><strong>${esc(d.name)}</strong><span>${esc([d.phone, d.vehicle ? `차량 ${d.vehicle}` : ''].filter(Boolean).join(' · ') || '정보 없음')}</span></div>
              <div class="btns">
                <button class="btn btn-sm" type="button" data-driver-edit="${d.id}">수정</button>
                <button class="btn btn-sm btn-danger" type="button" data-driver-del="${d.id}">${icon('trash')}</button>
              </div>
            </div>`).join('') : '<div class="tiny muted">등록된 기사가 없습니다. 송장 등록 시 "자주 쓰는 기사로 저장"을 체크해도 추가됩니다.</div>'}
        </div>
      </div>

      <div class="card card-pad">
        <div class="section-title" style="margin-top:0">자주 쓰는 거래처 <span class="count">${s.clients.length}곳</span>
          <button class="btn btn-sm btn-ghost" type="button" id="addClient" style="margin-left:auto">${icon('plus')}추가</button>
        </div>
        <div id="clientList">
          ${s.clients.length ? s.clients.map((c) => `
            <div class="list-row">
              <div class="who"><strong>${esc(c.name)}</strong><span>${esc([c.phone, c.email].filter(Boolean).join(' · ') || '연락처 없음')}</span></div>
              <div class="btns">
                <button class="btn btn-sm" type="button" data-client-edit="${c.id}">수정</button>
                <button class="btn btn-sm btn-danger" type="button" data-client-del="${c.id}">${icon('trash')}</button>
              </div>
            </div>`).join('') : '<div class="tiny muted">등록된 거래처가 없습니다.</div>'}
        </div>
      </div>

      <div class="card card-pad">
        <div class="section-title" style="margin-top:0">데이터 <span class="count">이 브라우저 저장</span></div>
        <div class="small">사용량 <strong>${kb(usage.bytes)}</strong> <span class="muted">/ 약 ${kb(usage.limit)}</span></div>
        <div class="storage-bar"><i style="width:${pct}%"></i></div>
        <div class="tiny muted" style="margin-top:6px">송장 ${s.invoices.length}건 · 현장 ${s.sites.length}곳 · 인수증 ${s.invoices.filter((i) => i.status === 'done').length}건 · 위치기록 ${s.events.length}건</div>
        <div class="row wrap" style="margin-top:12px">
          <button class="btn btn-sm" type="button" id="exportJson">${icon('download')}JSON 백업</button>
          <button class="btn btn-sm" type="button" id="importJson">${icon('upload')}백업 가져오기</button>
          <button class="btn btn-sm btn-danger" type="button" id="resetAll">${icon('trash')}전체 초기화</button>
        </div>
        <input type="file" id="importFile" class="sr-only" accept="application/json,.json" />
        <div class="tiny muted" style="margin-top:8px">사진은 압축해 저장합니다. 용량이 부족하면 오래된 인수증을 JSON으로 백업한 뒤 초기화하세요.</div>
      </div>
    </div>

    <div class="card card-pad" style="margin-top:12px">
      <div class="section-title" style="margin-top:0">저장 방식 · 백엔드</div>
      <dl class="kv">
        <dt>현재 모드</dt><dd>${API_MODE === 'remote' ? '클라우드 백엔드' : '로컬 저장 (localStorage)'}</dd>
        <dt>저장 위치</dt><dd>${esc(store.adapter.label)}</dd>
        <dt>기기 간 공유</dt><dd>${API_MODE === 'remote' ? '지원 (D1 + R2)' : '미지원 — 같은 브라우저에서만 열립니다'}</dd>
      </dl>
      <div class="note-box" style="margin-top:12px">
        <strong>다른 기기에서 사인 링크를 열려면</strong>
        <ul>
          <li><code>worker/</code> 폴더의 Cloudflare Workers(D1 + R2) 스캐폴드를 배포하고</li>
          <li><code>js/config.js</code>에서 <code>API_MODE='remote'</code>, <code>API_BASE_URL</code>을 넣으면 됩니다.</li>
          <li>자세한 절차는 저장소 <code>README.md</code> · <code>worker/README.md</code> 참고.</li>
        </ul>
      </div>
      <div class="tiny muted" style="margin-top:10px">앱 버전 v${APP_VERSION} · 정적 배포(GitHub Pages) · 유료 OCR/알림톡 미사용</div>
    </div>
  `;

  /* 내 정보 */
  root.querySelector('#saveProfile').addEventListener('click', () => {
    updateProfile({
      name: root.querySelector('#meName').value.trim(),
      phone: root.querySelector('#mePhone').value.trim(),
      email: root.querySelector('#meEmail').value.trim(),
      role: root.querySelector('#meRole').value,
    });
    toast('내 정보를 저장했습니다. 홈 화면 역할 필터에 반영됩니다.', 'ok');
  });

  /* 회사 정보 */
  root.querySelector('#saveCompany').addEventListener('click', () => {
    updateCompany({
      name: root.querySelector('#coName').value.trim(),
      manager: root.querySelector('#coManager').value.trim(),
      phone: root.querySelector('#coPhone').value.trim(),
      address: root.querySelector('#coAddr').value.trim(),
    });
    toast('회사 정보를 저장했습니다. 새 송장에 자동 반영됩니다.', 'ok');
  });

  /* 기사 */
  root.querySelector('#addDriver').addEventListener('click', () => openDriverForm());
  root.querySelectorAll('[data-driver-edit]').forEach((btn) => btn.addEventListener('click', () => {
    const d = s.drivers.find((x) => x.id === btn.dataset.driverEdit);
    if (d) openDriverForm(d);
  }));
  root.querySelectorAll('[data-driver-del]').forEach((btn) => btn.addEventListener('click', async () => {
    const d = s.drivers.find((x) => x.id === btn.dataset.driverDel);
    if (!d) return;
    const ok = await confirmDialog(`"${d.name}" 기사를 목록에서 뺄까요?`, { okText: '빼기' });
    if (ok) { deleteDriver(d.id); toast('기사를 뺐습니다.'); }
  }));

  /* 거래처 */
  root.querySelector('#addClient').addEventListener('click', () => openClientForm());
  root.querySelectorAll('[data-client-edit]').forEach((btn) => btn.addEventListener('click', () => {
    const c = s.clients.find((x) => x.id === btn.dataset.clientEdit);
    if (c) openClientForm(c);
  }));
  root.querySelectorAll('[data-client-del]').forEach((btn) => btn.addEventListener('click', async () => {
    const c = s.clients.find((x) => x.id === btn.dataset.clientDel);
    if (!c) return;
    const ok = await confirmDialog(`"${c.name}" 거래처를 뺄까요?`, { okText: '빼기' });
    if (ok) { deleteClient(c.id); toast('거래처를 뺐습니다.'); }
  }));

  /* 데이터 */
  root.querySelector('#exportJson').addEventListener('click', () => {
    downloadText(`전자송장_백업_${new Date().toISOString().slice(0, 10)}.json`, exportStateJSON(), 'application/json');
    toast('JSON 백업 파일을 내려받았습니다.', 'ok');
  });
  const fileInput = root.querySelector('#importFile');
  root.querySelector('#importJson').addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files && fileInput.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      await importStateJSON(text);
      toast('백업을 가져왔습니다.', 'ok');
    } catch (err) {
      toast(err.message || '백업 파일을 읽지 못했습니다.', 'err');
    } finally {
      fileInput.value = '';
    }
  });
  root.querySelector('#resetAll').addEventListener('click', async () => {
    const ok = await confirmDialog('모든 송장·현장·인수증·위치 기록을 지웁니다.\n먼저 JSON 백업을 받아 두세요. 계속할까요?', { okText: '전부 지우기' });
    if (!ok) return;
    await resetAll({ keepCompany: true });
    toast('데이터를 초기화했습니다. (회사 정보는 유지)');
  });
}

function openDriverForm(driver = null) {
  const body = `
    <div class="stack">
      <div class="field"><label for="dName">기사 이름 <span class="muted">*</span></label><input class="input" id="dName" value="${esc(driver?.name || '')}" placeholder="예: 김철수" /></div>
      <div class="field"><label for="dPhone">전화번호</label><input class="input" id="dPhone" type="tel" inputmode="tel" value="${esc(driver?.phone || '')}" placeholder="010-0000-0000" /></div>
      <div class="field"><label for="dVehicle">차량번호</label><input class="input" id="dVehicle" value="${esc(driver?.vehicle || '')}" placeholder="예: 82가 1234" /></div>
    </div>`;
  const foot = document.createElement('button');
  foot.type = 'button';
  foot.className = 'btn btn-primary btn-block';
  foot.textContent = driver ? '저장' : '기사 추가';
  const sheet = openSheet({ title: driver ? '기사 수정' : '기사 추가', body, footer: foot });
  foot.addEventListener('click', () => {
    const name = sheet.wrap.querySelector('#dName').value.trim();
    if (!name) { toast('기사 이름을 입력해 주세요.', 'err'); return; }
    const payload = {
      name,
      phone: sheet.wrap.querySelector('#dPhone').value.trim(),
      vehicle: sheet.wrap.querySelector('#dVehicle').value.trim(),
    };
    if (driver) { updateDriver(driver.id, payload); toast('기사 정보를 저장했습니다.', 'ok'); }
    else { addDriver(payload); toast('기사를 추가했습니다.', 'ok'); }
    closeSheet(true);
  });
  setTimeout(() => sheet.wrap.querySelector('#dName').focus(), 80);
  return sheet;
}

function openClientForm(client = null) {
  const body = `
    <div class="stack">
      <div class="field"><label for="cName">거래처 · 담당자</label><input class="input" id="cName" value="${esc(client?.name || '')}" placeholder="예: 첨단건설 · 이소장" /></div>
      <div class="field"><label for="cPhone">연락처</label><input class="input" id="cPhone" type="tel" inputmode="tel" value="${esc(client?.phone || '')}" placeholder="010-0000-0000" /></div>
      <div class="field"><label for="cEmail">이메일 <span class="muted tiny">(사인 요청 보낼 주소)</span></label><input class="input" id="cEmail" type="email" inputmode="email" value="${esc(client?.email || '')}" placeholder="manager@company.co.kr" /></div>
    </div>`;
  const foot = document.createElement('button');
  foot.type = 'button';
  foot.className = 'btn btn-primary btn-block';
  foot.textContent = client ? '저장' : '거래처 추가';
  const sheet = openSheet({ title: client ? '거래처 수정' : '거래처 추가', body, footer: foot });
  foot.addEventListener('click', () => {
    const name = sheet.wrap.querySelector('#cName').value.trim();
    if (!name) { toast('거래처명을 입력해 주세요.', 'err'); return; }
    const payload = { name, phone: sheet.wrap.querySelector('#cPhone').value.trim(), email: sheet.wrap.querySelector('#cEmail').value.trim() };
    if (client) { updateClient(client.id, payload); toast('거래처를 저장했습니다.', 'ok'); }
    else { addClient(payload); toast('거래처를 추가했습니다.', 'ok'); }
    closeSheet(true);
  });
  setTimeout(() => sheet.wrap.querySelector('#cName').focus(), 80);
  return sheet;
}
