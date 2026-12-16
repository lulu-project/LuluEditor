// 문단기호: □ ○ - · 같은 개조식 기호나 Ⅰ. 1. 가. 1) … 번호를 단계별로 넣고,
// Tab·Shift+Tab으로 단계(들여쓰기와 기호)를 바꾸고, Enter로 같은 기호를 이어 씀
import { EditorState, EditorSelection } from '@codemirror/state';
import { settings } from '../store.js';

export const SYM_SETS = {
  gaejo: { name: '개조식', levels: ['□', '○', '-', '·'] },
  report: { name: '보고서 번호', levels: ['Ⅰ.', '1.', '가.', '1)', '가)', '(1)', '(가)', '①'] },
  circle: { name: '원문자·하이픈', levels: ['①', '-', '·'] },
  bullet: { name: '글머리표', levels: ['•', '◦', '▪', '-'] }
};
const ORD = {
  roman: 'ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩⅪⅫ'.split(''),
  ga: '가나다라마바사아자차카타파하'.split(''),
  circ: '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳'.split('')
};
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// 기호 한 칸의 모양: 순번 종류와 앞뒤 글자
function specOf(tok) {
  let m;
  if ((m = /^(.*?)(\d+)(.*)$/.exec(tok))) return { kind: 'num', pre: m[1], suf: m[3] };
  if ((m = /^(.*?)([ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩⅪⅫ])(.*)$/.exec(tok))) return { kind: 'roman', pre: m[1], suf: m[3] };
  if ((m = /^(.*?)([①-⑳])(.*)$/.exec(tok))) return { kind: 'circ', pre: m[1], suf: m[3] };
  if ((m = /^(.*?)([가-하])(.*)$/.exec(tok)) && tok.length <= 4) return { kind: 'ga', pre: m[1], suf: m[3] };
  return { kind: 'fixed', tok };
}
const CORE = { num: '\\d{1,2}', roman: '[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩⅪⅫ]', circ: '[①-⑳]', ga: '[가나다라마바사아자차카타파하]' };
// 기호 뒤 빈칸: -·1. 처럼 글자와 헷갈리는 것은 빈칸이 꼭 있어야 함
const needSpace = (sp) => sp.kind === 'num' || (sp.kind === 'fixed' && /^[-–*+·]$/.test(sp.tok));
function tokRe(sp) { return sp.kind === 'fixed' ? esc(sp.tok) : esc(sp.pre) + CORE[sp.kind] + esc(sp.suf); }
export function currentSet() {
  const k = settings.paraSymSet || 'gaejo';
  if (k === 'custom') { const lv = String(settings.paraSymCustom || '').split(/[\s,]+/).filter(Boolean); if (lv.length) return { key: 'custom', name: '사용자 지정', levels: lv }; }
  return { key: SYM_SETS[k] ? k : 'gaejo', ...(SYM_SETS[k] || SYM_SETS.gaejo) };
}
export const indentUnit = () => Math.max(0, Math.min(8, settings.paraIndentUnit ?? 2));
function setsInOrder() { const c = currentSet(); return [c, ...Object.entries(SYM_SETS).filter(([k]) => k !== c.key).map(([key, v]) => ({ key, ...v }))]; }

// 줄 하나를 읽어 { indent, tok, level, set, spec, text } 로(기호 줄이 아니면 null)
export function parseLine(text, sets = setsInOrder()) {
  const m0 = /^([ \t　]*)/.exec(text); const indent = m0[1], rest = text.slice(indent.length);
  if (!rest) return null;
  for (const set of sets) {
    for (let lv = 0; lv < set.levels.length; lv++) {
      const sp = specOf(set.levels[lv]);
      const re = new RegExp('^(' + tokRe(sp) + ')' + (needSpace(sp) ? '(?:[ \\t]+|$)' : '[ \\t]*'));
      const m = re.exec(rest);
      if (m) return { indent, tok: m[1], level: lv, set, spec: sp, text: rest.slice(m[0].length), head: indent + m[0] };
    }
  }
  return null;
}
function ordIndex(sp, tok) {
  const core = tok.slice(sp.pre.length, tok.length - sp.suf.length || undefined);
  if (sp.kind === 'num') return parseInt(core, 10) - 1;
  return Math.max(0, ORD[sp.kind].indexOf(core));
}
function ordTok(sp, i) {
  if (sp.kind === 'fixed') return sp.tok;
  const core = sp.kind === 'num' ? String(i + 1) : ORD[sp.kind][Math.min(i, ORD[sp.kind].length - 1)];
  return sp.pre + core + sp.suf;
}
const pad = (lv) => ' '.repeat(lv * indentUnit());
// 같은 단계의 다음 기호(번호면 앞 형제 다음 번호, 없으면 첫 번호)
function tokenFor(doc, lineNo, set, level) {
  const sp = specOf(set.levels[level]);
  if (sp.kind === 'fixed') return sp.tok;
  for (let n = lineNo - 1, seen = 0; n >= 1 && seen < 400; n--, seen++) {
    const p = parseLine(doc.line(n).text, [set]); if (!p) continue;
    if (p.level === level) return ordTok(sp, ordIndex(sp, p.tok) + 1);
    if (p.level < level) break;
  }
  return ordTok(sp, 0);
}
const mkLine = (lv, tok, text) => pad(lv) + tok + ' ' + text;

