/* 앱 셸 · 라우터 · 부트 */
import { $, esc, icon, toast, setupPhotoZoom } from './utils.js';
import { APP_VERSION, API_MODE } from './config.js';
import { initStore, store } from './store.js';
import { renderInvoices } from './views/invoices.js';
import { renderSites } from './views/sites.js';
import { renderLocation } from './views/location.js';
import { renderReceipts } from './views/receipts.js';
import { renderSettings } from './views/settings.js';
import { renderSign } from './views/sign.js';
import { renderPrint } from './views/print.js';
import { setupInstallPrompt, hideBanner } from './install.js';

const TABS = [
  { key: 'invoices', label: '송장', icon: 'truck', render: renderInvoices },
  { key: 'sites', label: '현장', icon: 'building', render: renderSites },
  { key: 'location', label: '위치', icon: 'crosshair', render: renderLocation },
  { key: 'receipts', label: '인수증', icon: 'file', render: renderReceipts },
  { key: 'settings', label: '설정', icon: 'settings', render: renderSettings },
];

function tabButton(tab) {
  return `<a class="tab" href="#/${tab.key}" data-tab="${tab.key}">
    ${icon(tab.icon)}<span>${tab.label}</span>
  </a>`;
}

function shellHTML() {
  return `
  <div class="shell">
    <aside class="sidebar">
      <div class="sidebar-brand">
        <div class="brand-mark">${icon('truck')}</div>
        <div><strong>전자송장</strong><span>인수증 · 현장관리</span></div>
      </div>
      ${TABS.map(tabButton).join('')}
      <div class="sidebar-foot">v${APP_VERSION} · ${API_MODE === 'remote' ? '클라우드 동기화' : '이 브라우저에 저장'}<br />${store.adapter.label}</div>
    </aside>
    <div class="main">
      <header class="topbar">
        <div class="brand-mark">${icon('truck')}</div>
        <div class="grow">
          <div class="topbar-title" id="topTitle">송장</div>
          <div class="topbar-sub" id="topSub">전자송장 · 인수증</div>
        </div>
        <div class="topbar-company" id="topCompany"></div>
      </header>
      <div class="net-strip" id="netStrip">서버에 연결하지 못했습니다 · 이 기기에만 저장 중</div>
      <main id="view" class="view"></main>
      <nav class="tabbar">${TABS.map(tabButton).join('')}</nav>
    </div>
  </div>`;
}

function parseRoute() {
  const raw = location.hash.replace(/^#/, '') || '/invoices';
  const [path, query] = raw.split('?');
  const seg = path.split('/').filter(Boolean);
  return { seg, params: new URLSearchParams(query || '') };
}

let lastScroll = 0;

function updateChrome(activeKey) {
  document.querySelectorAll('.tab').forEach((el) => {
    if (el.dataset.tab === activeKey) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  });
  const tab = TABS.find((t) => t.key === activeKey) || TABS[0];
  const title = $('#topTitle');
  const sub = $('#topSub');
  const company = $('#topCompany');
  if (title) title.textContent = tab.label;
  if (sub) sub.textContent = tab.key === 'invoices' ? '전자송장 · 인수증' : (tab.key === 'sites' ? '현장별 멤버·송장' : tab.key === 'location' ? '기사 위치 공유' : tab.key === 'receipts' ? '서명 완료 인수증 보관함' : '회사·기사·데이터 관리');
  if (company) {
    const c = store.state.company;
    company.innerHTML = c?.name ? `<strong>${esc(c.name)}</strong>${esc(c.manager || '')}` : '<strong>회사 정보 미등록</strong>설정에서 입력';
  }
}

async function render() {
  const view = $('#view');
  if (!view) return;
  const { seg, params } = parseRoute();
  const key = TABS.some((t) => t.key === seg[0]) ? seg[0] : (seg[0] === 'print' ? 'receipts' : 'invoices');
  const tab = TABS.find((t) => t.key === key);
  updateChrome(key);
  const scroll = window.scrollY;
  view.innerHTML = '';
  try {
    if (seg[0] === 'print') {
      await renderPrint({ root: view, seg, params, navigate: (hash) => { window.location.hash = hash; } });
    } else {
      await tab.render({
        root: view,
        seg,
        params,
        navigate: (hash) => { window.location.hash = hash; },
        refresh: () => render(),
      });
    }
  } catch (err) {
    console.error(err);
    view.innerHTML = `<div class="card card-pad"><p class="small">화면을 그리는 중 문제가 생겼습니다: ${esc(err.message)}</p></div>`;
  }
  if (lastScroll > 0) window.scrollTo(0, scroll);
  lastScroll = 0;
}

function syncNetStrip() {
  document.documentElement.classList.toggle('is-offline', !!store.fallback);
}

function bootShell() {
  $('#app').innerHTML = shellHTML();
  syncNetStrip();
  window.addEventListener('store-mode', (e) => {
    syncNetStrip();
    if (e.detail && e.detail.remote) toast('서버에 다시 연결되었습니다. 이 기기 기록을 서버에 합쳤습니다.', 'ok');
  });
  window.addEventListener('hashchange', () => {
    lastScroll = 1;
    render();
  });
  store.subscribe(() => { render(); });
  window.addEventListener('store-error', (e) => toast(e.detail?.message || '저장에 실패했습니다.', 'err'));
  render();
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch((err) => {
      console.warn('[sw] 서비스 워커 등록 실패', err);
    });
  });
}

async function boot() {
  setupPhotoZoom();
  registerServiceWorker();

  // 사인 링크(?sign=) — 서버 모드에서는 전체 상태를 받지 않고 해당 송장만 받아온다
  const signParams = new URLSearchParams(location.search);
  if (signParams.get('sign') && API_MODE === 'remote') {
    hideBanner();
    window.addEventListener('store-error', (e) => toast(e.detail?.message || '저장에 실패했습니다.', 'err'));
    await renderSign({ root: $('#app'), params: signParams });
    return;
  }

  try {
    await initStore();
  } catch (err) {
    $('#app').innerHTML = `<div class="sign-wrap"><div class="error-box"><div class="ico">${icon('alert')}</div><h2>앱을 시작하지 못했습니다</h2><p>${esc(err.message)}<br />브라우저 저장 공간(시크릿 모드 여부)을 확인해 주세요.</p></div></div>`;
    return;
  }
  const params = new URLSearchParams(location.search);
  if (params.get('sign')) {
    hideBanner(); // 도착지 사인 화면에는 홈 화면 추가 배너를 띄우지 않음
    await renderSign({ root: $('#app'), params });
    window.addEventListener('store-error', (e) => toast(e.detail?.message || '저장에 실패했습니다.', 'err'));
    return;
  }
  const { seg } = parseRoute();
  bootShell();
  setupInstallPrompt();
}

boot();
