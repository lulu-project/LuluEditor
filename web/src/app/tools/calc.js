// 계산기: 식 계산(천 단위 쉼표·%·괄호·거듭제곱), 선택한 식 바로 계산
import { settings, saveSettings } from '../store.js';
import { h, dialog, toast } from '../util.js';
import { activeView } from '../core.js';

// 식을 읽어 값을 냄(eval을 쓰지 않는 직접 해석)
export function evaluate(src) {
  const s = String(src).replace(/[×xX＊]/g, '*').replace(/[÷／]/g, '/').replace(/[－−]/g, '-').replace(/＋/g, '+').replace(/[（]/g, '(').replace(/[）]/g, ')').replace(/(원|개|명|건|회|%p)(?=\s|[-+*/)^]|$)/g, '').replace(/=\s*$/, '');
  let i = 0;
  const ws = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  const num = () => {
    ws(); const m = /^(\d{1,3}(,\d{3})+|\d+)(\.\d+)?|^\.\d+/.exec(s.slice(i));
    if (!m) throw new Error('숫자가 와야 할 자리');
    i += m[0].length; let v = parseFloat(m[0].replace(/,/g, ''));
    ws(); if (s[i] === '%') { i++; v /= 100; }
    ws(); if (s[i] === '만') { i++; v *= 1e4; } else if (s[i] === '억') { i++; v *= 1e8; } else if (s[i] === '천') { i++; v *= 1e3; }
    return v;
  };
  const atom = () => { ws(); if (s[i] === '(') { i++; const v = add(); ws(); if (s[i] !== ')') throw new Error('괄호가 닫히지 않음'); i++; ws(); if (s[i] === '%') { i++; return v / 100; } return v; } if (s[i] === '-') { i++; return -atom(); } if (s[i] === '+') { i++; return atom(); } return num(); };
  const pow = () => { const b = atom(); ws(); if (s[i] === '^' || (s[i] === '*' && s[i + 1] === '*')) { i += s[i] === '^' ? 1 : 2; return Math.pow(b, pow()); } return b; };
  const mul = () => { let v = pow(); for (;;) { ws(); const c = s[i]; if (c === '*' || c === '/') { i++; const r = pow(); if (c === '/' && r === 0) throw new Error('0으로 나눌 수 없음'); v = c === '*' ? v * r : v / r; } else return v; } };
  const add = () => { let v = mul(); for (;;) { ws(); const c = s[i]; if (c === '+' || c === '-') { i++; const r = mul(); v = c === '+' ? v + r : v - r; } else return v; } };
  if (!s.trim()) throw new Error('식이 비어 있음');
  const v = add(); ws();
  if (i < s.length) throw new Error(`‘${s.slice(i, i + 6)}’을(를) 읽지 못함`);
  if (!isFinite(v)) throw new Error('계산할 수 없는 값');
  return v;
}
export function fmtNum(v) {
  const r = Math.round(v * 1e10) / 1e10;
  const [a, b] = String(Math.abs(r)).includes('e') ? [r.toFixed(10)] : String(r).split('.');
  const intPart = a.replace('-', '').replace(/\B(?=(\d{3})+(?!\d))/g, settings.calcComma === false ? '' : ',');
  return (r < 0 ? '-' : '') + intPart + (b ? '.' + b.replace(/0+$/, '') : '');
}
// 고른 식(없으면 커서가 있는 줄) 계산 → ‘ = 결과’를 뒤에 붙임
export function calcSelection() {
  const v = activeView(); if (!v) return;
  const st = v.state, sel = st.selection.main;
  let from, to, expr;
  if (!sel.empty) { from = sel.from; to = sel.to; expr = st.sliceDoc(from, to); }
  else { const line = st.doc.lineAt(sel.head); from = line.from; to = sel.head; expr = st.sliceDoc(from, to).replace(/^.*[^\d\s.,+\-*/×÷^()%만억천원]\s*/, ''); from = to - expr.length; }
  let val;
  try { val = evaluate(expr); } catch (e) { toast('계산하지 못했습니다: ' + e.message, { kind: 'warn' }); return; }
  const res = fmtNum(val), ends = /=\s*$/.test(expr);
  const ins = ends ? (/\s$/.test(expr) ? '' : ' ') + res : ' = ' + res;
  v.dispatch({ changes: { from: to, insert: ins }, selection: { anchor: to + ins.length }, userEvent: 'input' });
  pushHistory(expr.replace(/=\s*$/, '').trim(), res);
  toast(`${res}`, { ms: 2200, action: { label: '결과 복사', run: () => navigator.clipboard.writeText(res.replace(/,/g, '')) } });
}
function pushHistory(expr, res) {
  const hist = (settings.calcHistory || []).filter(x => x.expr !== expr);
  hist.unshift({ expr, res }); settings.calcHistory = hist.slice(0, 20); saveSettings();
}
export function calcDialog() {
  const v = activeView();
  const sel = v ? v.state.sliceDoc(v.state.selection.main.from, v.state.selection.main.to) : '';
  const inp = h('input.field.calc-in', { type: 'text', value: sel && /\d/.test(sel) ? sel.replace(/=\s*$/, '') : '', placeholder: '예: 1,250,000 * 3 + 15%  /  (12 + 8) / 4  /  2^10', 'aria-label': '계산식' });
  const res = h('div.calc-res', { 'aria-live': 'polite' });
  const hist = h('div.calc-hist');
  let last = null;
  const draw = () => {
    try { last = fmtNum(evaluate(inp.value)); res.textContent = '= ' + last; res.classList.remove('err'); }
    catch (e) { last = null; res.textContent = inp.value.trim() ? e.message : '식을 넣으세요'; res.classList.add('err'); }
    hist.replaceChildren(...(settings.calcHistory || []).slice(0, 8).map(x => h('button.calc-h', { type: 'button', title: '이 식 다시 쓰기', onclick: () => { inp.value = x.expr; draw(); inp.focus(); } }, h('span', x.expr), h('b', '= ' + x.res))));
  };
  inp.addEventListener('input', draw); draw();
  const put = (withExpr) => { if (!last || !v) return false; const t = withExpr ? `${inp.value.trim()} = ${last}` : last; const s = v.state.selection.main; v.dispatch({ changes: { from: s.from, to: s.to, insert: t }, selection: { anchor: s.from + t.length }, userEvent: 'input' }); pushHistory(inp.value.trim(), last); return true; };
  return dialog({
    title: '계산기', className: 'calc-dialog', focusSel: 'input.calc-in',
    body: h('div.calc-wrap', inp, res,
      h('div.calc-btns',
        h('button.btn.small', { type: 'button', onclick: () => { if (last) { navigator.clipboard.writeText(last.replace(/,/g, '')); pushHistory(inp.value.trim(), last); toast('결과를 복사했습니다'); } } }, '결과 복사'),
        h('button.btn.small', { type: 'button', onclick: () => { if (put(true)) document.querySelector('.calc-dialog .modal-buttons .btn')?.click(); } }, '식과 결과 넣기')),
      h('div.dt-label', '최근 계산'), hist,
      h('p.muted.small', '× ÷ 기호, 천 단위 쉼표, %(예: 200,000 * 15%), 거듭제곱(^), 괄호, ‘만·억’(예: 3억 / 12)을 씁니다. 문서에서 식을 고르고 Alt+Shift+= 를 누르면 바로 ‘= 결과’가 붙습니다.')),
    buttons: [{ label: '닫기', value: false }, { label: '결과 넣기', value: true, primary: true }]
  }).then((ok) => { if (ok) put(false); });
}
