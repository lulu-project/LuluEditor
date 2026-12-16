// 보고서 번호 체계: Ⅰ. → 1. → 가. → 1) → 가) → (1) → (가) → ①  다시 매기기, 마크다운 제목과 서로 바꾸기
import { h, dialog, toast } from '../util.js';
import { activeView } from '../core.js';

const ROMAN = ['Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ', 'Ⅵ', 'Ⅶ', 'Ⅷ', 'Ⅸ', 'Ⅹ', 'Ⅺ', 'Ⅻ'];
const HAN = '가나다라마바사아자차카타파하'.split('');
const CIRC = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳'.split('');
const roman = (n) => ROMAN[n - 1] || (n + '');
const han = (n) => HAN[(n - 1) % HAN.length] + (n > HAN.length ? String(Math.ceil(n / HAN.length)) : '');
export const LEVELS = [
  { name: 'Ⅰ.', re: /^(\s*)([ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩⅪⅫ]|[IVX]{1,4})\.(\s+)/, fmt: (n) => roman(n) + '.' },
  { name: '1.', re: /^(\s*)(\d{1,3})\.(\s+)/, fmt: (n) => n + '.' },
  { name: '가.', re: /^(\s*)([가-하])\.(\s+)/, fmt: (n) => han(n) + '.' },
  { name: '1)', re: /^(\s*)(\d{1,3})\)(\s+)/, fmt: (n) => n + ')' },
  { name: '가)', re: /^(\s*)([가-하])\)(\s+)/, fmt: (n) => han(n) + ')' },
  { name: '(1)', re: /^(\s*)\((\d{1,3})\)(\s+)/, fmt: (n) => `(${n})` },
  { name: '(가)', re: /^(\s*)\(([가-하])\)(\s+)/, fmt: (n) => `(${han(n)})` },
  { name: '①', re: /^(\s*)([①-⑳])(\s*)/, fmt: (n) => CIRC[n - 1] || `(${n})` }
];
export function levelOf(line) { for (let i = 0; i < LEVELS.length; i++) { const m = LEVELS[i].re.exec(line); if (m) return { lv: i, m }; } return null; }
// 번호 다시 매기기(순수 함수): 윗단계 번호가 바뀌면 아랫단계는 1부터. 코드 블록·표 줄은 건너뜀
export function renumber(text) {
  const cnt = Array(LEVELS.length).fill(0); let fence = false, changed = 0;
  const out = text.split('\n').map(line => {
    if (/^\s{0,3}(`{3,}|~{3,})/.test(line)) { fence = !fence; return line; }
    if (fence || /^\s*\|/.test(line)) return line;
    if (/^#{1,6}\s/.test(line)) return line;
    const f = levelOf(line); if (!f) return line;
    cnt[f.lv]++; for (let k = f.lv + 1; k < cnt.length; k++) cnt[k] = 0;
    const nl = f.m[1] + LEVELS[f.lv].fmt(cnt[f.lv]) + (f.m[3] || ' ') + line.slice(f.m[0].length);
    if (nl !== line) changed++;
    return nl;
  });
  return { text: out.join('\n'), changed };
}
// # 제목 → 보고서 번호(제목 글에 이미 붙은 번호는 떼고 다시 매김)
export function headingsToReport(text, map = [0, 1, 2, 3]) {
  const cnt = Array(LEVELS.length).fill(0); let fence = false, changed = 0;
  const out = text.split('\n').map(line => {
    if (/^\s{0,3}(`{3,}|~{3,})/.test(line)) { fence = !fence; return line; }
    const m = !fence && /^(#{1,6})\s+(.*)$/.exec(line); if (!m) return line;
    const lv = map[Math.min(m[1].length, map.length) - 1];
    let t = m[2].replace(/^\*\*(.*)\*\*$/, '$1').replace(/\\\./g, '.');
    const f = levelOf(t + ' '); if (f) t = (t + ' ').slice(f.m[0].length).trim();
    cnt[lv]++; for (let k = lv + 1; k < cnt.length; k++) cnt[k] = 0;
    changed++;
    return LEVELS[lv].fmt(cnt[lv]) + ' ' + t;
  });
  return { text: out.join('\n'), changed };
}
// 보고서 번호 → # 제목(번호는 제목 글에 그대로 둠). Ⅰ.→#, 1.→##, 가.→###
export function reportToHeadings(text, upto = 3) {
  let fence = false, changed = 0;
  const out = text.split('\n').map(line => {
    if (/^\s{0,3}(`{3,}|~{3,})/.test(line)) { fence = !fence; return line; }
    if (fence || /^\s/.test(line)) return line;
    const f = levelOf(line); if (!f || f.lv >= upto) return line;
    changed++;
    return '#'.repeat(f.lv + 1) + ' ' + line.trim();
  });
  return { text: out.join('\n'), changed };
}
function applyTo(fn, label) {
  const v = activeView(); if (!v) return;
  const s = v.state.selection.main, whole = s.empty;
  const from = whole ? 0 : v.state.doc.lineAt(s.from).from, to = whole ? v.state.doc.length : v.state.doc.lineAt(s.to).to;
  const { text, changed } = fn(v.state.sliceDoc(from, to));
  if (!changed || text === v.state.sliceDoc(from, to)) { toast(`${label}: 바꿀 곳이 없습니다`); return; }
  v.dispatch({ changes: { from, to, insert: text }, userEvent: 'input' });
  toast(`${label}: ${changed}줄 — Ctrl+Z로 되돌릴 수 있습니다`, { ms: 2200 });
}
export const cmdRenumber = () => applyTo(renumber, '번호 다시 매기기');
export const cmdToReport = () => applyTo((t) => headingsToReport(t), '제목을 보고서 번호로');
export const cmdToHeadings = () => applyTo((t) => reportToHeadings(t), '보고서 번호를 제목으로');
export function numberingHelp() {
  dialog({ title: '보고서 번호 체계', body: h('div', h('p', '줄 맨 앞의 번호 모양으로 단계를 알아봅니다: Ⅰ. → 1. → 가. → 1) → 가) → (1) → (가) → ①'), h('p', '항목을 넣거나 빼고 ‘번호 다시 매기기’를 누르면 단계마다 차례대로 다시 붙습니다. 윗단계가 바뀌면 아랫단계는 1부터 시작합니다. 고른 줄만, 고른 게 없으면 문서 전체에 적용합니다.'), h('p.muted.small', '‘# 제목 → 보고서 번호’는 #·##·###·####를 Ⅰ.·1.·가.·1)로 바꾸고, ‘보고서 번호 → # 제목’은 그 반대입니다.')) });
}
