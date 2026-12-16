// 줄 번호 누르기:
//   누르기          → 그 단락(빈 줄 사이 덩어리). 제목 줄을 누르면 그 제목의 장 전체(제목 + 아래 내용 + 하위 제목)
//   Ctrl+누르기     → 그 줄이 속한 제목 아래 본문만(제목 줄 빼고, 다음 제목 전까지)
//   Alt+누르기      → 그 줄 하나만
//   Shift+누르기    → 앞서 고른 곳부터 늘려 고르기
// 고른 것은 바로 복사(설정에서 끌 수 있음)
import { settings } from '../store.js';
import { toast } from '../util.js';
import { plainHeadings } from '../export/plain.js';

export function paraRange(doc, lineNo) {
  const blank = (n) => !doc.line(n).text.trim();
  if (blank(lineNo)) return [lineNo, lineNo];
  let a = lineNo, b = lineNo;
  while (a > 1 && !blank(a - 1)) a--;
  while (b < doc.lines && !blank(b + 1)) b++;
  return [a, b];
}
// 문서의 제목 목록 [{ line, level }] — 마크다운은 #, 그 밖은 Ⅰ.·1.·가. 같은 번호 제목
export function headingsOf(doc, lang) {
  const out = []; let fence = false;
  if (lang === 'markdown') {
    for (let n = 1; n <= doc.lines; n++) {
      const t = doc.line(n).text;
      if (/^\s{0,3}(`{3,}|~{3,})/.test(t)) { fence = !fence; continue; }
      const m = !fence && /^(#{1,6})\s+\S/.exec(t); if (m) out.push({ line: n, level: m[1].length });
    }
    return out;
  }
  try { return plainHeadings(doc.toString()).map(h => ({ line: h.line, level: h.level })); } catch { return []; }
}
const trimBlankEnd = (doc, a, b) => { while (b > a && !doc.line(b).text.trim()) b--; return b; };
// 제목 줄이면 그 장 전체
export function sectionRange(doc, hs, lineNo) {
  const i = hs.findIndex(h => h.line === lineNo); if (i < 0) return null;
  let end = doc.lines; for (let j = i + 1; j < hs.length; j++) if (hs[j].level <= hs[i].level) { end = hs[j].line - 1; break; }
  return [lineNo, trimBlankEnd(doc, lineNo, end)];
}
// 그 줄이 속한 제목 아래 본문(다음 제목 전까지, 제목 줄과 앞뒤 빈 줄 빼고)
export function bodyRange(doc, hs, lineNo) {
  const prev = [...hs].reverse().find(h => h.line <= lineNo), next = hs.find(h => h.line > lineNo);
  let a = prev ? prev.line + 1 : 1, b = next ? next.line - 1 : doc.lines;
  if (prev && prev.line === lineNo) { const nx = hs.find(h => h.line > lineNo); b = nx ? nx.line - 1 : doc.lines; }
  while (a < b && !doc.line(a).text.trim()) a++;
  b = trimBlankEnd(doc, a, b);
  return a <= b ? [a, b] : null;
}
async function copyText(t) {
  const n = window.luluNative;
  try { if (n && n.clipWrite) await n.clipWrite(t); else await navigator.clipboard.writeText(t); return true; } catch { return false; }
}
export function lineNumberHandlers(getLang = () => 'text') {
  return {
    mousedown(view, line, e) {
      if (e.button !== 0) return false;
      const doc = view.state.doc, ln = doc.lineAt(line.from).number;
      const mod = e.ctrlKey || e.metaKey;
      let range = null, what = '단락';
      if (e.altKey) { range = [ln, ln]; what = '한 줄'; }
      else {
        const hs = headingsOf(doc, getLang(view));
        if (mod) { range = bodyRange(doc, hs, ln); what = '제목 아래 본문'; }
        else { const s = sectionRange(doc, hs, ln); if (s) { range = s; what = '제목의 장 전체'; } }
      }
      if (!range) range = paraRange(doc, ln);
      let [a, b] = range;
      if (e.shiftKey) {
        const cur = view.state.selection.main;
        a = Math.min(a, doc.lineAt(cur.from).number); b = Math.max(b, doc.lineAt(cur.to).number); what = '늘려 고른 범위';
      }
      const from = doc.line(a).from, to = doc.line(b).to;
      view.dispatch({ selection: { anchor: from, head: to }, userEvent: 'select.pointer' });
      view.focus();
      const t = view.state.sliceDoc(from, to);
      if (settings.paraClickCopy !== false && t.trim()) {
        copyText(t).then(ok => toast(ok ? `${what}을(를) 골라 복사했습니다 — ${a === b ? `${a}줄` : `${a}~${b}줄`}, ${t.length.toLocaleString()}자` : `${what}을(를) 골랐습니다(복사는 되지 않음)`, { ms: 1800 }));
      }
      e.preventDefault();
      return true;
    }
  };
}
