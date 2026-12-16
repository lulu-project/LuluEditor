// 간이 메일머지: 문서의 {{필드}} 자리에 값을 넣어 여러 벌(최대 10벌) 만들기 — CSV 없이 창에서 바로 입력
import { settings, saveSettings } from '../store.js';
import { h, dialog, toast, promptBox } from '../util.js';
import { activeView, activeDoc, getText, newUntitled } from '../core.js';

export const MAX_SETS = 10;
const FIELD_RE = /\{\{\s*([^{}\n]{1,30}?)\s*\}\}/g;
export function fieldsOf(text) { const out = []; for (const m of text.matchAll(FIELD_RE)) if (!out.includes(m[1])) out.push(m[1]); return out; }
// 한 벌 채우기(빈 값은 {{필드}} 그대로 두거나 지움)
export function fill(text, vals, { keepEmpty = true } = {}) {
  return text.replace(FIELD_RE, (m, k) => { const v = vals[k]; return v != null && v !== '' ? v : (keepEmpty ? m : ''); });
}
const stem = (n) => String(n || '문서').replace(/\.[^.]+$/, '');
const safe = (s) => String(s).replace(/[\\/:*?"<>|\n]+/g, ' ').trim().slice(0, 30);

// 커서 자리에 {{필드}} 넣기
export async function insertField() {
  const v = activeView(); if (!v) return;
  const name = await promptBox('필드 넣기', '필드 이름 (예: 이름, 기관명, 날짜)', '이름'); if (!name || !name.trim()) return;
  const t = `{{${name.trim()}}}`, s = v.state.selection.main;
  v.dispatch({ changes: { from: s.from, to: s.to, insert: t }, selection: { anchor: s.from + t.length }, userEvent: 'input' }); v.focus();
}

export async function mailMergeDialog() {
  const d = activeDoc(), v = activeView(); if (!d || !v) return;
  const text = getText(d);
  const fields = fieldsOf(text);
  if (!fields.length) {
    const r = await dialog({ title: '간이 메일머지', body: h('div', h('p', '문서에 바꿀 자리가 없습니다. 바꿀 자리에 {{이름}}, {{기관명}}처럼 중괄호 두 개로 필드 이름을 넣으세요.'), h('p.muted.small', '예: “{{이름}} 님께, {{기관명}}에서 요청하신 자료를 보내드립니다.”')),
      buttons: [{ label: '닫기', value: false }, { label: '커서 자리에 필드 넣기…', value: true, primary: true }] });
    if (r) insertField();
    return;
  }
  // 지난번 값(문서마다 기억)
  const key = d.path || d.name;
  const saved = (settings.mergeValues || {})[key] || {};
  let n = Math.min(MAX_SETS, Math.max(1, saved.n || 1));
  const vals = Array.from({ length: MAX_SETS }, (_, c) => Object.fromEntries(fields.map(f => [f, ((saved.v || [])[c] || {})[f] || ''])));
  const opt = { out: 'tabs', keepEmpty: true, sep: 'line', ...(settings.mergeOpts || {}) };
  let pv = 0;
  const grid = h('div.mm-scroll'), prev = h('pre.mm-prev'), outs = h('div.mm-outs');
  const drawPrev = () => { prev.textContent = fill(text, vals[pv], opt); };
  const drawGrid = () => {
    const head = h('tr', h('th.mm-f', '필드'), ...Array.from({ length: n }, (_, c) => h('th' + (c === pv ? '.on' : ''), { title: '이 벌 미리 보기', onclick: () => { pv = c; drawGrid(); drawPrev(); } }, `${c + 1}`)));
    const rows = fields.map((f, r) => h('tr', h('th.mm-f', `{{${f}}}`), ...Array.from({ length: n }, (_, c) => h('td', h('input.field', {
      type: 'text', value: vals[c][f], 'aria-label': `${c + 1}번 ${f}`, 'data-r': r, 'data-c': c,
      onfocus: () => { if (pv !== c) { pv = c; body.querySelectorAll('.mm-table th[title]').forEach((th, i) => th.classList.toggle('on', i === c)); drawPrev(); } },
      oninput: (e) => { vals[c][f] = e.target.value; if (c === pv) drawPrev(); },
      onpaste: (e) => {   // 엑셀에서 여러 칸을 복사해 붙이면 칸마다 나눠 넣기
        const t = (e.clipboardData && e.clipboardData.getData('text/plain')) || '';
        if (!/[\t\n]/.test(t.replace(/\n$/, ''))) return;
        e.preventDefault();
        const lines = t.replace(/\r/g, '').replace(/\n$/, '').split('\n');
        lines.forEach((ln, i) => ln.split('\t').forEach((cell, j) => { const rr = r + i, cc = c + j; if (rr < fields.length && cc < MAX_SETS) { vals[cc][fields[rr]] = cell.trim(); if (cc + 1 > n) n = cc + 1; } }));
        drawGrid(); drawPrev();
      }
    })))));
    grid.replaceChildren(h('table.mm-table', h('thead', head), h('tbody', rows)));
    body.querySelector('.mm-add') && (body.querySelector('.mm-add').disabled = n >= MAX_SETS);
    body.querySelector('.mm-del') && (body.querySelector('.mm-del').disabled = n <= 1);
    body.querySelector('.mm-n') && (body.querySelector('.mm-n').textContent = `${n}벌`);
  };
  const radio = (k, val, label) => h('label.mg-radio', h('input', { type: 'radio', name: 'mm-' + k, checked: opt[k] === val, onchange: () => { opt[k] = val; } }), h('span', label));
  outs.append(
    h('div.mg-line', h('b', '결과'), radio('out', 'tabs', '벌마다 새 탭'), radio('out', 'one', '한 문서에 이어서'), radio('out', 'pdf', 'PDF 하나로(벌마다 새 쪽)'), radio('out', 'here', '지금 문서에서 바로 바꾸기(1번만)')),
    h('div.mg-line', h('b', '사이'), radio('sep', 'line', '구분선'), radio('sep', 'blank', '빈 줄만'), h('small.muted', '— ‘한 문서에 이어서’일 때')),
    h('label.check', h('input', { type: 'checkbox', checked: opt.keepEmpty, onchange: (e) => { opt.keepEmpty = e.target.checked; drawPrev(); } }), h('span', '비운 칸은 {{필드}} 그대로 두기', h('small', ' — 끄면 그 자리를 지움'))));
  const body = h('div.mm-wrap',
    h('div.inline', h('span.muted', `필드 ${fields.length}개 · `), h('span.mm-n', `${n}벌`),
      h('button.btn.small.mm-add', { type: 'button', onclick: () => { if (n < MAX_SETS) { n++; pv = n - 1; drawGrid(); drawPrev(); body.querySelector(`input[data-r="0"][data-c="${n - 1}"]`)?.focus(); } } }, '+ 한 벌 더'),
      h('button.btn.small.mm-del', { type: 'button', onclick: () => { if (n > 1) { n--; vals[n] = Object.fromEntries(fields.map(f => [f, ''])); pv = Math.min(pv, n - 1); drawGrid(); drawPrev(); } } }, '− 마지막 벌 빼기'),
      h('button.btn.small', { type: 'button', onclick: () => { for (const x of vals) for (const f of fields) x[f] = ''; drawGrid(); drawPrev(); } }, '모두 비우기')),
    grid,
    h('p.muted.small', `칸 사이는 Tab으로 옮겨 다닙니다. 엑셀에서 여러 칸을 복사해 붙이면 칸마다 나눠 들어갑니다(필드는 세로, 벌은 가로, 최대 ${MAX_SETS}벌). 값은 이 문서에 기억해 둡니다.`),
    h('div.dt-label', '미리 보기 (위 번호를 누르면 그 벌)'), prev, outs);
  drawGrid(); drawPrev();
  const ok = await dialog({ title: '간이 메일머지', className: 'mm-dialog', body, focusSel: 'input.field', buttons: [{ label: '닫기', value: false }, { label: '만들기', value: true, primary: true }] });
  // 값 기억
  const mv = settings.mergeValues || {}; mv[key] = { n, v: vals.slice(0, n) }; settings.mergeValues = mv; settings.mergeOpts = opt; saveSettings();
  if (!ok) return;
  const sets = vals.slice(0, n).filter(x => fields.some(f => x[f] !== ''));
  if (!sets.length) { toast('값을 하나 이상 넣으세요', { kind: 'warn' }); return; }
  const outsTxt = sets.map(x => fill(text, x, opt));
  const nameOf = (x, i) => `${stem(d.name)}_${safe(x[fields[0]]) || i + 1}`;
  if (opt.out === 'here') {
    v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: outsTxt[0] }, userEvent: 'input' });
    toast('지금 문서의 필드를 바꿨습니다 — Ctrl+Z로 되돌릴 수 있습니다', { kind: 'ok' });
  } else if (opt.out === 'tabs') {
    const md = d.lang === 'markdown';
    sets.forEach((x, i) => newUntitled(outsTxt[i], nameOf(x, i) + (md ? '.md' : '.txt')));
    toast(`${sets.length}개 탭으로 만들었습니다`, { kind: 'ok' });
  } else if (opt.out === 'one') {
    const sep = opt.sep === 'line' ? '\n\n' + '─'.repeat(40) + '\n\n' : '\n\n';
    newUntitled(outsTxt.map(t => t.replace(/\s+$/, '')).join(sep) + '\n', `${stem(d.name)}_메일머지_${sets.length}벌${d.lang === 'markdown' ? '.md' : '.txt'}`);
    toast(`${sets.length}벌을 한 문서로 만들었습니다`, { kind: 'ok' });
  } else {
    const { buildMergedHtml, printHtmlWeb } = await import('../preview.js');
    const { native } = await import('../native.js');
    const html = await buildMergedHtml(outsTxt.map((t, i) => ({ text: t, lang: d.lang, name: nameOf(sets[i], i) })), { title: `${stem(d.name)}_메일머지`, newPage: true });
    if (native && native.pdfHtml) { const p = await native.pdfHtml(html, `${stem(d.name)}_메일머지_${sets.length}벌.pdf`, { pageNumbers: false }); if (p) { toast(`${sets.length}벌을 PDF 하나로 저장했습니다`, { kind: 'ok' }); if (settings.openAfterExport) (await import('../core.js')).openSaved(p); } }
    else await printHtmlWeb(html, true);
  }
}
