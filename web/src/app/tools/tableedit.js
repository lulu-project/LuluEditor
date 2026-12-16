// 표 편집 창: 마크다운 표를 칸 격자로 고치기(Tab 이동, 행·열 넣기·빼기·옮기기, 정렬, 엑셀 붙여넣기)
import { h, dialog, toast } from '../util.js';
import { activeView } from '../core.js';

const splitRow = (l) => { const t = l.trim().replace(/^\|/, '').replace(/\|$/, ''); const out = []; let cur = ''; for (let i = 0; i < t.length; i++) { if (t[i] === '\\' && t[i + 1] === '|') { cur += '|'; i++; } else if (t[i] === '|') { out.push(cur.trim()); cur = ''; } else cur += t[i]; } out.push(cur.trim()); return out; };
const alignOf = (c) => { c = c.trim(); const l = c.startsWith(':'), r = c.endsWith(':'); return l && r ? 'center' : r ? 'right' : l ? 'left' : ''; };
// 글자 폭(한글·전각은 2칸)으로 칸 맞추기
const wid = (s) => { let n = 0; for (const ch of s) n += /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]/.test(ch) ? 2 : 1; return n; };
export function toMarkdown(grid, aligns, { pad = true } = {}) {
  const cols = Math.max(1, ...grid.map(r => r.length));
  const cell = (v) => String(v ?? '').replace(/\|/g, '\\|').replace(/\n/g, '<br>');
  const w = Array.from({ length: cols }, (_, c) => Math.max(3, ...grid.map(r => wid(cell(r[c])))));
  const fit = (s, c) => { if (!pad) return s; const n = w[c] - wid(s); const a = aligns[c]; return a === 'right' ? ' '.repeat(n) + s : a === 'center' ? ' '.repeat(n >> 1) + s + ' '.repeat(n - (n >> 1)) : s + ' '.repeat(n); };
  const row = (r) => '| ' + Array.from({ length: cols }, (_, c) => fit(cell(r[c]), c)).join(' | ') + ' |';
  const sep = '|' + Array.from({ length: cols }, (_, c) => { const a = aligns[c], d = '-'.repeat(pad ? w[c] : 3); return ' ' + (a === 'center' ? ':' + d.slice(2) + ':' : a === 'right' ? d.slice(1) + ':' : a === 'left' ? ':' + d.slice(1) : d) + ' '; }).join('|') + '|';
  return [row(grid[0] || []), sep, ...grid.slice(1).map(row)].join('\n');
}
function tableAt(state, pos) {
  const doc = state.doc, isRow = (n) => n >= 1 && n <= doc.lines && /^\s*\|/.test(doc.line(n).text);
  const n = doc.lineAt(pos).number; if (!isRow(n)) return null;
  let a = n, b = n; while (isRow(a - 1)) a--; while (isRow(b + 1)) b++;
  return { a, b };
}
export async function tableEditDialog() {
  const v = activeView(); if (!v) return;
  const at = tableAt(v.state, v.state.selection.main.head);
  let grid, aligns, from, to, isNew = false;
  if (at) {
    const lines = []; for (let k = at.a; k <= at.b; k++) lines.push(v.state.doc.line(k).text);
    const sepIdx = lines.findIndex((l, i) => i > 0 && /^\s*\|?\s*:?-{2,}/.test(l));
    const rows = lines.filter((_, i) => i !== sepIdx).map(splitRow);
    aligns = sepIdx > 0 ? splitRow(lines[sepIdx]).map(alignOf) : [];
    grid = rows.map(r => r.map(c => c.replace(/<br\s*\/?>/gi, '\n')));
    from = v.state.doc.line(at.a).from; to = v.state.doc.line(at.b).to;
  } else { isNew = true; grid = [['항목', '내용', '비고'], ['', '', ''], ['', '', '']]; aligns = []; const s = v.state.selection.main; from = to = s.head; }
  const cols = () => Math.max(1, ...grid.map(r => r.length));
  grid = grid.map(r => Array.from({ length: cols() }, (_, c) => r[c] ?? ''));
  aligns = Array.from({ length: cols() }, (_, c) => aligns[c] || '');
  let cur = { r: 0, c: 0 };
  const box = h('div.te-grid');
  const focusCell = () => setTimeout(() => box.querySelector(`[data-r="${cur.r}"][data-c="${cur.c}"]`)?.focus(), 0);
  const draw = () => {
    const nC = cols();
    const head = h('tr', h('th.te-corner'), ...Array.from({ length: nC }, (_, c) => h('th',
      h('select.te-align', { title: '이 열 정렬', onchange: (e) => { aligns[c] = e.target.value; } }, [['', '기본'], ['left', '왼쪽'], ['center', '가운데'], ['right', '오른쪽']].map(([v2, l]) => h('option', { value: v2, selected: aligns[c] === v2 }, l))))));
    const rows = grid.map((row, r) => h('tr' + (r === 0 ? '.te-head' : ''), h('th.te-rn', r === 0 ? '머리' : String(r)),
      ...row.map((val, c) => h('td', h('textarea.te-cell', { rows: 1, 'data-r': r, 'data-c': c, value: val, spellcheck: 'false',
        onfocus: () => { cur = { r, c }; },
        oninput: (e) => { grid[r][c] = e.target.value; },
        onkeydown: (e) => {
          if (e.key === 'Tab') { e.preventDefault(); let { r: rr, c: cc } = cur; if (e.shiftKey) { cc--; if (cc < 0) { rr--; cc = cols() - 1; } } else { cc++; if (cc >= cols()) { rr++; cc = 0; if (rr >= grid.length) { grid.push(Array(cols()).fill('')); cur = { r: rr, c: cc }; draw(); focusCell(); return; } } } if (rr >= 0) { cur = { r: rr, c: cc }; focusCell(); } }
          else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); e.stopPropagation(); if (cur.r + 1 >= grid.length) { grid.push(Array(cols()).fill('')); draw(); } cur = { r: cur.r + 1, c: cur.c }; focusCell(); }
        },
        onpaste: (e) => { const t = (e.clipboardData && e.clipboardData.getData('text/plain')) || ''; if (!/[\t\n]/.test(t.replace(/\n$/, ''))) return; e.preventDefault();
          const lines = t.replace(/\r/g, '').replace(/\n$/, '').split('\n').map(l => l.split('\t'));
          lines.forEach((ln, i) => ln.forEach((v2, j) => { const rr = cur.r + i, cc = cur.c + j; while (grid.length <= rr) grid.push(Array(cols()).fill('')); if (cc >= cols()) { grid.forEach(rw => { while (rw.length <= cc) rw.push(''); }); aligns.push(''); } grid[rr][cc] = v2.trim(); }));
          draw(); focusCell(); } })))));
    box.replaceChildren(h('table.te-table', h('thead', head), h('tbody', rows)));
  };
  const op = (fn) => () => { fn(); grid = grid.map(r => Array.from({ length: cols() }, (_, c) => r[c] ?? '')); while (aligns.length < cols()) aligns.push(''); aligns.length = cols(); draw(); focusCell(); };
  const tools = h('div.te-tools',
    h('span.muted', '행'), h('button.btn.small', { type: 'button', onclick: op(() => { grid.splice(cur.r, 0, Array(cols()).fill('')); }) }, '위에 넣기'), h('button.btn.small', { type: 'button', onclick: op(() => { grid.splice(cur.r + 1, 0, Array(cols()).fill('')); cur.r++; }) }, '아래에 넣기'),
    h('button.btn.small', { type: 'button', onclick: op(() => { if (grid.length > 1) { grid.splice(cur.r, 1); cur.r = Math.min(cur.r, grid.length - 1); } }) }, '지우기'),
    h('button.btn.small', { type: 'button', title: '행 위로', onclick: op(() => { if (cur.r > 0) { [grid[cur.r - 1], grid[cur.r]] = [grid[cur.r], grid[cur.r - 1]]; cur.r--; } }) }, '↑'), h('button.btn.small', { type: 'button', title: '행 아래로', onclick: op(() => { if (cur.r < grid.length - 1) { [grid[cur.r + 1], grid[cur.r]] = [grid[cur.r], grid[cur.r + 1]]; cur.r++; } }) }, '↓'),
    h('span.muted', ' 열'), h('button.btn.small', { type: 'button', onclick: op(() => { grid.forEach(r => r.splice(cur.c, 0, '')); aligns.splice(cur.c, 0, ''); }) }, '왼쪽에 넣기'), h('button.btn.small', { type: 'button', onclick: op(() => { grid.forEach(r => r.splice(cur.c + 1, 0, '')); aligns.splice(cur.c + 1, 0, ''); cur.c++; }) }, '오른쪽에 넣기'),
    h('button.btn.small', { type: 'button', onclick: op(() => { if (cols() > 1) { grid.forEach(r => r.splice(cur.c, 1)); aligns.splice(cur.c, 1); cur.c = Math.min(cur.c, cols() - 1); } }) }, '지우기'),
    h('button.btn.small', { type: 'button', title: '열 왼쪽으로', onclick: op(() => { const c = cur.c; if (c > 0) { grid.forEach(r => { [r[c - 1], r[c]] = [r[c], r[c - 1]]; }); [aligns[c - 1], aligns[c]] = [aligns[c], aligns[c - 1]]; cur.c--; } }) }, '←'), h('button.btn.small', { type: 'button', title: '열 오른쪽으로', onclick: op(() => { const c = cur.c; if (c < cols() - 1) { grid.forEach(r => { [r[c + 1], r[c]] = [r[c], r[c + 1]]; }); [aligns[c + 1], aligns[c]] = [aligns[c], aligns[c + 1]]; cur.c++; } }) }, '→'));
  draw();
  let pad = true;
  const ok = await dialog({ title: isNew ? '새 표 만들기' : '표 편집', className: 'te-dialog', body: h('div.te-wrap', tools, box,
      h('label.check', h('input', { type: 'checkbox', checked: true, onchange: (e) => { pad = e.target.checked; } }), h('span', '칸 너비 맞춰 보기 좋게 적기 (한글 폭 반영)')),
      h('p.muted.small', 'Tab·Shift+Tab으로 칸 이동, Enter는 아래 칸(마지막 행에서는 새 행), Shift+Enter는 칸 안 줄바꿈(<br>). 엑셀에서 여러 칸을 복사해 붙이면 칸마다 들어가고 모자란 행·열은 늘어납니다.')),
    buttons: [{ label: '취소', value: false }, { label: isNew ? '표 넣기' : '바꾸기', value: true, primary: true }], focusSel: 'textarea.te-cell' });
  if (!ok) return;
  const md = toMarkdown(grid, aligns, { pad });
  const ins = isNew ? (from > 0 && v.state.doc.lineAt(from).text.trim() ? '\n\n' : '') + md + '\n' : md;
  v.dispatch({ changes: { from, to, insert: ins }, userEvent: 'input' }); v.focus();
  toast(isNew ? '표를 넣었습니다' : '표를 고쳤습니다 — Ctrl+Z로 되돌릴 수 있습니다', { ms: 1800 });
}
