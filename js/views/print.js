/* 인수증 인쇄 / PDF — 화면에서도 확인 가능한 A4 시트 */
import { store, findInvoice } from '../store.js';
import { esc, icon, won, num, fmtDate, fmtDateTime } from '../utils.js';
import { driverText } from '../ui.js';

export async function renderPrint(ctx) {
  const { root, seg, params } = ctx;
  let list = [];
  if (seg[1] === 'all') {
    const ids = (params.get('ids') || '').split(',').filter(Boolean);
    list = ids.map((id) => findInvoice(id)).filter(Boolean);
  } else if (seg[1]) {
    const inv = findInvoice(seg[1]);
    if (inv) list = [inv];
  }
  if (!list.length) {
    root.innerHTML = `<div class="empty"><div class="ico">${icon('file')}</div><h3>인수증을 찾을 수 없습니다</h3><p>인수증 목록에서 다시 선택해 주세요.</p><p style="margin-top:12px"><a class="btn" href="#/receipts">인수증 목록</a></p></div>`;
    return;
  }

  root.innerHTML = `
    <div class="print-wrap">
      <div class="print-toolbar">
        <a class="btn btn-sm" href="#/receipts">${icon('left')}인수증 목록</a>
        <div class="grow"></div>
        <span class="tiny muted">${list.length}건 · A4 기준</span>
        <button class="btn btn-primary btn-sm" type="button" id="doPrint">${icon('printer')}인쇄 / PDF 저장</button>
      </div>
      ${list.map(sheetHTML).join('')}
      <div class="note-box tiny" style="margin-top:14px">
        인쇄 대화상자에서 대상을 <strong>PDF로 저장</strong>으로 고르면 그대로 PDF 인수증이 됩니다.
        모바일에서는 공유 → 인쇄를 이용하세요.
      </div>
    </div>
  `;
  root.querySelector('#doPrint').addEventListener('click', () => window.print());
}

function sheetHTML(inv) {
  const items = (inv.items || []).map((it, idx) => `<tr>
      <td style="text-align:center">${idx + 1}</td>
      <td>${esc(it.name)}</td>
      <td style="text-align:right">${num(it.qty)}</td>
      <td style="text-align:right">${num(it.unitPrice)}</td>
      <td style="text-align:right">${num(it.qty * it.unitPrice)}</td>
    </tr>`).join('');
  const photo = inv.photo?.dataUrl
    ? `<img src="${inv.photo.dataUrl}" alt="송장 원본 사진" />`
    : `<div class="muted tiny" style="padding:30px 0">송장 사진 없음</div>`;
  const sig = inv.signature
    ? `<img src="${inv.signature}" alt="도착지 서명" />`
    : `<div class="muted tiny">서명 없음</div>`;

  return `<div class="print-sheet">
    <h1>인 수 증</h1>
    <div class="ps-sub">DELIVERY RECEIPT · ${esc(inv.no)}</div>

    <div class="ps-meta">
      <div><span class="k">송장번호</span><span>${esc(inv.no)}</span></div>
      <div><span class="k">발행일</span><span>${esc(fmtDate(inv.signedAt || inv.createdAt))}</span></div>
      <div><span class="k">발송처</span><span>${esc(inv.sender?.company || '-')}${inv.sender?.manager ? ` (${esc(inv.sender.manager)})` : ''}</span></div>
      <div><span class="k">연락처</span><span>${esc(inv.sender?.phone || '-')}</span></div>
      <div><span class="k">현장</span><span>${esc(inv.siteName || '-')}</span></div>
      <div><span class="k">주소</span><span>${esc(inv.siteAddress || '-')}</span></div>
      <div><span class="k">수취인</span><span>${esc(inv.signerName || inv.recipient?.name || '-')}</span></div>
      <div><span class="k">이메일</span><span>${esc(inv.recipient?.email || '-')}</span></div>
      <div><span class="k">연락처</span><span>${esc(inv.recipient?.phone || '-')}</span></div>
      <div><span class="k">운송기사</span><span>${esc(inv.driver?.name || '-')}</span></div>
      <div><span class="k">기사 연락처</span><span>${esc(inv.driver?.phone || '-')}</span></div>
      <div><span class="k">차량번호</span><span>${esc(inv.driver?.vehicle || '-')}</span></div>
      <div><span class="k">서명일시</span><span>${esc(fmtDateTime(inv.signedAt))}</span></div>
    </div>

    <table>
      <thead><tr>
        <th style="width:34px">No</th><th>품명</th>
        <th style="width:66px;text-align:right">수량</th>
        <th style="width:86px;text-align:right">단가</th>
        <th style="width:96px;text-align:right">금액</th>
      </tr></thead>
      <tbody>${items || '<tr><td colspan="5" style="text-align:center">품목 없음</td></tr>'}</tbody>
    </table>
    <div class="ps-total">합계 금액 : ${won(inv.total)}</div>

    ${inv.signMemo ? `<div class="ps-memo"><strong>특이사항</strong> · ${esc(inv.signMemo)}</div>` : ''}

    <div class="ps-photos">
      <div class="ps-photo">${photo}<div class="cap">송장 원본 사진</div></div>
      <div class="ps-photo">${sig}<div class="cap">도착지 서명 (${esc(fmtDateTime(inv.signedAt))})</div></div>
    </div>

    <div class="ps-sign">
      <div>
        <div class="tiny muted" style="margin-bottom:4px">운송기사 (인)</div>
        <div class="ps-signbox"><span class="small">${esc(inv.driver?.name || '')}</span></div>
      </div>
      <div>
        <div class="tiny muted" style="margin-bottom:4px">인수자 (서명)</div>
        <div class="ps-signbox">${inv.signature ? `<img src="${inv.signature}" alt="인수자 서명" />` : ''}</div>
      </div>
    </div>

    <div class="ps-foot">
      위 물품을 정상적으로 인수하였음을 확인합니다.<br />
      본 인수증은 전자송장·인수증 앱에서 ${esc(fmtDateTime(inv.createdAt))} 발행되었습니다. · 사인코드 ${esc(inv.signCode)}
    </div>
  </div>`;
}
