// 루루에디터 텍스트 도구 — 문자열(\n 줄바꿈) → 문자열
const isBlank = (l) => /^[ \t\u3000]*$/.test(l);
const collator = (() => { try { return new Intl.Collator('ko', { numeric: true, sensitivity: 'base' }); } catch { return null; } })();

export function sortLines(text, desc = false) {
  const lines = text.split('\n');
  lines.sort((a, b) => collator ? collator.compare(a, b) : (a < b ? -1 : a > b ? 1 : 0));
  if (desc) lines.reverse();
  return lines.join('\n');
}

export function uniqueLines(text) {
  const seen = new Set();
  return text.split('\n').filter(l => (seen.has(l) ? false : (seen.add(l), true))).join('\n');
}

export function removeEmptyLines(text) {
  return text.split('\n').filter(l => !isBlank(l)).join('\n');
}

// 빈 줄이 2개 이상 이어지면 1개로
export function collapseBlankLines(text) {
  const out = [];
  let blankRun = 0;
  for (const l of text.split('\n')) {
    if (isBlank(l)) { blankRun++; if (blankRun === 1) out.push(''); }
    else { blankRun = 0; out.push(l); }
  }
  return out.join('\n');
}

export function trimTrailing(text) {
  return text.split('\n').map(l => l.replace(/[ \t\u3000]+$/, '')).join('\n');
}

export function trimBoth(text) {
  return text.split('\n').map(l => l.replace(/^[ \t\u3000]+|[ \t\u3000]+$/g, '')).join('\n');
}

// 줄 안의 연속 공백을 하나로(줄 앞 들여쓰기는 유지)
export function collapseSpaces(text) {
  return text.split('\n').map(l => {
    const m = l.match(/^[ \t]*/)[0];
    return m + l.slice(m.length).replace(/[ \u3000]{2,}/g, ' ');
  }).join('\n');
}

export function tabsToSpaces(text, size = 4) {
  return text.split('\n').map(l => {
    let out = '';
    for (const ch of l) {
      if (ch === '\t') { const n = size - (out.length % size); out += ' '.repeat(n); }
      else out += ch;
    }
    return out;
  }).join('\n');
}

// 줄 앞 들여쓰기의 공백만 탭으로 바꾼다(본문 속 공백은 건드리지 않음)
export function spacesToTabs(text, size = 4) {
  return text.split('\n').map(l => {
    const lead = l.match(/^[ \t]*/)[0];
    let col = 0;
    for (const ch of lead) col = ch === '\t' ? col + size - (col % size) : col + 1;
    return '\t'.repeat(Math.floor(col / size)) + ' '.repeat(col % size) + l.slice(lead.length);
  }).join('\n');
}

// 두 조각을 이어 붙일 때의 연결 문자
function joinPair(a, b) {
  if (!a) return b;
  if (!b) return a;
  // 영문 하이픈 줄넘김: "infor-" + "mation"
  if (/[A-Za-z]-$/.test(a) && /^[a-z]/.test(b)) return a.slice(0, -1) + b;
  return a + ' ' + b;
}

// 여러 줄을 한 줄로
export function joinLines(text) {
  return text.split('\n').map(l => l.trim()).filter(l => l !== '').reduce(joinPair, '');
}

// 문단(빈 줄로 구분) 안의 줄바꿈만 연결, 문단 구분은 유지
export function joinParagraphLines(text) {
  const out = [];
  let buf = null;
  for (const l of text.split('\n')) {
    if (isBlank(l)) { if (buf !== null) { out.push(buf); buf = null; } out.push(''); }
    else buf = buf === null ? l.replace(/[ \t]+$/, '') : joinPair(buf, l.trim());
  }
  if (buf !== null) out.push(buf);
  return out.join('\n');
}

