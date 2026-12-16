/* 공용 UI 조각 — 상태 배지, 기사 표기, 사인 링크/공유 */
import { STATUS, updateInvoice } from './store.js';
import { esc, icon, copyText, toast, openSheet, closeSheet, won } from './utils.js';

export function statusBadge(status) {
  const meta = STATUS[status] || STATUS.sent;
  return `<span class="badge ${meta.cls}"><i class="dot"></i>${meta.label}</span>`;
}

export function driverText(driver) {
  if (!driver || (!driver.name && !driver.phone && !driver.vehicle)) return '-';
  return [driver.name, driver.phone, driver.vehicle].filter(Boolean).join(' · ');
}

export function driverChips(driver) {
  if (!driver) return '';
  const chips = [];
  if (driver.name) chips.push(`<span class="chip">${icon('user')}${esc(driver.name)}</span>`);
  if (driver.phone) chips.push(`<span class="chip">${icon('phone')}${esc(driver.phone)}</span>`);
  if (driver.vehicle) chips.push(`<span class="chip">${icon('truck')}${esc(driver.vehicle)}</span>`);
  return chips.join('');
}

export function signUrl(inv) {
  const base = `${location.origin}${location.pathname}`;
  return `${base}?sign=${encodeURIComponent(inv.id)}&code=${encodeURIComponent(inv.signCode)}`;
}

export function signMessage(inv, url = signUrl(inv)) {
  const company = inv.sender?.company || '';
  const recipient = inv.recipient?.name || '';
  const items = (inv.items || []).map((it) => `${it.name} ${it.qty != null ? it.qty : ''}`.trim()).filter(Boolean).join(', ');
  const lines = [`[전자송장 인수 확인]${recipient ? ` ${recipient}님,` : ''} ${company ? `${company}에서 ` : ''}송장을 보냈습니다.`];
  if (inv.siteName) lines.push(`· 현장: ${inv.siteName}`);
  lines.push(`· 송장번호: ${inv.no}`);
  if (items) lines.push(`· 품목: ${items}`);
  lines.push(`· 합계: ${won(inv.total)}`);
  const driverLine = [inv.driver?.name, inv.driver?.vehicle].filter(Boolean).join(' / ');
  if (driverLine) lines.push(`· 운송기사: ${driverLine}${inv.driver?.phone ? ` (${inv.driver.phone})` : ''}`);
  lines.push('');
  lines.push('아래 링크에서 내역과 사진을 확인하고 손가락으로 사인해 주세요.');
  lines.push(url);
  lines.push(`사인 코드: ${inv.signCode}`);
  return lines.join('\n');
}

export function emailSubject(inv) {
  return `[전자송장] ${inv.no} · ${inv.siteName || '납품'} 인수 확인 요청`;
}

export function emailBody(inv, url = signUrl(inv)) {
  const company = inv.sender?.company || '';
  const manager = inv.sender?.manager || '';
  const recipient = inv.recipient?.name || '';
  const itemLines = (inv.items || [])
    .filter((it) => it && it.name)
    .map((it) => `  - ${it.name} ${it.qty}개 × ${won(it.unitPrice)} = ${won(it.qty * it.unitPrice)}`);
  const lines = [];
  lines.push(recipient ? `안녕하세요, ${recipient}님.` : '안녕하세요.');
  if (company) lines.push(`${company}${manager ? ` ${manager}` : ''}입니다.`);
  lines.push('');
  lines.push(inv.siteName ? `${inv.siteName} 납품 건 전자송장을 보내드립니다.` : '납품 건 전자송장을 보내드립니다.');
  lines.push('아래 링크에서 송장 사진과 내역을 확인하신 뒤 손가락으로 서명해 주세요.');
  lines.push('');
  lines.push(`· 송장번호: ${inv.no}`);
  if (inv.siteName || inv.siteAddress) {
    lines.push(`· 현장: ${[inv.siteName, inv.siteAddress ? `(${inv.siteAddress})` : ''].filter(Boolean).join(' ')}`);
  }
  if (itemLines.length) {
    lines.push('· 품목:');
    lines.push(...itemLines);
  }
  lines.push(`· 합계: ${won(inv.total)}`);
  const driver = [inv.driver?.name, inv.driver?.phone ? `☎ ${inv.driver.phone}` : '', inv.driver?.vehicle ? `차량 ${inv.driver.vehicle}` : ''].filter(Boolean).join(' / ');
  if (driver) lines.push(`· 운송기사: ${driver}`);
  lines.push('');
  lines.push(`사인 링크: ${url}`);
  lines.push(`사인 코드: ${inv.signCode}`);
  lines.push('');
  lines.push('감사합니다.');
  const signOff = [company, manager, inv.sender?.phone].filter(Boolean).join(' · ');
  if (signOff) lines.push(signOff);
  return lines.join('\n');
}

