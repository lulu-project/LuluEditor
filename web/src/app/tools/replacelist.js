// 바꾸기 목록: 자주 하는 찾아 바꾸기 여러 개를 저장해 두고 한 번에 실행(Ctrl+Z 한 번에 모두 되돌림)
import { settings, saveSettings } from '../store.js';
import { h, dialog, toast } from '../util.js';
import { activeView } from '../core.js';
import { saveJson, loadJson, uid } from './jsonio.js';

export function lists() {
  if (!Array.isArray(settings.replaceLists) || !settings.replaceLists.length) {
    settings.replaceLists = [{ id: 'rl-1', name: '표기 통일(예시)', rows: [
      { find: '스타트업', repl: '창업기업', regex: false, cs: true },
      { find: '(\\d) %', repl: '$1%', regex: true, cs: true },
      { find: '  +', repl: ' ', regex: true, cs: true }] }];
    saveSettings();
  }
  return settings.replaceLists;
}
function rx(row) {
  if (!row.find) return null;
  try { return new RegExp(row.regex ? row.find : row.find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g' + (row.cs ? '' : 'i') + 'u'); } catch { return 'bad'; }
}
// 목록을 차례로 적용한 결과와 줄마다 바뀐 개수
export function applyList(text, rows) {
  const counts = [];
  for (const r of rows) {
    const re = rx(r);
    if (!re || re === 'bad') { counts.push(re === 'bad' ? -1 : 0); continue; }
    const mm = text.match(re), n = mm ? mm.length : 0;
    if (n) text = r.regex ? text.replace(re, r.repl.replace(/\\n/g, '\n').replace(/\\t/g, '\t')) : text.replace(re, () => r.repl);
    counts.push(n);
  }
  return { text, counts };
}
export async function replaceListDialog() {
  const v = activeView(); if (!v) return;
  const all = JSON.parse(JSON.stringify(lists()));
  let cur = all.find(l => l.id === settings.replaceListActive) || all[0];
  const sel = v.state.selection.main;
  const scopeSel = !sel.empty;
  const src = scopeSel ? v.state.sliceDoc(sel.from, sel.to) : v.state.doc.toString();
  const body = h('div.rl-wrap'); const total = h('span.mg-count');
  const draw = () => {
    const { counts } = applyList(src, cur.rows);
    const n = counts.reduce((a, c) => a + Math.max(0, c), 0);
    total.textContent = `${scopeSel ? '선택 영역' : '문서 전체'}에서 ${n}곳이 바뀝니다`;
    const row = (r, i) => h('tr',
      h('td', h('input.field', { type: 'text', value: r.find, 'aria-label': '찾을 말', oninput: (e) => { r.find = e.target.value; upd(); } })),
      h('td', h('input.field', { type: 'text', value: r.repl, 'aria-label': '바꿀 말', oninput: (e) => { r.repl = e.target.value; upd(); } })),
      h('td.c', h('input', { type: 'checkbox', checked: r.regex, title: '정규식', 'aria-label': '정규식', onchange: (e) => { r.regex = e.target.checked; upd(); } })),
      h('td.c', h('input', { type: 'checkbox', checked: r.cs, title: '대소문자 구분', 'aria-label': '대소문자 구분', onchange: (e) => { r.cs = e.target.checked; upd(); } })),
      h('td.c.rl-n', counts[i] < 0 ? '식 오류' : String(counts[i])),
      h('td.c', h('button.icon-btn', { type: 'button', title: '위로', disabled: i === 0, onclick: () => { cur.rows.splice(i - 1, 0, cur.rows.splice(i, 1)[0]); draw(); } }, '↑'),
        h('button.icon-btn', { type: 'button', title: '줄 지우기', onclick: () => { cur.rows.splice(i, 1); draw(); } }, '✕')));
    let t; const upd = () => { clearTimeout(t); t = setTimeout(() => { const { counts: c } = applyList(src, cur.rows); body.querySelectorAll('.rl-n').forEach((td, i) => { td.textContent = c[i] < 0 ? '식 오류' : String(c[i]); }); total.textContent = `${scopeSel ? '선택 영역' : '문서 전체'}에서 ${c.reduce((a, x) => a + Math.max(0, x), 0)}곳이 바뀝니다`; }, 150); };
    body.replaceChildren(
      h('div.inline', h('select.field', { 'aria-label': '바꾸기 목록', onchange: (e) => { cur = all.find(l => l.id === e.target.value); draw(); } }, all.map(l => h('option', { value: l.id, selected: l === cur }, l.name))),
        h('button.btn.small', { type: 'button', onclick: () => { const l = { id: uid('rl'), name: `바꾸기 목록 ${all.length + 1}`, rows: [{ find: '', repl: '', regex: false, cs: true }] }; all.push(l); cur = l; draw(); } }, '새 목록'),
        h('button.btn.small', { type: 'button', disabled: all.length < 2, onclick: () => { all.splice(all.indexOf(cur), 1); cur = all[0]; draw(); } }, '지우기'),
        h('button.btn.small', { type: 'button', onclick: async () => { const it = await loadJson('lulu-replace-lists'); if (it) { for (const l of it) all.push({ id: uid('rl'), name: l.name || '가져온 목록', rows: (l.rows || []).map(r => ({ find: String(r.find || ''), repl: String(r.repl || ''), regex: !!r.regex, cs: r.cs !== false })) }); cur = all[all.length - 1]; draw(); } } }, 'JSON 불러오기…'),
        h('button.btn.small', { type: 'button', onclick: () => saveJson('바꾸기목록.json', 'lulu-replace-lists', all) }, 'JSON으로 저장…')),
      h('label.pr-name', h('span', '이름'), h('input.field', { type: 'text', value: cur.name, oninput: (e) => { cur.name = e.target.value; } })),
      h('div.rl-scroll', h('table.rl-table', h('thead', h('tr', h('th', '찾을 말'), h('th', '바꿀 말'), h('th', '정규식'), h('th', 'Aa'), h('th', '바뀜'), h('th', ''))), h('tbody', cur.rows.map(row)))),
      h('div.inline', h('button.btn.small', { type: 'button', onclick: () => { cur.rows.push({ find: '', repl: '', regex: false, cs: true }); draw(); } }, '+ 줄 더하기'), total),
      h('p.muted.small', '위에서부터 차례로 바꿉니다. 정규식에서는 $1처럼 묶은 부분을 쓰고, \\n은 줄바꿈입니다. 실행한 뒤 Ctrl+Z 한 번이면 전부 되돌아갑니다.'));
  };
  draw();
  const ok = await dialog({ title: '바꾸기 목록', className: 'rl-dialog', body, buttons: [{ label: '닫기', value: 'close' }, { label: '저장만', value: 'save' }, { label: scopeSel ? '고른 부분에 실행' : '문서에 실행', value: 'run', primary: true }] });
  settings.replaceLists = all.map(l => ({ ...l, name: (l.name || '').trim() || '이름 없음', rows: l.rows.filter(r => r.find) }));
  settings.replaceListActive = cur.id; saveSettings();
  if (ok !== 'run') return;
  const { text, counts } = applyList(src, cur.rows.filter(r => r.find));
  const n = counts.reduce((a, c) => a + Math.max(0, c), 0);
  if (!n || text === src) { toast('바꿀 곳이 없습니다'); return; }
  const from = scopeSel ? sel.from : 0, to = scopeSel ? sel.to : v.state.doc.length;
  v.dispatch({ changes: { from, to, insert: text }, userEvent: 'input.replace' });
  toast(`${n}곳을 바꿨습니다 — Ctrl+Z 한 번이면 모두 되돌아갑니다`, { kind: 'ok' });
}