// ---------- Tab · Shift+Tab: 단계 바꾸기 ----------
function shiftLevels(view, dir) {
  if (settings.paraSymAuto === false) return false;
  const st = view.state, doc = st.doc;
  const lines = new Set();
  for (const r of st.selection.ranges) { const a = doc.lineAt(r.from).number, b = doc.lineAt(r.to).number; for (let n = a; n <= b; n++) lines.add(n); }
  const list = [...lines].sort((a, b) => a - b).map(n => ({ n, line: doc.line(n), p: parseLine(doc.line(n).text) }));
  if (!list.length || list.some(x => !x.p)) return false;   // 모두 기호 줄일 때만
  const changes = [];
  for (const x of list) {
    const lv = Math.max(0, Math.min(x.p.set.levels.length - 1, x.p.level + dir));
    if (lv === x.p.level) continue;
    const tok = tokenFor(doc, x.n, x.p.set, lv);
    changes.push({ from: x.line.from, to: x.line.from + x.p.head.length, insert: pad(lv) + tok + ' ' });
  }
  if (!changes.length) return true;
  view.dispatch({ changes, userEvent: 'input.indent', scrollIntoView: true });
  return true;
}
export const paraKeymap = [
  { key: 'Tab', run: (v) => shiftLevels(v, 1), shift: (v) => shiftLevels(v, -1) }
];

// ---------- Enter: 같은 기호 이어 쓰기(한글 조합 중 Enter도 잡도록 변경 걸러내기로 처리) ----------
export const paraEnterFilter = EditorState.transactionFilter.of((tr) => {
  if (settings.paraSymAuto === false || !tr.docChanged || !tr.isUserEvent('input') || tr.isUserEvent('input.paste')) return tr;
  if (tr.startState.selection.ranges.length !== 1) return tr;
  let ins = null, count = 0;
  tr.changes.iterChanges((fA, tA, fB, tB, text) => { count++; ins = { fA, tA, text: text.toString() }; });
  if (count !== 1 || !ins || ins.fA !== ins.tA || !/^\n[ \t]*$/.test(ins.text)) return tr;
  const doc = tr.startState.doc, line = doc.lineAt(ins.fA);
  if (ins.fA !== line.to) return tr;   // 줄 끝에서 누른 Enter만
  const p = parseLine(line.text); if (!p) return tr;
  if (!limitMd(tr.startState, line.number, p)) return tr;
  if (!p.text.trim()) {
    // 빈 항목에서 Enter: 한 단계 위로, 맨 위 단계면 기호를 지움
    const lv = p.level - 1;
    const repl = lv >= 0 ? pad(lv) + tokenFor(doc, line.number, p.set, lv) + ' ' : '';
    return { changes: { from: line.from, to: line.to, insert: repl }, selection: EditorSelection.cursor(line.from + repl.length), userEvent: 'input', scrollIntoView: true };
  }
  const sp = p.spec, tok = sp.kind === 'fixed' ? p.tok : ordTok(sp, ordIndex(sp, p.tok) + 1);
  const insert = '\n' + p.indent + tok + ' ';
  return { changes: { from: ins.fA, insert }, selection: EditorSelection.cursor(ins.fA + insert.length), userEvent: 'input', scrollIntoView: true };
});
// 마크다운의 -·1. 목록은 그 문서가 문단기호를 쓰는 경우에만 이어받음(보통 목록은 마크다운 기능이 처리)
function limitMd(state, lineNo, p) {
  if (!/^[-*+]$|^\d+\.$/.test(p.tok)) return true;
  const doc = state.doc;
  for (let n = lineNo - 1, k = 0; n >= 1 && k < 40; n--, k++) { const q = parseLine(doc.line(n).text); if (q && !/^[-*+]$|^\d+\.$/.test(q.tok)) return true; }
  return false;
}

