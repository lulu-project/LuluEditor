// 문서 틀(새 문서를 틀로 시작)과 글 조각(짧은 낱말로 불러 넣기)
import { settings, saveSettings } from '../store.js';
import { h, dialog, toast } from '../util.js';
import { activeView, activeDoc, getText, newUntitled } from '../core.js';
import { fmtDate, fmtTime, WEEK } from './datetime.js';
import { saveJson, loadJson, uid } from './jsonio.js';

export function templates() {
  if (!Array.isArray(settings.templates)) {
    settings.templates = [
      { id: 'tp-1', name: '상담일지', ext: 'txt', text: '상담일지\n상담일: {날짜}\n기업명: {기업명}\n\n상담내용\n① \n- \n② \n- \n\n향후계획\n① \n- \n' },
      { id: 'tp-2', name: '주간 회의록', ext: 'md', text: '# {회의명} 회의록\n\n- 일시: {날짜} {시각}\n- 장소: {장소}\n- 참석: {참석자}\n\n## 안건\n\n1. \n\n## 결정 사항\n\n- \n\n## 다음 할 일\n\n- \n' }
    ];
    saveSettings();
  }
  return settings.templates;
}
export function snippets() {
  if (!Array.isArray(settings.snippets)) {
    settings.snippets = [
      { id: 'sn-1', name: '오늘 날짜(요일)', abbr: ';날', text: '{날짜}' },
      { id: 'sn-2', name: '미기재', abbr: ';미', text: '미기재' }
    ];
    saveSettings();
  }
  return settings.snippets;
}
const AUTO = { '날짜': () => fmtDate(new Date()), '오늘': () => fmtDate(new Date()), '요일': () => WEEK[new Date().getDay()], '시각': () => fmtTime(new Date()), '연도': () => String(new Date().getFullYear()) };
const holes = (t) => [...new Set([...t.matchAll(/(?<!\{)\{([^{}\n]{1,20})\}(?!\})/g)].map(m => m[1]))];
// 빈칸 채우기: 날짜·시각은 자동, 나머지는 물어봄(빈칸 그대로 두려면 비움)
export async function fillHoles(text, title) {
  const ask = holes(text).filter(k => !AUTO[k]);
  const vals = {};
  if (ask.length) {
    const inputs = ask.map(k => h('input.field', { type: 'text', 'aria-label': k, placeholder: k }));
    const ok = await dialog({ title: title || '빈칸 채우기', className: 'tp-fill', focusSel: 'input.field',
      body: h('div.tp-grid', ...ask.flatMap((k, i) => [h('label', k), inputs[i]]), h('p.muted.small', '비워 두면 {이름} 표시를 그대로 둡니다.')),
      buttons: [{ label: '취소', value: false }, { label: '넣기', value: true, primary: true }] });
    if (!ok) return null;
    ask.forEach((k, i) => { if (inputs[i].value.trim()) vals[k] = inputs[i].value; });
  }
  return text.replace(/(?<!\{)\{([^{}\n]{1,20})\}(?!\})/g, (m, k) => AUTO[k] ? AUTO[k]() : (vals[k] ?? m));
}
export async function newFromTemplate() {
  const list = templates();
  if (!list.length) { toast('저장된 틀이 없습니다. ‘틀·글 조각 관리’에서 만드세요.'); return manageDialog('tp'); }
  let pick = list[0];
  const prev = h('pre.tp-prev');
  const items = h('div.tp-list');
  const draw = () => { items.replaceChildren(...list.map(t => h('button.tp-item' + (t === pick ? '.on' : ''), { type: 'button', onclick: () => { pick = t; draw(); }, ondblclick: () => document.querySelector('.tp-pick .modal-buttons .btn.primary')?.click() }, t.name))); prev.textContent = pick.text; };
  draw();
  const ok = await dialog({ title: '틀로 새 문서', className: 'tp-pick', body: h('div.tp-two', items, prev),
    buttons: [{ label: '틀 관리…', value: 'manage' }, { label: '취소', value: false }, { label: '새 문서로', value: true, primary: true }] });
  if (ok === 'manage') return manageDialog('tp');
  if (!ok) return;
  const text = await fillHoles(pick.text, pick.name + ' — 빈칸 채우기'); if (text == null) return;
  newUntitled(text);
  if (pick.ext === 'md') import('../commands.js').then(m => m.runCommand('lang-markdown'));
}
export async function saveAsTemplate() {
  const d = activeDoc(); if (!d) return;
  const name = (d.name || '새 틀').replace(/\.[^.]+$/, '');
  templates().push({ id: uid('tp'), name, ext: d.lang === 'markdown' ? 'md' : 'txt', text: getText(d) });
  saveSettings(); toast(`‘${name}’ 틀로 저장했습니다. 날짜 자리는 {날짜}처럼 바꿔 두면 자동으로 채워집니다.`, { kind: 'ok', ms: 4000, action: { label: '틀 관리', run: () => manageDialog('tp') } });
}
async function insertText(text) {
  const v = activeView(); if (!v) return;
  const t = await fillHoles(text); if (t == null) return;
  const s = v.state.selection.main;
  v.dispatch({ changes: { from: s.from, to: s.to, insert: t }, selection: { anchor: s.from + t.length }, userEvent: 'input' }); v.focus();
}
// 글 조각 고르기(찾기 칸 + 목록, Enter로 넣기)
export function snippetPicker() {
  const list = snippets();
  const q = h('input.field', { type: 'text', placeholder: '이름이나 줄임말로 찾기', 'aria-label': '글 조각 찾기' });
  const box = h('div.sn-list'); let idx = 0, shown = list;
  const draw = () => {
    const k = q.value.trim(); shown = list.filter(s => !k || s.name.includes(k) || (s.abbr || '').includes(k) || s.text.includes(k)); idx = Math.min(idx, Math.max(0, shown.length - 1));
    box.replaceChildren(...(shown.length ? shown.map((s, i) => h('button.sn-item' + (i === idx ? '.on' : ''), { type: 'button', onclick: () => { idx = i; done(); } }, h('b', s.name), s.abbr ? h('code', s.abbr) : null, h('span.muted', s.text.slice(0, 40).replace(/\n/g, ' ⏎ ')))) : [h('p.muted.small', '맞는 글 조각이 없습니다')]));
  };
  const done = () => document.querySelector('.sn-dialog .modal-buttons .btn.primary')?.click();
  q.addEventListener('input', () => { idx = 0; draw(); });
  q.addEventListener('keydown', (e) => { if (e.key === 'ArrowDown') { idx = Math.min(idx + 1, shown.length - 1); draw(); e.preventDefault(); } if (e.key === 'ArrowUp') { idx = Math.max(idx - 1, 0); draw(); e.preventDefault(); } });
  draw();
  const p = dialog({ title: '글 조각 넣기', className: 'sn-dialog', focusSel: 'input.field', body: h('div.sn-wrap', q, box, h('p.muted.small', '줄임말을 쓰고 Tab을 눌러도 바로 넣어집니다(예: ;날 + Tab).')),
    buttons: [{ label: '관리…', value: 'manage' }, { label: '닫기', value: false }, { label: '넣기', value: true, primary: true }] });
  p.then((r) => { if (r === 'manage') manageDialog('sn'); else if (r === true) { const s = shown[idx]; if (s) insertText(s.text); } });
}
// 줄임말 + Tab: 커서 앞 낱말이 글 조각 줄임말과 같으면 바꿔 넣음
export function expandAbbr(view) {
  const s = view.state.selection.main; if (!s.empty) return false;
  const line = view.state.doc.lineAt(s.head);
  const before = line.text.slice(0, s.head - line.from);
  const m = /(\S+)$/.exec(before); if (!m) return false;
  const sn = snippets().find(x => x.abbr && x.abbr === m[1]); if (!sn) return false;
  const from = s.head - m[1].length;
  fillHoles(sn.text).then(t => { if (t == null) return; view.dispatch({ changes: { from, to: s.head, insert: t }, selection: { anchor: from + t.length }, userEvent: 'input' }); });
  return true;
}
// 틀·글 조각 관리
export async function manageDialog(tab = 'tp') {
  const tps = JSON.parse(JSON.stringify(templates())), sns = JSON.parse(JSON.stringify(snippets()));
  let cur = null; const body = h('div.tpm-wrap');
  const draw = () => {
    const arr = tab === 'tp' ? tps : sns;
    if (!arr.includes(cur)) cur = arr[0] || null;
    const tabs = h('div.seg', [['tp', '문서 틀'], ['sn', '글 조각']].map(([k, l]) => h('button.seg-btn', { type: 'button', role: 'radio', 'aria-checked': String(tab === k), onclick: () => { tab = k; cur = null; draw(); } }, l)));
    const list = h('div.tp-list', arr.map(x => h('button.tp-item' + (x === cur ? '.on' : ''), { type: 'button', onclick: () => { cur = x; draw(); } }, x.name + (x.abbr ? `  ${x.abbr}` : ''))));
    const edit = cur ? h('div.tpm-edit',
      h('label.pr-name', h('span', '이름'), h('input.field', { type: 'text', value: cur.name, oninput: (e) => { cur.name = e.target.value; } })),
      tab === 'sn' ? h('label.pr-name', h('span', '줄임말'), h('input.field', { type: 'text', value: cur.abbr || '', placeholder: '예: ;서명 (줄임말 + Tab으로 넣기)', oninput: (e) => { cur.abbr = e.target.value.trim(); } })) :
        h('label.pr-name', h('span', '형식'), h('select.field', { onchange: (e) => { cur.ext = e.target.value; } }, h('option', { value: 'txt', selected: cur.ext !== 'md' }, '텍스트'), h('option', { value: 'md', selected: cur.ext === 'md' }, '마크다운'))),
      h('textarea.field.tpm-text', { rows: 12, spellcheck: 'false', oninput: (e) => { cur.text = e.target.value; } }, cur.text),
      h('p.muted.small', '{날짜} {요일} {시각} {연도}는 자동으로 채워지고, {기관명}처럼 다른 이름은 쓸 때 물어봅니다.')) : h('p.muted', '왼쪽에서 고르거나 새로 만드세요.');
    body.replaceChildren(tabs,
      h('div.inline',
        h('button.btn.small', { type: 'button', onclick: () => { const n = tab === 'tp' ? { id: uid('tp'), name: '새 틀', ext: 'txt', text: '' } : { id: uid('sn'), name: '새 글 조각', abbr: '', text: '' }; arr.push(n); cur = n; draw(); } }, '새로'),
        h('button.btn.small', { type: 'button', disabled: !cur, onclick: () => { const n = { ...JSON.parse(JSON.stringify(cur)), id: uid(tab), name: cur.name + ' 복사본' }; arr.push(n); cur = n; draw(); } }, '복제'),
        h('button.btn.small', { type: 'button', disabled: !cur, onclick: () => { arr.splice(arr.indexOf(cur), 1); cur = null; draw(); } }, '지우기'),
        h('button.btn.small', { type: 'button', onclick: async () => { const it = await loadJson(tab === 'tp' ? 'lulu-templates' : 'lulu-snippets'); if (it) { for (const x of it) arr.push({ ...x, id: uid(tab), name: String(x.name || '가져옴'), text: String(x.text || '') }); draw(); } } }, 'JSON 불러오기…'),
        h('button.btn.small', { type: 'button', onclick: () => saveJson(tab === 'tp' ? '문서틀.json' : '글조각.json', tab === 'tp' ? 'lulu-templates' : 'lulu-snippets', arr) }, 'JSON으로 저장…')),
      h('div.tp-two', list, edit));
  };
  draw();
  const ok = await dialog({ title: '틀·글 조각 관리', className: 'tpm-dialog', body, buttons: [{ label: '취소', value: false }, { label: '저장', value: true, primary: true }] });
  if (!ok) return;
  settings.templates = tps.map(t => ({ ...t, name: (t.name || '').trim() || '이름 없는 틀' }));
  settings.snippets = sns.map(t => ({ ...t, name: (t.name || '').trim() || '이름 없는 글 조각' }));
  saveSettings(); toast('저장했습니다', { ms: 1400 });
}
