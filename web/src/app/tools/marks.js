// 글자 색 표시: <파랑>글자</파랑> 처럼 우리말 태그로 감싼다(편집 화면·미리보기·PDF·HWPX·DOCX·메일 복사 공통)
export const MARKS = {
  '파랑': { color: '#1a5fb4' }, '빨강': { color: '#c0392b' }, '초록': { color: '#1e8449' }, '주황': { color: '#d35400' },
  '보라': { color: '#7d3c98' }, '회색': { color: '#6b7280' }, '형광': { hl: '#fff3a3' }, '밑줄': { u: true }
};
export const MARK_NAMES = Object.keys(MARKS);
const NAMES = MARK_NAMES.join('|');
export const MARK_RE = new RegExp(`<(${NAMES})>([\\s\\S]*?)</\\1>`, 'g');
export const TAG_RE = new RegExp(`</?(${NAMES})>`, 'g');
export const stripMarks = (t) => String(t).replace(TAG_RE, '');
// 미리보기용: 인라인 HTML(span)로 바꿈 — 마크다운 해석기가 그대로 통과시킴
export function marksToHtml(t) {
  let prev; t = String(t);
  do { prev = t; t = t.replace(MARK_RE, (m, n, inner) => `<span style="${styleOf(MARKS[n])}">${inner}</span>`); } while (t !== prev);
  return t;
}
export const styleOf = (m) => [m.color ? `color:${m.color}` : '', m.hl ? `background:${m.hl}` : '', m.u ? 'text-decoration:underline' : ''].filter(Boolean).join(';');
// 내보내기용: 태그를 눈에 안 보이는 표식(사용자 영역 문자)으로 바꿔 해석기를 그대로 통과시킨 뒤, 글자 조각에 색을 입힘
const OPEN = 0xE100, CLOSE = 0xE180;
export function marksToSentinels(t) {
  return String(t).replace(TAG_RE, (m, n) => String.fromCharCode((m[1] === '/' ? CLOSE : OPEN) + MARK_NAMES.indexOf(n)));
}
const SENT_RE = /[\uE100-\uE1FF]/;
function splitRuns(runs, stack) {
  const out = [];
  for (const r of runs || []) {
    const t = String(r.t ?? '');
    if (!SENT_RE.test(t)) { out.push(apply(r, stack)); continue; }
    let buf = '';
    for (const ch of t) {
      const c = ch.charCodeAt(0);
      if (c >= OPEN && c < OPEN + 0x80) { if (buf) out.push(apply({ ...r, t: buf }, stack)); buf = ''; stack.push(MARK_NAMES[c - OPEN]); }
      else if (c >= CLOSE && c < CLOSE + 0x80) { if (buf) out.push(apply({ ...r, t: buf }, stack)); buf = ''; const i = stack.lastIndexOf(MARK_NAMES[c - CLOSE]); if (i >= 0) stack.splice(i, 1); }
      else buf += ch;
    }
    if (buf) out.push(apply({ ...r, t: buf }, stack));
  }
  return out;
}
function apply(r, stack) {
  if (!stack.length) return r;
  const o = { ...r };
  for (const n of stack) { const m = MARKS[n]; if (m.color) o.color = m.color; if (m.hl) o.hl = m.hl; if (m.u) o.u = true; }
  return o;
}
// 블록 모델 전체에 색 입히기(제목·문단·목록·캡션·표 칸)
export function applyMarkRuns(blocks) {
  for (const b of blocks) {
    if (b.runs) b.runs = splitRuns(b.runs, []);
    if (b.type === 'table') { b.header = (b.header || []).map(c => splitRuns(c, [])); b.rows = (b.rows || []).map(row => row.map(c => splitRuns(c, []))); }
    if (b.type === 'code' && b.text) b.text = stripSent(b.text);
  }
  return blocks;
}
const stripSent = (t) => String(t).replace(/[\uE100-\uE1FF]/g, '');