export function buildMailto(inv, email) {
  const subject = emailSubject(inv);
  const body = emailBody(inv);
  return `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || '').trim());
}

/** 이메일 발송 중심 전달 시트 — 문자는 카드·상세의 [문자 보내기] 버튼으로 보냅니다. */
export function openSendSheet(inv) {
  const url = signUrl(inv);
  const subject = emailSubject(inv);
  const bodyText = emailBody(inv, url);
  const body = `
    <div class="stack">
      <div class="note-box">
        <strong>도착지 이메일로 보내기</strong><br />
        송장 내역·품목·합계·기사 정보와 <strong>실제 사인 링크</strong>가 메일 본문에 그대로 들어갑니다.
      </div>
      <div class="field">
        <label for="sendEmail">받는 사람 이메일</label>
        <input class="input" id="sendEmail" type="email" inputmode="email" autocomplete="email" value="${esc(inv.recipient?.email || '')}" placeholder="예: manager@company.co.kr" />
        <span class="hint">보내면 이 주소를 송장 수취인 정보에 저장합니다.</span>
      </div>
      <div class="field">
        <label for="sendSubject">제목</label>
        <input class="input" id="sendSubject" readonly value="${esc(subject)}" />
      </div>
      <div class="field">
        <label for="sendBody">메일 본문</label>
        <textarea class="textarea" id="sendBody" rows="10" readonly>${esc(bodyText)}</textarea>
      </div>
      <div class="field">
        <label>사인 링크</label>
        <div class="linkbox">
          <input class="input" id="sendLink" readonly value="${esc(url)}" />
          <button class="btn btn-sm" type="button" data-copy="link">${icon('copy')}복사</button>
        </div>
      </div>
      <div class="row wrap">
        <button class="btn btn-sm" type="button" data-copy="mail">${icon('copy')}메일 내용 복사</button>
        <a class="btn btn-sm" href="${esc(url)}" target="_blank" rel="noopener">${icon('right')}사인 화면 미리보기</a>
      </div>
      <div class="note-box tiny">메일 앱이 자동으로 열리지 않는 환경(PC 웹메일 등)에서는 <strong>메일 내용 복사</strong>로 제목·본문을 복사해 Gmail·네이버 메일에 붙여넣으면 됩니다. 휴대폰 문자로 보내려면 송장 카드·상세의 <strong>문자</strong> 버튼을 누르세요.</div>
    </div>`;
  const foot = document.createElement('div');
  foot.className = 'row';
  foot.style.width = '100%';
  foot.innerHTML = `<button class="btn btn-primary btn-lg grow" type="button" data-send>${icon('share')}이메일로 보내기</button>`;
  const sheet = openSheet({ title: `${inv.no} 이메일 전송`, body, footer: foot });

  const emailInput = sheet.wrap.querySelector('#sendEmail');
  const sendBtn = foot.querySelector('[data-send]');
  const send = () => {
    const email = emailInput.value.trim();
    if (!isValidEmail(email)) {
      toast('받는 사람 이메일 주소를 확인해 주세요.', 'err');
      emailInput.focus();
      return;
    }
    if (email !== (inv.recipient?.email || '')) {
      updateInvoice(inv.id, { recipient: { ...(inv.recipient || {}), email } });
    }
    const a = document.createElement('a');
    a.href = buildMailto(inv, email);
    a.target = '_blank';
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast('메일 앱을 엽니다. 본문이 자동으로 채워집니다.', 'ok');
  };
  sendBtn.addEventListener('click', send);
  emailInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });

  sheet.wrap.querySelector('[data-copy="link"]').addEventListener('click', async () => {
    const ok = await copyText(url);
    toast(ok ? '사인 링크를 복사했습니다.' : '복사 실패 — 주소를 직접 선택해 주세요.', ok ? 'ok' : 'err');
  });
  sheet.wrap.querySelector('[data-copy="mail"]').addEventListener('click', async () => {
    const text = `제목: ${subject}\n\n${bodyText}`;
    const ok = await copyText(text);
    toast(ok ? '제목·본문을 복사했습니다. 메일에 붙여넣으세요.' : '복사 실패 — 본문을 직접 선택해 주세요.', ok ? 'ok' : 'err');
  });
  setTimeout(() => { if (!inv.recipient?.email) emailInput.focus(); }, 100);
  return sheet;
}

export async function copySignLink(inv) {
  const url = signUrl(inv);
  const ok = await copyText(url);
  toast(ok ? '사인 링크를 복사했습니다.' : '복사에 실패했습니다. 링크를 길게 눌러 복사해 주세요.', ok ? 'ok' : 'err');
  return ok;
}

/* ---------- 무료 문자 보내기 ---------- */
export function smsMessage(inv, url = signUrl(inv)) {
  const company = inv.sender?.company || '';
  return `${company ? `[${company}] ` : ''}${inv.siteName || '현장'} 전자송장(${inv.no})이 도착했습니다.\n아래 링크에서 확인 후 서명해 주세요.\n${url}`;
}

export function smsDigits(inv) {
  return String(inv.recipient?.phone || '').replace(/[^0-9+]/g, '');
}

export function smsHref(inv, url = signUrl(inv)) {
  return `sms:${smsDigits(inv)}?body=${encodeURIComponent(smsMessage(inv, url))}`;
}

/** [문자 보내기] — 문자 앱을 sms: 링크로 열고, 같은 내용을 클립보드에도 복사한다 */
export async function sendSms(inv) {
  const url = signUrl(inv);
  const msg = smsMessage(inv, url);
  const digits = smsDigits(inv);
  const copied = await copyText(msg);
  if (!digits) toast('받는 사람 연락처가 없습니다. 번호만 입력하면 바로 보낼 수 있습니다.', 'err');
  else if (copied) toast('문자 앱을 엽니다. 문자 내용도 복사해 두었습니다.', 'ok');
  else toast('문자 앱을 엽니다. 복사에 실패했으니 내용을 길게 눌러 복사해 주세요.');
  const a = document.createElement('a');
  a.href = smsHref(inv, url);
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  return { copied, digits };
}

export function openShareSheet(inv) {
  return openSendSheet(inv);
}

export function openSignCodeSheet({ onFound }) {
  const body = `
    <div class="stack">
      <div class="note-box">도착지에게서 <strong>사인 코드</strong>(예: <code>SIGN-7K2M</code>)를 받았다면 여기에 넣어 사인 화면을 열 수 있습니다.</div>
      <div class="field">
        <label for="codeInput">사인 코드</label>
        <input class="input" id="codeInput" placeholder="SIGN-" autocapitalize="characters" autocomplete="off" />
      </div>
    </div>`;
  const foot = document.createElement('button');
  foot.className = 'btn btn-primary btn-block';
  foot.type = 'button';
  foot.dataset.go = '';
  foot.innerHTML = '사인 화면 열기';
  const sheet = openSheet({ title: '사인 코드로 열기', body, footer: foot });
  const input = sheet.wrap.querySelector('#codeInput');
  const submit = () => {
    const code = input.value.trim();
    if (!code) { toast('사인 코드를 입력해 주세요.', 'err'); input.focus(); return; }
    closeSheet();
    onFound(code);
  };
  foot.addEventListener('click', submit);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  setTimeout(() => input.focus(), 80);
  return sheet;
}