// ---------- 문단기호 넣기·빼기(고른 줄들) ----------
export function toggleSymbols(view) {
  const st = view.state, doc = st.doc, set = currentSet();
  const ns = new Set();
  for (const r of st.selection.ranges) { const a = doc.lineAt(r.from).number, b = doc.lineAt(r.to).number; for (let n = a; n <= b; n++) ns.add(n); }
  const nums = [...ns].sort((a, b) => a - b);
  const parsed = nums.map(n => ({ n, line: doc.line(n), p: parseLine(doc.line(n).text) }));
  const content = parsed.filter(x => x.line.text.trim() || nums.length === 1);
  const allHave = content.length && content.every(x => x.p);
  const changes = []; let counter = {};
  for (const x of content) {
    if (allHave) { changes.push({ from: x.line.from, to: x.line.from + x.p.head.length, insert: x.p.indent }); continue; }
    if (x.p) continue;
    const lead = /^[ \t　]*/.exec(x.line.text)[0];
    const lv = Math.min(set.levels.length - 1, Math.round(lead.replace(/\t/g, '    ').replace(/　/g, '  ').length / Math.max(1, indentUnit())));
    const sp = specOf(set.levels[lv]);
    let tok;
    if (sp.kind === 'fixed') tok = sp.tok;
    else { if (counter[lv] == null) counter[lv] = ordIndex(sp, tokenFor(doc, x.n, set, lv)); else counter[lv]++; tok = ordTok(sp, counter[lv]); for (const k of Object.keys(counter)) if (+k > lv) delete counter[k]; }
    changes.push({ from: x.line.from, to: x.line.from + lead.length, insert: pad(lv) + tok + ' ' });
  }
  if (!changes.length) return false;
  view.dispatch({ changes, userEvent: 'input', scrollIntoView: true });
  view.focus();
  return true;
}
export { mkLine, tokenFor };

// ---------- 마크다운 미리보기·내보내기용: 문단기호 줄의 들여쓰기·줄 나눔을 지키기 ----------
const KSYM = /^([ \t]*)((?:[□○●◎◦■▪▫◆◇·∙•ㆍ※▶▷➢]|[①-⑳]|[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]\.|[가-하]\.|[가-하]\)|\d{1,2}\)|\([가-하]\)|\(\d{1,2}\)))(?=\s|$)/;
const DASH = /^([ \t]*)([-–])(\s)/;
export function prepSymbolLines(text) {
  if (!/^[ \t]*(?:[□○●◎◦■▪▫◆◇·∙•ㆍ※▶▷➢①-⑳]|[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]\.|[가-하][.)]|\d{1,2}\)|\([가-하\d])/m.test(text)) return text;
  const L = text.split('\n'); let fence = false, inBlock = false;
  for (let i = 0; i < L.length; i++) {
    const l = L[i];
    if (/^\s{0,3}(`{3,}|~{3,})/.test(l)) { fence = !fence; inBlock = false; continue; }
    if (fence) continue;
    if (!l.trim()) { continue; }
    let m = KSYM.exec(l), dash = false;
    if (!m && inBlock) { m = DASH.exec(l); dash = !!m; }
    if (!m) { if (/^\s*#|^\s*\|/.test(l)) inBlock = false; continue; }
    inBlock = true;
    const n = m[1].replace(/\t/g, '    ').length;
    let rest = l.slice(m[1].length);
    if (/^\d{1,2}\)/.test(rest)) rest = rest.replace(/^(\d{1,2})\)/, '$1\\)');
    if (dash && n === 0) rest = '\\' + rest;
    L[i] = '　'.repeat(Math.ceil(n / 2)) + rest;
    // 앞 줄이 글이면 줄을 바꿔 붙지 않게(마크다운 줄 끝 \ = 줄바꿈)
    const prev = i > 0 ? L[i - 1] : '';
    if (prev.trim() && !/^\s*(#|\||[-*+]\s|\d+\.\s|>)/.test(prev) && !/(\\|\s{2})$/.test(prev)) L[i - 1] = prev + '\\';
  }
  return L.join('\n');
}
