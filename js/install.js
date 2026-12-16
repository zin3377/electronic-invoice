/* 홈 화면 추가(PWA 설치) 안내 — 안드로이드/PC 크롬은 설치 팝업, iOS는 공유 버튼 가이드 */
import { icon, openSheet } from './utils.js';

const DISMISS_KEY = 'electronic-invoice.installDismissed.v1';
let deferredPrompt = null;
let bannerEl = null;

export function isStandalone() {
  const mq = (q) => !!(window.matchMedia && window.matchMedia(q).matches);
  return mq('(display-mode: standalone)') || mq('(display-mode: fullscreen)') || mq('(display-mode: minimal-ui)') || window.navigator.standalone === true;
}

const UA = navigator.userAgent || '';
const isIOS = () => /iPad|iPhone|iPod/.test(UA) || (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1);
const isSamsung = () => /SamsungBrowser/i.test(UA);
const isAndroid = () => /Android/i.test(UA);
const isSignScreen = () => !!new URLSearchParams(location.search).get('sign');

function isDismissed() {
  try { return localStorage.getItem(DISMISS_KEY) === '1'; } catch (err) { return false; }
}
function setDismissed() {
  try { localStorage.setItem(DISMISS_KEY, '1'); } catch (err) { /* noop */ }
}

/* 브라우저가 설치 팝업을 허용하면 바로 잡아 둔다 (배너 없이도 prompt 가능) */
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  deferredPrompt = event;
  if (!isStandalone() && !isDismissed()) showBanner();
});

window.addEventListener('appinstalled', () => {
  deferredPrompt = null;
  setDismissed();
  hideBanner();
});

function bannerHTML() {
  return `
    <div class="install-banner" role="region" aria-label="홈 화면 추가 안내">
      <div class="ib-icon" aria-hidden="true">📱</div>
      <button class="ib-main" type="button" id="ibInstall">
        <strong>홈 화면에 앱 추가</strong>
        <span>한 번 추가하면 아이콘으로 바로 열립니다</span>
      </button>
      <button class="ib-close" type="button" id="ibClose" aria-label="설치 안내 닫기">${icon('x')}</button>
    </div>`;
}

export function showBanner() {
  if (bannerEl || isStandalone() || isDismissed()) return;
  if (isSignScreen() || document.body.querySelector('.sign-wrap')) return; // 사인(도착지) 화면에서는 띄우지 않음
  const wrap = document.createElement('div');
  wrap.innerHTML = bannerHTML();
  bannerEl = wrap.firstElementChild;
  document.body.appendChild(bannerEl);
  requestAnimationFrame(() => bannerEl && bannerEl.classList.add('show'));

  bannerEl.querySelector('#ibInstall').addEventListener('click', onInstallClick);
  bannerEl.querySelector('#ibClose').addEventListener('click', () => {
    setDismissed();
    hideBanner();
  });
}

export function hideBanner() {
  if (!bannerEl) return;
  const el = bannerEl;
  bannerEl = null;
  el.classList.remove('show');
  setTimeout(() => el.remove(), 220);
}

async function onInstallClick() {
  if (deferredPrompt) {
    const prompt = deferredPrompt;
    deferredPrompt = null;
    try {
      await prompt.prompt();
      const choice = prompt.userChoice ? await prompt.userChoice : null;
      if (choice && choice.outcome === 'accepted') {
        hideBanner();
        return;
      }
    } catch (err) {
      console.warn('[install] prompt 실패', err);
    }
  }
  showGuide();
}

function guideBody() {
  const step = (n, text) => `<li><span class="step-no">${n}</span><span>${text}</span></li>`;
  if (isIOS()) {
    return `
      <p class="small">Safari 하단의 <strong>공유 버튼</strong>으로 홈 화면에 추가할 수 있습니다.</p>
      <ol class="install-steps">
        ${step(1, '하단 가운데 <strong>공유</strong> 버튼(□↑)을 누릅니다.')}
        ${step(2, '목록을 내려 <strong>홈 화면에 추가</strong>를 선택합니다.')}
        ${step(3, '오른쪽 위 <strong>추가</strong>를 누르면 끝입니다.')}
      </ol>
      <div class="note-box tiny">iOS는 사파리에서만 홈 화면 추가가 됩니다. 크롬·네이버 앱에서는 사파리로 열어 주세요.</div>`;
  }
  if (isSamsung()) {
    return `
      <p class="small">삼성 인터넷 메뉴에서 홈 화면에 추가할 수 있습니다.</p>
      <ol class="install-steps">
        ${step(1, '오른쪽 아래 <strong>≡ 메뉴</strong>를 누릅니다.')}
        ${step(2, '<strong>페이지 추가</strong> → <strong>홈 화면</strong>을 선택합니다.')}
        ${step(3, '<strong>추가</strong>를 누르면 끝입니다.')}
      </ol>`;
  }
  if (isAndroid()) {
    return `
      <p class="small">크롬 메뉴에서 홈 화면에 추가할 수 있습니다.</p>
      <ol class="install-steps">
        ${step(1, '주소창 오른쪽 <strong>⋮ 메뉴</strong>를 누릅니다.')}
        ${step(2, '<strong>홈 화면에 추가</strong>(또는 <strong>앱 설치</strong>)를 선택합니다.')}
        ${step(3, '<strong>추가</strong>를 누르면 끝입니다.')}
      </ol>`;
  }
  return `
    <p class="small">브라우저 메뉴에서 앱으로 설치할 수 있습니다.</p>
    <ol class="install-steps">
      ${step(1, '주소창 오른쪽의 <strong>설치 아이콘</strong>을 누르거나 <strong>⋮ 메뉴</strong>를 엽니다.')}
      ${step(2, '<strong>앱 설치</strong>(또는 <strong>홈 화면에 추가</strong>)를 선택합니다.')}
      ${step(3, '설치를 누르면 바탕화면 아이콘으로 열립니다.')}
    </ol>`;
}

export function showGuide() {
  const sheet = openSheet({
    title: '📱 홈 화면에 앱 추가',
    body: `
      <div class="install-guide">
        <div class="ib-hero">${icon('truck')}</div>
        ${guideBody()}
        <div class="note-box tiny">추가한 앱은 주소창 없이 전체 화면으로 열리고, 전자송장·인수증 화면이 그대로 유지됩니다.</div>
      </div>`,
    footer: `<button class="btn btn-primary" type="button" data-close-guide>확인</button>`,
  });
  document.querySelector('[data-close-guide]')?.addEventListener('click', () => sheet.close());
}

/** 앱 셸 부팅 후 호출 — 사인 화면에서는 배너를 띄우지 않는다 */
export function setupInstallPrompt() {
  if (isSignScreen()) return;
  if (isStandalone() || isDismissed()) return;
  showBanner();
}
