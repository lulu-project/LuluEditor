// 인코딩 판별/보존, 줄바꿈 판별/복원
export const ENCODINGS = [
  { id: 'utf-8', label: 'UTF-8' },
  { id: 'utf-16le', label: 'UTF-16 LE' },
  { id: 'utf-16be', label: 'UTF-16 BE' },
  { id: 'euc-kr', label: 'EUC-KR (CP949)' }
];
export const EOLS = { LF: '\n', CRLF: '\r\n', CR: '\r' };

export function encodingLabel(enc, bom) {
  const e = ENCODINGS.find(x => x.id === enc);
  return (e ? e.label : enc) + (bom && enc === 'utf-8' ? ' BOM' : '');
}

export function decodeBytes(bytes, forced) {
  if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
  const b0 = bytes[0], b1 = bytes[1], b2 = bytes[2];
  if (forced) {
    let bom = false, start = 0;
    if (forced === 'utf-8' && b0 === 0xef && b1 === 0xbb && b2 === 0xbf) { bom = true; start = 3; }
    if (forced === 'utf-16le' && b0 === 0xff && b1 === 0xfe) { bom = true; start = 2; }
    if (forced === 'utf-16be' && b0 === 0xfe && b1 === 0xff) { bom = true; start = 2; }
    return { text: new TextDecoder(forced).decode(bytes.subarray(start)), encoding: forced, bom, lossy: false };
  }
  if (b0 === 0xef && b1 === 0xbb && b2 === 0xbf) return { text: new TextDecoder('utf-8').decode(bytes.subarray(3)), encoding: 'utf-8', bom: true };
  if (b0 === 0xff && b1 === 0xfe) return { text: new TextDecoder('utf-16le').decode(bytes.subarray(2)), encoding: 'utf-16le', bom: true };
  if (b0 === 0xfe && b1 === 0xff) return { text: new TextDecoder('utf-16be').decode(bytes.subarray(2)), encoding: 'utf-16be', bom: true };
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), encoding: 'utf-8', bom: false };
  } catch {}
  try {
    return { text: new TextDecoder('euc-kr', { fatal: true }).decode(bytes), encoding: 'euc-kr', bom: false };
  } catch {}
  // 둘 다 아니면 UTF-8로 읽되 깨진 글자가 있음을 알림
  return { text: new TextDecoder('utf-8').decode(bytes), encoding: 'utf-8', bom: false, lossy: true };
}

// 이진 파일 여부(널 문자 비율)
export function looksBinary(bytes) {
  const n = Math.min(bytes.length, 8000);
  if (bytes[0] === 0xff && bytes[1] === 0xfe || bytes[0] === 0xfe && bytes[1] === 0xff) return false;
  let zeros = 0;
  for (let i = 0; i < n; i++) if (bytes[i] === 0) zeros++;
  return zeros > 0;
}

export function detectEol(text) {
  let lf = 0, crlf = 0, cr = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 13) { if (text.charCodeAt(i + 1) === 10) { crlf++; i++; } else cr++; }
    else if (c === 10) lf++;
  }
  const kinds = [['LF', lf], ['CRLF', crlf], ['CR', cr]].filter(k => k[1] > 0);
  if (!kinds.length) return { eol: null, mixed: false, counts: { lf, crlf, cr } };
  kinds.sort((a, b) => b[1] - a[1]);
  return { eol: kinds[0][0], mixed: kinds.length > 1, counts: { lf, crlf, cr } };
}

export function toInternal(text) { return text.replace(/\r\n?/g, '\n'); }
export function toEol(text, eol) { return eol === 'LF' || !eol ? text : text.replace(/\n/g, EOLS[eol]); }

let eucMap = null;
function buildEucKrMap() {
  const map = new Map();
  const dec = new TextDecoder('euc-kr');
  const pair = new Uint8Array(2);
  for (let a = 0x81; a <= 0xfe; a++) {
    for (let b = 0x41; b <= 0xfe; b++) {
      pair[0] = a; pair[1] = b;
      const s = dec.decode(pair);
      if (s.length === 1 && s !== '\ufffd' && !map.has(s)) map.set(s, (a << 8) | b);
    }
  }
  return map;
}

// 내부 텍스트(\n) → 바이트. unencodable: 해당 인코딩으로 쓸 수 없는 글자 수
export function encodeText(text, { encoding = 'utf-8', bom = false, eol = 'LF' } = {}) {
  const t = toEol(text, eol);
  if (encoding === 'utf-8') {
    const body = new TextEncoder().encode(t);
    if (!bom) return { bytes: body, unencodable: 0 };
    const out = new Uint8Array(body.length + 3);
    out.set([0xef, 0xbb, 0xbf]); out.set(body, 3);
    return { bytes: out, unencodable: 0 };
  }
  if (encoding === 'utf-16le' || encoding === 'utf-16be') {
    const le = encoding === 'utf-16le';
    const off = bom ? 2 : 0;
    const out = new Uint8Array(off + t.length * 2);
    if (bom) { if (le) out.set([0xff, 0xfe]); else out.set([0xfe, 0xff]); }
    for (let i = 0; i < t.length; i++) {
      const c = t.charCodeAt(i);
      if (le) { out[off + i * 2] = c & 255; out[off + i * 2 + 1] = c >> 8; }
      else { out[off + i * 2] = c >> 8; out[off + i * 2 + 1] = c & 255; }
    }
    return { bytes: out, unencodable: 0 };
  }
  if (encoding === 'euc-kr') {
    if (!eucMap) eucMap = buildEucKrMap();
    const out = [];
    let bad = 0;
    for (const ch of t) {
      const c = ch.codePointAt(0);
      if (c < 0x80) { out.push(c); continue; }
      const v = eucMap.get(ch);
      if (v == null) { bad++; out.push(0x3f); continue; }
      out.push(v >> 8, v & 255);
    }
    return { bytes: Uint8Array.from(out), unencodable: bad };
  }
  throw new Error('지원하지 않는 인코딩: ' + encoding);
}

// EUC-KR로 쓸 수 없는 글자 목록(최대 n개)
export function unencodableChars(text, encoding, n = 10) {
  if (encoding !== 'euc-kr') return [];
  if (!eucMap) eucMap = buildEucKrMap();
  const bad = new Set();
  for (const ch of text) {
    if (ch.codePointAt(0) < 0x80 || eucMap.has(ch)) continue;
    bad.add(ch);
    if (bad.size >= n) break;
  }
  return [...bad];
}
