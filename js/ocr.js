/* 무료 기기 내 OCR — Tesseract.js(CDN)를 필요할 때만 불러와 브라우저에서 인식한다.
   사진은 외부 OCR 서버로 보내지 않는다. 언어 데이터는 CDN에서 내려받는다. */

const TESSERACT_SRC = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
let loadPromise = null;

function loadTesseract() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (loadPromise) return loadPromise;
  loadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = TESSERACT_SRC;
    script.async = true;
    script.onload = () => (window.Tesseract ? resolve(window.Tesseract) : reject(new Error('OCR 모듈을 불러오지 못했습니다.')));
    script.onerror = () => { loadPromise = null; reject(new Error('OCR 모듈을 불러오지 못했습니다. 인터넷 연결을 확인해 주세요.')); };
    document.head.appendChild(script);
  });
  return loadPromise;
}

const clean = (v) => String(v || '').replace(/\s+/g, ' ').trim();
const digits = (v) => Number(String(v || '').replace(/[^0-9.]/g, '')) || 0;

function cleanName(value) {
  return clean(value)
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '')
    .replace(/0\d{1,2}[- ]?\d{3,4}[- ]?\d{4}/g, '')
    .replace(/\d{2,3}\s?[가-힣]\s?\d{4}/g, '')
    .trim();
}

function labelled(text, labels) {
  for (const label of labels) {
    const re = new RegExp(`${label}\\s*[:：]?\\s*([^\\n|]{1,40})`);
    const m = text.match(re);
    if (m) {
      const value = clean(m[1]).replace(/^(이름|성명)\s*[:：]?\s*/, '');
      if (value && !/^(연락처|전화|이메일|주소)$/.test(value)) return value;
    }
  }
  return '';
}

function parseItems(lines) {
  const skip = /합계|총액|공급가액|부가세|세액|송장번호|거래명세|납품서|전화|연락처|이메일|차량|현장|주소|수취인|인수자|담당자|운송기사|기사|날짜|일자|품명|수량|단가|금액/;
  const items = [];
  lines.forEach((raw) => {
    const line = clean(raw);
    if (!line || skip.test(line)) return;
    const nums = line.match(/\d[\d,]*\.?\d*/g) || [];
    if (nums.length < 2) return;
    const name = clean(line.replace(/\d[\d,]*\.?\d*/g, ' ').replace(/[×xX*원개]/g, ' '));
    if (name.length < 2 || !/[가-힣A-Za-z]/.test(name)) return;
    const values = nums.map(digits).filter((n) => n > 0);
    if (values.length < 2) return;
    let qty = 0;
    let price = 0;
    if (values.length >= 3) {
      [qty, price] = values;
      const amount = values[values.length - 1];
      if (qty > 0 && amount > 0 && Math.abs(qty * price - amount) > Math.max(10, amount * 0.02) && amount % qty === 0) {
        price = amount / qty;
      }
    } else {
      [qty, price] = values;
      if (qty > 10000 && price <= 10000) [qty, price] = [price, qty];
    }
    if (qty > 0 && price > 0) items.push({ name, qty, price: Math.round(price) });
  });
  return items.slice(0, 20);
}

/** OCR 원문에서 등록 폼에 넣을 후보를 뽑는다. 확신이 없는 칸은 비워 수동 입력을 유도한다. */
export function parseOcrText(text) {
  const raw = String(text || '');
  const lines = raw.split(/\r?\n/).map(clean).filter(Boolean);
  const email = (raw.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/) || [''])[0];
  const phones = Array.from(new Set(raw.match(/0\d{1,2}[- ]?\d{3,4}[- ]?\d{4}/g) || []))
    .map((p) => p.replace(/ /g, '-'));
  const vehicle = clean((raw.match(/\d{2,3}\s?[가-힣]\s?\d{4}/) || [''])[0]).replace(/\s/g, ' ');
  return {
    siteName: cleanName(labelled(raw, ['현장명', '납품현장', '납품처', '현장'])),
    siteAddress: labelled(raw, ['현장 주소', '납품 주소', '주소']),
    recipientName: cleanName(labelled(raw, ['수취인', '인수자', '담당자', '도착지'])),
    recipientPhone: phones[0] || '',
    recipientEmail: email,
    driverName: cleanName(labelled(raw, ['운송기사', '배송기사', '기사 이름', '기사'])),
    driverPhone: phones[1] || '',
    driverVehicle: vehicle,
    items: parseItems(lines),
    memo: labelled(raw, ['특이사항', '전달 메모', '메모', '비고']),
  };
}

export async function recognizeInvoiceOnDevice(dataUrl, onProgress) {
  const Tesseract = await loadTesseract();
  const result = await Tesseract.recognize(dataUrl, 'kor+eng', {
    logger: (m) => {
      if (onProgress && m && m.status === 'recognizing text') onProgress(Math.round((m.progress || 0) * 100));
    },
  });
  return parseOcrText(result?.data?.text || '');
}
