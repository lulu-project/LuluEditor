// 참고문헌 번호 정리: 본문 인용 [3], [1, 4], [2-5]를 처음 나온 순서로 다시 매기고, 참고문헌 목록도 그 순서로
import { h, dialog, toast } from '../util.js';
import { activeView } from '../core.js';

const HEAD_RE = /^\s{0,3}(#{1,6}\s*)?(\*\*)?\s*(?:[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ\d]+[.)]\s*)?(참고\s*문헌|참고\s*자료|인용\s*문헌|References?|Bibliography|REFERENCES)\s*(\*\*)?\s*:?\s*$/i;
const ENTRY_RE = /^(\s*)(?:\[(\d{1,3})\]|(\d{1,3})[.)])(\s+)(.*)$/;
const CITE_RE = /\[(\d{1,3}(?:\s*[-–,]\s*\d{1,3})*)\](?!\()/g;   // [1], [1, 2], [1-3] (마크다운 링크 [..](..) 제외)
const expand = (s) => s.split(',').flatMap(part => { const m = /^\s*(\d+)\s*[-–]\s*(\d+)\s*$/.exec(part); if (m) { const a = +m[1], b = +m[2]; return a <= b && b - a < 200 ? Array.from({ length: b - a + 1 }, (_, i) => a + i) : [a, b]; } return [+part.trim()]; });
const compress = (nums) => {
  const u = [...new Set(nums)].sort((a, b) => a - b), out = [];
  for (let i = 0; i < u.length;) { let j = i; while (j + 1 < u.length && u[j + 1] === u[j] + 1) j++; out.push(j - i >= 2 ? `${u[i]}–${u[j]}` : j > i ? `${u[i]}, ${u[j]}` : `${u[i]}`); i = j + 1; }
  return out.join(', ');
};
// 순수 함수: 분석과 새 글
export function analyzeRefs(text) {
  const lines = text.split('\n');
  let hi = -1;
  for (let i = lines.length - 1; i >= 0; i--) if (HEAD_RE.test(lines[i])) { hi = i; break; }
  if (hi < 0) return { error: '참고문헌 목록을 찾지 못했습니다. ‘참고문헌’ 또는 ‘References’ 제목 아래에 [1] 또는 1. 형식으로 적어 주세요.' };
  // 목록 항목: 제목 다음 줄부터, 다음 제목(#)이 나오기 전까지. 번호 없이 이어지는 줄은 앞 항목에 붙임
  const entries = []; let end = lines.length, style = null;
  for (let i = hi + 1; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s{0,3}#{1,6}\s/.test(l)) { end = i; break; }
    const m = ENTRY_RE.exec(l);
    if (m) { style = style || (m[2] ? 'bracket' : (l.includes(')') && /^\s*\d+\)/.test(l) ? 'paren' : 'dot')); entries.push({ old: +(m[2] || m[3]), text: m[5], lines: [l] }); }
    else if (entries.length && l.trim()) entries[entries.length - 1].lines.push(l);
    else if (entries.length && !l.trim()) entries[entries.length - 1].lines.push(l);
  }
  if (!entries.length) return { error: '참고문헌 제목 아래에서 번호 붙은 항목을 찾지 못했습니다.' };
  const body = lines.slice(0, hi).join('\n');
  const order = [], cited = new Set();
  for (const m of body.matchAll(CITE_RE)) for (const n of expand(m[1])) { if (!cited.has(n)) { cited.add(n); order.push(n); } }
  const known = new Set(entries.map(e => e.old));
  const missing = order.filter(n => !known.has(n));               // 본문엔 있는데 목록에 없는 번호
  const unused = entries.filter(e => !cited.has(e.old));           // 목록엔 있는데 본문에서 안 쓴 문헌
  const map = new Map(); let k = 0;
  for (const n of order) if (known.has(n) && !map.has(n)) map.set(n, ++k);
  for (const e of entries) if (!map.has(e.old)) map.set(e.old, ++k);   // 안 쓴 문헌은 뒤로
  const changed = [...map].filter(([a, b]) => a !== b).length;
  return { hi, end, entries, order, missing, unused, map, changed, style, lines };
}
export function applyRefs(a, { dropUnused = false } = {}) {
  const { hi, end, entries, map, lines, style } = a;
  const body = lines.slice(0, hi).join('\n').replace(CITE_RE, (m, inner) => { const nums = expand(inner); if (nums.some(n => !map.has(n))) return m; return `[${compress(nums.map(n => map.get(n)))}]`; });
  const unusedSet = new Set(a.unused.map(e => e.old));
  const sorted = entries.filter(e => !(dropUnused && unusedSet.has(e.old))).slice().sort((x, y) => map.get(x.old) - map.get(y.old));
  let n = 0;
  const list = sorted.map(e => {
    n++;
    const first = e.lines[0].replace(ENTRY_RE, (m, ind, b1, d1, sp, rest) => `${ind}${style === 'bracket' ? `[${n}]` : style === 'paren' ? `${n})` : `${n}.`}${sp}${rest}`);
    const rest = e.lines.slice(1); while (rest.length && !rest[rest.length - 1].trim()) rest.pop();
    return [first, ...rest].join('\n');
  });
  const tail = lines.slice(end).join('\n');
  return body + '\n' + lines[hi] + '\n\n' + list.join('\n') + (tail ? '\n\n' + tail : '\n');
}
export async function refsDialog() {
  const v = activeView(); if (!v) return;
  const text = v.state.doc.toString();
  const a = analyzeRefs(text);
  if (a.error) { toast(a.error, { kind: 'warn', ms: 5000 }); return; }
  let dropUnused = false;
  const rows = [...a.map].sort((x, y) => x[1] - y[1]).map(([o, nw]) => { const e = a.entries.find(x => x.old === o); return h('tr' + (o !== nw ? '.chg' : ''), h('td', `[${o}]`), h('td', '→'), h('td', h('b', `[${nw}]`)), h('td.rf-t', e ? e.text.slice(0, 80) : ''), h('td', a.unused.some(x => x.old === o) ? h('span.rf-warn', '본문에서 안 씀') : '')); });
  const r = await dialog({ title: '참고문헌 번호 정리', className: 'rf-dialog', body: h('div.rf-wrap',
    h('p', `본문 인용 ${a.order.length}개 번호 · 목록 ${a.entries.length}개 · 바뀌는 번호 ${a.changed}개`),
    a.missing.length ? h('p.rf-warn', `본문에는 있는데 목록에 없는 번호: ${a.missing.map(n => `[${n}]`).join(', ')} — 이 번호가 든 인용은 그대로 둡니다.`) : null,
    a.unused.length ? h('label.check', h('input', { type: 'checkbox', onchange: (e) => { dropUnused = e.target.checked; } }), h('span', `본문에서 안 쓴 문헌 ${a.unused.length}개를 목록에서 빼기 (끄면 목록 끝으로)`)) : null,
    h('div.rf-scroll', h('table.rf-table', h('tbody', rows))),
    h('p.muted.small', '본문에 처음 나온 순서대로 1부터 다시 매깁니다. [2, 3, 4]처럼 이어진 번호는 [2–4]로 묶습니다. Ctrl+Z로 되돌릴 수 있습니다.')),
    buttons: [{ label: '닫기', value: false }, { label: '번호 정리', value: true, primary: true }] });
  if (!r) return;
  const out = applyRefs(a, { dropUnused });
  if (out === text) { toast('바꿀 곳이 없습니다 — 이미 순서대로입니다'); return; }
  v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: out }, userEvent: 'input' });
  toast('참고문헌 번호를 정리했습니다 — Ctrl+Z로 되돌릴 수 있습니다', { kind: 'ok' });
}