// PDF·웹 복사문 정리: 빈 줄은 문단 구분으로 유지하고,
// 문장 끝(. ? ! 。 : 다 요 함 됨 등으로 끝나는 줄)이 아닌 줄바꿈만 연결
const SENT_END = /([.?!。…:;」』”"')\]]|다|요|함|됨|임|음)\s*$/;
const LIST_START = /^\s*([-*•·▪◦○●■□※]|\d+[.)]|[①-⑳]|[가-하][.)]|\(\d+\)|#{1,6}\s)/;
export function unwrapCopiedText(text) {
  const lines = text.split('\n');
  const out = [];
  let buf = null;
  for (const raw of lines) {
    const l = raw.replace(/[ \t\u3000]+$/, '');
    if (isBlank(l)) { if (buf !== null) { out.push(buf); buf = null; } out.push(''); continue; }
    if (buf === null) { buf = l; continue; }
    if (SENT_END.test(buf) || LIST_START.test(l)) { out.push(buf); buf = l; }
    else buf = joinPair(buf, l.trim());
  }
  if (buf !== null) out.push(buf);
  return collapseBlankLines(out.join('\n'));
}

// 통계
export function textStats(text) {
  let chars = 0, nonSpace = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c >= 0xdc00 && c <= 0xdfff) continue; // 서로게이트 뒷부분
    if (c === 10) continue; // 줄바꿈 제외
    chars++;
    if (!(c === 32 || c === 9 || c === 0x3000 || c === 0xa0 || c === 13)) nonSpace++;
  }
  const words = (text.match(/[^\s\u3000]+/g) || []).length;
  const lines = text === '' ? 1 : text.split('\n').length;
  let paragraphs = 0, inPara = false;
  for (const l of text.split('\n')) {
    if (isBlank(l)) inPara = false;
    else if (!inPara) { paragraphs++; inPara = true; }
  }
  return { chars, nonSpace, words, lines, paragraphs };
}

// 문단 블록 목록: [{start, end}] (줄 번호 1부터, 빈 줄이 아닌 연속 줄)
export function paragraphBlocks(lineTexts) {
  const blocks = [];
  let start = -1;
  lineTexts.forEach((l, i) => {
    if (isBlank(l)) { if (start >= 0) { blocks.push({ start: start + 1, end: i }); start = -1; } }
    else if (start < 0) start = i;
  });
  if (start >= 0) blocks.push({ start: start + 1, end: lineTexts.length });
  return blocks;
}

export { isBlank };

// ---------- 마크다운 기호 지우기(일반 글로 옮기기용) ----------
// 제목 #, 굵게·기울임·취소선, 인라인 코드, 코드 블록 울타리, 링크·그림 문법, 인용 >, 구분선,
// 표(세로줄 → 탭), HTML 태그, 역슬래시 이스케이프를 지우고 마지막에 빈 줄도 없앤다.
const COLOR_TAGS = /<\/?(파랑|빨강|초록|주황|보라|회색|형광|밑줄)>/g;
export function stripMarkdown(text, { removeBlank = true } = {}) {
  text = String(text).replace(COLOR_TAGS, '');
  const lines = text.split('\n');
  const out = [];
  let fence = null;
  const TABLE_SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/;
  for (let i = 0; i < lines.length; i++) {
    let l = lines[i];
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(l);
    if (f) { if (!fence) fence = f[1][0]; else if (f[1][0] === fence) fence = null; continue; } // 울타리 줄은 빼고 안의 코드는 그대로
    if (fence) { out.push(l); continue; }
    // 이스케이프된 글자(\* 등)는 잠시 숨겨 두었다가 마지막에 글자 그대로 되돌림
    l = l.replace(/\\([\\`*_{}\[\]()#+\-.!|>~])/g, (m, c) => '\u0001' + c.charCodeAt(0) + '\u0002');
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(l)) continue;                 // 구분선 --- *** ___
    if (/^\s{0,3}(=+|-+)\s*$/.test(l) && out.length && out[out.length - 1].trim()) continue; // 제목 밑줄(=== / ---)
    if (/^\s{0,3}\[[^\]]+\]:\s*\S+/.test(l)) continue;                      // 참조 링크 정의 [id]: url
    if (TABLE_SEP.test(l)) continue;                                          // 표 구분 줄
    l = l.replace(/^(\s{0,3}>\s?)+/, '');                                     // 인용
    l = l.replace(/^(\s{0,3})#{1,6}(?=\s|[^#\s])\s*/, '$1').replace(/\s+#+\s*$/, ''); // 제목 #
    l = l.replace(/^(\s*)[*+](\s+)/, '$1-$2');                                // * + 목록 기호 → -
    l = l.replace(/^(\s*[-*+]\s+)\[ \]\s+/, '$1☐ ').replace(/^(\s*[-*+]\s+)\[[xX]\]\s+/, '$1☑ ');
    if (/^\s*\|.*\|\s*$/.test(l)) {                                          // 표 행 → 탭으로 나눈 줄
      l = l.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map(c => c.trim()).join('\t');
    }
    // 인라인: 코드 → 그림 → 링크 → 강조
    l = l.replace(/`([^`\n]+)`/g, '$1');
    l = l.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1');
    l = l.replace(/\[([^\]]+)\]\((?:[^()]|\([^)]*\))*\)/g, '$1');
    l = l.replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1');
    l = l.replace(/<((?:https?|mailto):[^>\s]+)>/g, '$1');
    l = l.replace(/<br\s*\/?>/gi, '\n').replace(/<\/?(?:b|strong|i|em|u|s|del|ins|mark|sup|sub|span|div|p|font|small|big|code|kbd)\b[^>]*>/gi, '');
    for (let k = 0; k < 3; k++) {
      l = l.replace(/(\*\*\*|___)(?=\S)([\s\S]*?\S)\1/g, '$2')
        .replace(/(\*\*|__)(?=\S)([\s\S]*?\S)\1/g, '$2')
        .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '$1')
        .replace(/(^|[^*\w])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![*\w])/g, '$1$2')
        .replace(/(^|[^_\w])_(?=[^\s_])([^_\n]*?[^\s_])_(?![_\w])/g, '$1$2');
    }
    l = l.replace(/\u0001(\d+)\u0002/g, (m, n) => String.fromCharCode(+n));          // 이스케이프 되돌리기
    out.push(...l.split('\n'));
  }
  let res = out.join('\n');
  if (removeBlank) res = removeEmptyLines(res);
  return res;
}

