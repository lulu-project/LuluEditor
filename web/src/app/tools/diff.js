// 문서 비교: 두 글을 나란히 놓고 달라진 곳을 색으로(줄 안에서는 글자 단위), 바뀐 곳마다 되돌리기
import { diffLines, diffChars } from 'diff';
import { h, dialog, toast } from '../util.js';
import { app, getText, activeDoc, docById } from '../core.js';

const escH = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
// 줄 단위 묶음(hunk) 만들기: [{same:[...]}|{del:[...], add:[...]}]
export function hunks(a, b) {
  const parts = diffLines(a.replace(/\r\n?/g, '\n'), b.replace(/\r\n?/g, '\n'));
  const out = [];
  const lines = (v) => { const l = v.split('\n'); if (l[l.length - 1] === '') l.pop(); return l; };
  for (const p of parts) {
    const ls = lines(p.value);
    if (!p.added && !p.removed) out.push({ same: ls });
    else { let last = out[out.length - 1]; if (!last || last.same) { last = { del: [], add: [] }; out.push(last); } (p.added ? last.add : last.del).push(...ls); }
  }
  return out;
}
function charMarks(x, y) {
  if (x.length + y.length > 4000) return [escH(x), escH(y)];
  let L = '', R = '';
  for (const p of diffChars(x, y)) { const v = escH(p.value); if (p.added) R += `<ins>${v}</ins>`; else if (p.removed) L += `<del>${v}</del>`; else { L += v; R += v; } }
  return [L, R];
}
// 비교할 글 고르기 → 결과 창
export async function compareDialog() {
  const d = activeDoc();
  const srcs = [];
  for (const x of app.docs) srcs.push({ key: 'doc:' + x.id, label: x.name, get: () => getText(x), doc: x });
  for (const x of app.docs) if (!x.untitled && x.savedText != null && x.dirty) srcs.push({ key: 'saved:' + x.id, label: `${x.name} (마지막 저장본)`, get: () => x.savedText });
  srcs.push({ key: 'clip', label: '클립보드의 글', get: () => navigator.clipboard.readText() });
  if (srcs.length < 2) { toast('비교하려면 문서가 둘 이상 열려 있거나 클립보드에 글이 있어야 합니다', { kind: 'warn' }); return; }
  const defA = d && d.dirty && !d.untitled ? 'saved:' + d.id : (app.docs.find(x => x !== d) ? 'doc:' + app.docs.find(x => x !== d).id : 'clip');
  const defB = d ? 'doc:' + d.id : srcs[0].key;
  const sel = (def, label) => h('select.field', { 'aria-label': label }, srcs.map(s => h('option', { value: s.key, selected: s.key === def }, s.label)));
  const sa = sel(defA, '원래 글'), sb = sel(defB, '고친 글');
  const ok = await dialog({ title: '문서 비교', body: h('div.cmp-pick', h('label', h('span', '원래 글 (왼쪽)'), sa), h('label', h('span', '고친 글 (오른쪽)'), sb), h('p.muted.small', '오른쪽이 열린 문서이면 바뀐 곳마다 ‘원래대로’를 눌러 왼쪽 글로 되돌릴 수 있습니다.')),
    buttons: [{ label: '취소', value: false }, { label: '비교', value: true, primary: true }] });
  if (!ok) return;
  const A = srcs.find(s => s.key === sa.value), B = srcs.find(s => s.key === sb.value);
  let ta, tb;
  try { ta = await A.get(); tb = await B.get(); } catch { toast('클립보드를 읽지 못했습니다', { kind: 'error' }); return; }
  showDiff(ta, tb, { left: A.label, right: B.label, docB: B.doc || null });
}
export function showDiff(ta, tb, { left = '원래 글', right = '고친 글', docB = null, title = '문서 비교', buttons } = {}) {
  const body = h('div.cmp-wrap'); let cur = -1;
  const draw = () => {
    const hs = hunks(ta, tb);
    let nl = 0, nr = 0, adds = 0, dels = 0, rows = '', hi = 0;
    const ctx = 3;
    hs.forEach((x, k) => {
      if (x.same) {
        const L = x.same.length, showAll = L <= ctx * 2 + 1 || hs.length === 1;
        x.same.forEach((ln, j) => {
          nl++; nr++;
          if (showAll || (k > 0 && j < ctx) || (k < hs.length - 1 && j >= L - ctx)) rows += `<tr><td class="n">${nl}</td><td>${escH(ln) || '&nbsp;'}</td><td class="n">${nr}</td><td>${escH(ln) || '&nbsp;'}</td></tr>`;
          else if (j === ctx && k > 0 || (k === 0 && j === 0 && !showAll)) rows += `<tr class="gap"><td colspan="4">⋯ 같은 줄 ${L - (k > 0 ? ctx : 0) - (k < hs.length - 1 ? ctx : 0)}줄 ⋯</td></tr>`;
        });
      } else {
        const n = Math.max(x.del.length, x.add.length); dels += x.del.length; adds += x.add.length;
        for (let j = 0; j < n; j++) {
          const a = x.del[j], b = x.add[j];
          const [L, R] = a != null && b != null ? charMarks(a, b) : [a != null ? escH(a) : '', b != null ? escH(b) : ''];
          rows += `<tr class="chg" data-h="${hi}"${j === 0 ? ` id="cmp-h${hi}"` : ''}><td class="n">${a != null ? ++nl : ''}</td><td class="${a != null ? 'del' : 'none'}">${L || (a != null ? '&nbsp;' : '')}</td><td class="n">${b != null ? ++nr : ''}</td><td class="${b != null ? 'add' : 'none'}">${R || (b != null ? '&nbsp;' : '')}${j === 0 && docB ? `<button class="btn small cmp-revert" data-h="${hi}" type="button">원래대로</button>` : ''}</td></tr>`;
        }
        hi++;
      }
    });
    const table = h('div.cmp-scroll'); table.innerHTML = `<table class="cmp"><thead><tr><th></th><th>${escH(left)}</th><th></th><th>${escH(right)}</th></tr></thead><tbody>${rows || '<tr><td colspan="4" class="same-all">두 글이 같습니다</td></tr>'}</tbody></table>`;
    const go = (dir) => { if (!hi) return; cur = (cur + dir + hi) % hi; const el = table.querySelector('#cmp-h' + cur); if (el) { table.querySelectorAll('tr.cur').forEach(t => t.classList.remove('cur')); table.querySelectorAll(`tr[data-h="${cur}"]`).forEach(t => t.classList.add('cur')); el.scrollIntoView({ block: 'center' }); } };
    table.addEventListener('click', (e) => {
      const b = e.target.closest('.cmp-revert'); if (!b || !docB) return;
      const k = +b.dataset.h; const hs2 = hunks(ta, tb); let idx = -1, out = [];
      for (const x of hs2) { if (x.same) out.push(...x.same); else { idx++; out.push(...(idx === k ? x.del : x.add)); } }
      const nt = out.join('\n') + (tb.endsWith('\n') ? '\n' : '');
      const p = app.panes.find(pp => pp.docId === docB.id); const view = p && p.view;
      if (view) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: nt }, userEvent: 'input' });
      tb = nt; draw(); toast('원래대로 되돌렸습니다 — 문서에서 Ctrl+Z로 다시 바꿀 수 있습니다', { ms: 2000 });
    });
    body.replaceChildren(h('div.cmp-bar', h('span.cmp-stat', h('span.del', `− ${dels}줄`), ' ', h('span.add', `+ ${adds}줄`), ` · 바뀐 곳 ${hi}군데`),
      h('button.btn.small', { type: 'button', disabled: !hi, onclick: () => go(-1) }, '↑ 이전'), h('button.btn.small', { type: 'button', disabled: !hi, onclick: () => go(1) }, '↓ 다음')), table);
  };
  draw();
  return dialog({ title, className: 'cmp-dialog', body, buttons: buttons || [{ label: '닫기', value: true, primary: true }] });
}
void docById;
