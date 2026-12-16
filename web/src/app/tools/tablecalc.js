// 표 계산·검산: 마크다운 표의 숫자 열 합계·평균, ‘합계·소계’ 줄이 실제 더한 값과 맞는지 확인하고 고치기
import { h, dialog, toast } from '../util.js';
import { activeView } from '../core.js';

const splitRow = (l) => { const t = l.trim().replace(/^\|/, '').replace(/\|$/, ''); const out = []; let cur = ''; for (let i = 0; i < t.length; i++) { if (t[i] === '\\' && t[i + 1] === '|') { cur += '\\|'; i++; } else if (t[i] === '|') { out.push(cur); cur = ''; } else cur += t[i]; } out.push(cur); return out.map(c => c.trim()); };
const plain = (c) => String(c).replace(/\*\*|__|<\/?[^>]+>/g, '').trim();
// 셀 → 숫자(쉼표·원·%·명 등 단위, (1,000)·△1,000 같은 음수 표기)
export function num(c) {
  let t = plain(c); if (!t) return null;
  let neg = false;
  const pm = /^\((.*)\)([^\d)]*)$/.exec(t); if (pm) { neg = true; t = pm[1] + pm[2]; }
  if (/^[△▲\-−]/.test(t)) { neg = true; t = t.slice(1); }
  const m = /^([\d,]*\.?\d+)\s*(원|천원|백만원|억원|만원|%|명|개|건|회|개월|년|억|만|천)?$/.exec(t.replace(/\s+/g, ''));
  if (!m || !/\d/.test(m[1])) return null;
  const v = parseFloat(m[1].replace(/,/g, ''));
  return { v: neg ? -v : v, unit: m[2] || '', comma: m[1].includes(','), dec: (m[1].split('.')[1] || '').length };
}
const TOTAL_RE = /^(합\s*계|총\s*계|총\s*합|합|계|total|sum|grand total)$/i, SUB_RE = /^(소\s*계|subtotal)$/i;
export function parseTable(lines) {
  if (lines.length < 2 || !/^\s*\|?\s*:?-{2,}/.test(lines[1].replace(/\|/g, '|'))) return null;
  const head = splitRow(lines[0]), rows = lines.slice(2).map(splitRow);
  const kind = rows.map(r => { const labels = r.filter(c => num(c) == null).map(plain); return labels.some(x => SUB_RE.test(x)) ? 'sub' : labels.some(x => TOTAL_RE.test(x)) ? 'total' : 'data'; });
  const cols = head.map((_, ci) => {
    const cells = rows.map((r, ri) => ({ ri, n: num(r[ci] ?? '') }));
    const data = cells.filter(x => kind[x.ri] === 'data');
    const nums = data.filter(x => x.n);
    const numeric = data.length > 0 && nums.length >= Math.ceil(data.length / 2);
    const sum = nums.reduce((a, x) => a + x.n.v, 0);
    const units = nums.map(x => x.n.unit), unit = units.sort((a, b) => units.filter(u => u === b).length - units.filter(u => u === a).length)[0] || '';
    return { name: plain(head[ci]), numeric, sum, count: nums.length, avg: nums.length ? sum / nums.length : 0, max: nums.length ? Math.max(...nums.map(x => x.n.v)) : 0, min: nums.length ? Math.min(...nums.map(x => x.n.v)) : 0, comma: nums.some(x => x.n.comma) || Math.abs(sum) >= 10000, dec: Math.max(0, ...nums.map(x => x.n.dec)), unit };
  });
  // 검산: 소계는 앞 소계(또는 표 처음) 이후 자료 줄 합, 합계는 모든 자료 줄 합
  const issues = [];
  let segStart = 0;
  rows.forEach((r, ri) => {
    if (kind[ri] === 'data') return;
    cols.forEach((col, ci) => {
      if (!col.numeric) return;
      const have = num(r[ci] ?? ''); if (!have) return;
      const from = kind[ri] === 'sub' ? segStart : 0;
      let want = 0; for (let k = from; k < ri; k++) if (kind[k] === 'data') { const n = num(rows[k][ci] ?? ''); if (n) want += n.v; }
      if (Math.abs(want - have.v) > 1e-6 * Math.max(1, Math.abs(want))) issues.push({ ri, ci, have: have.v, want, label: plain(r.find(c => num(c) == null) || '') || (kind[ri] === 'sub' ? '소계' : '합계'), col: col.name });
    });
    if (kind[ri] === 'sub') segStart = ri + 1;
  });
  return { head, rows, kind, cols, issues };
}
export function fmt(v, col) {
  const r = Math.round(v * 10 ** col.dec) / 10 ** col.dec;
  let s = col.dec ? r.toFixed(col.dec) : String(Math.round(r));
  if (col.comma) { const [a, b] = s.split('.'); s = a.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (b ? '.' + b : ''); }
  return s + col.unit;
}
// 커서가 있는 표(또는 문서 첫 표)의 줄 범위
function tableAt(state, pos) {
  const doc = state.doc; const isRow = (n) => n >= 1 && n <= doc.lines && /^\s*\|/.test(doc.line(n).text);
  let n = doc.lineAt(pos).number;
  if (!isRow(n)) { for (let k = 1; k <= doc.lines; k++) if (isRow(k) && isRow(k + 1) && /-{2,}/.test(doc.line(k + 1).text)) { n = k; break; } if (!isRow(n)) return null; }
  let a = n, b = n; while (isRow(a - 1)) a--; while (isRow(b + 1)) b++;
  return { a, b };
}
const rowText = (cells) => '| ' + cells.join(' | ') + ' |';
export async function tableCalcDialog() {
  const v = activeView(); if (!v) return;
  const at = tableAt(v.state, v.state.selection.main.head);
  if (!at) { toast('문서에서 마크다운 표(| 칸 | 칸 |)를 찾지 못했습니다', { kind: 'warn' }); return; }
  const lines = []; for (let k = at.a; k <= at.b; k++) lines.push(v.state.doc.line(k).text);
  const t = parseTable(lines);
  if (!t) { toast('표 모양이 맞지 않습니다(둘째 줄에 |---| 구분 줄이 있어야 함)', { kind: 'warn' }); return; }
  const numCols = t.cols.map((c, i) => ({ ...c, i })).filter(c => c.numeric);
  if (!numCols.length) { toast('이 표에는 숫자 열이 없습니다', { kind: 'warn' }); return; }
  const hasTotal = t.kind.includes('total');
  const stat = h('table.tc-table', h('thead', h('tr', h('th', '열'), h('th', '합계'), h('th', '평균'), h('th', '최대'), h('th', '최소'), h('th', '개수'))),
    h('tbody', numCols.map(c => h('tr', h('td', c.name || `${c.i + 1}열`), h('td.n', fmt(c.sum, c)), h('td.n', fmt(c.avg, { ...c, dec: Math.max(c.dec, 1) })), h('td.n', fmt(c.max, c)), h('td.n', fmt(c.min, c)), h('td.n', String(c.count))))));
  const issues = t.issues.length ? h('div.tc-issues', h('b.rf-warn', `맞지 않는 곳 ${t.issues.length}군데`), ...t.issues.map(x => h('div.tc-issue', `‘${x.label}’ 줄 · ${x.col}: 적힌 값 ${fmt(x.have, t.cols[x.ci])} → 실제 더한 값 ${fmt(x.want, t.cols[x.ci])}`)))
    : h('p.tc-ok', hasTotal ? '✓ 합계·소계가 모두 맞습니다' : '이 표에는 합계 줄이 없습니다');
  const r = await dialog({ title: '표 계산·검산', className: 'tc-dialog', body: h('div.tc-wrap', h('p.muted.small', `${at.a}~${at.b}줄 표 · 자료 줄 ${t.kind.filter(k => k === 'data').length}개${t.kind.includes('sub') ? ` · 소계 ${t.kind.filter(k => k === 'sub').length}줄` : ''}`), stat, issues,
    h('p.muted.small', '쉼표·원·%·명 같은 단위, (1,000)·△1,000 같은 음수 표기를 읽습니다. ‘합계·총계·계’ 줄은 위 자료 줄 전체, ‘소계’ 줄은 바로 앞 소계 뒤 자료 줄만 더해 비교합니다.')),
    buttons: [{ label: '닫기', value: false }, ...(t.issues.length ? [{ label: '틀린 합계 고치기', value: 'fix', primary: true }] : []), ...(!hasTotal ? [{ label: '합계 줄 넣기', value: 'add', primary: !t.issues.length }] : [])] });
  if (!r) return;
  let rows = t.rows.map(x => x.slice());
  if (r === 'fix') for (const x of t.issues) rows[x.ri][x.ci] = rows[x.ri][x.ci].replace(/\S.*\S|\S/, (m) => /^\*\*/.test(m) ? `**${fmt(x.want, t.cols[x.ci])}**` : fmt(x.want, t.cols[x.ci]));
  if (r === 'add') rows.push(t.head.map((_, ci) => { const c = t.cols[ci]; if (c.numeric) return `**${fmt(c.sum, c)}**`; return ci === t.cols.findIndex(cc => !cc.numeric) ? '**합계**' : ''; }));
  const out = [lines[0], lines[1], ...rows.map(rowText)].join('\n');
  const from = v.state.doc.line(at.a).from, to = v.state.doc.line(at.b).to;
  v.dispatch({ changes: { from, to, insert: out }, userEvent: 'input' });
  toast(r === 'fix' ? `${t.issues.length}군데 합계를 고쳤습니다 — Ctrl+Z로 되돌릴 수 있습니다` : '합계 줄을 넣었습니다 — 표 칸 맞춤은 ‘표 칸 맞추기’로', { kind: 'ok' });
}
// 문서의 모든 표 검산
export function checkAllTables() {
  const v = activeView(); if (!v) return;
  const doc = v.state.doc; let k = 1, found = 0, bad = [];
  while (k <= doc.lines) {
    if (/^\s*\|/.test(doc.line(k).text)) {
      const a = k; while (k + 1 <= doc.lines && /^\s*\|/.test(doc.line(k + 1).text)) k++;
      const lines = []; for (let n = a; n <= k; n++) lines.push(doc.line(n).text);
      const t = parseTable(lines); if (t) { found++; if (t.issues.length) bad.push({ a, n: t.issues.length }); }
    }
    k++;
  }
  if (!found) { toast('문서에 표가 없습니다'); return; }
  if (!bad.length) { toast(`표 ${found}개 모두 합계·소계가 맞습니다 ✓`, { kind: 'ok' }); return; }
  toast(`표 ${found}개 중 ${bad.length}개에 맞지 않는 합계가 있습니다 — ${bad.map(b => `${b.a}줄 표(${b.n}곳)`).join(', ')}`, { kind: 'warn', ms: 6000 });
  const l = doc.line(bad[0].a); v.dispatch({ selection: { anchor: l.from }, scrollIntoView: true }); v.focus();
}