// ---------- 따옴표 바꾸기 ----------
export function toStraightQuotes(text) {
  return text.replace(/[“”„‟〝〞＂]/g, '"').replace(/[‘’‚‛＇]/g, "'");
}
// 곧은 따옴표 → 굽은 따옴표: 앞뒤 글자를 보고 여는·닫는 모양을 고름(단어 속 '는 아포스트로피 ’)
export function toCurlyQuotes(text, { skipCode = false } = {}) {
  const OPEN_BEFORE = /[\s(\[{<「『（【〈《\u2014\u2013\-/]/;
  const conv = (seg) => {
    let dq = false; // 줄 안에서 큰따옴표가 열려 있는지
    let out = '';
    for (let i = 0; i < seg.length; i++) {
      const c = seg[i], prev = i ? seg[i - 1] : '', next = seg[i + 1] || '';
      if (c === '\n') { dq = false; out += c; continue; }
      if (c === '"') {
        let open;
        if (!prev || OPEN_BEFORE.test(prev)) open = true;
        else if (!next || /[\s.,;:!?)\]}」』）】〉》…]/.test(next)) open = false;
        else open = !dq;
        dq = open; out += open ? '“' : '”'; continue;
      }
      if (c === "'") {
        if (/[\p{L}\p{N}]/u.test(prev) && /[\p{L}\p{N}]/u.test(next)) { out += '’'; continue; } // don't, 90's
        if (!prev || OPEN_BEFORE.test(prev)) { out += '‘'; continue; }
        out += '’'; continue;
      }
      out += c;
    }
    return out;
  };
  if (!skipCode) return conv(text);
  // 마크다운: 코드 블록·인라인 코드 안은 그대로
  const lines = text.split('\n'); let fence = null; const parts = []; let buf = [];
  const flush = () => { if (buf.length) { parts.push(conv(buf.join('\n').replace(/`[^`\n]*`/g, (m) => '\u0000' + encodeURIComponent(m) + '\u0000'))); buf = []; } };
  for (const l of lines) {
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(l);
    if (fence || f) {
      flush(); parts.push(l);
      if (f) { if (!fence) fence = f[1][0]; else if (f[1][0] === fence) fence = null; }
      continue;
    }
    buf.push(l);
  }
  flush();
  return parts.join('\n').replace(/\u0000([^\u0000]*)\u0000/g, (m, s) => decodeURIComponent(s));
}
