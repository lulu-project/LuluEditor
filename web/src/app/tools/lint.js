// 내 글쓰기 규칙 검사: 정해 둔 규칙에 어긋난 곳에 밑줄, 누르면 고칠 말 제안
import { settings, saveSettings } from '../store.js';
import { h, dialog, toast } from '../util.js';
import { emit, reconfigureAll } from '../core.js';
import { linter, lintGutter, openLintPanel, forceLinting } from '@codemirror/lint';
import { saveJson, loadJson, uid } from './jsonio.js';

export const RULE_TYPES = {
  phrase: '쓰지 않을 표현',
  ending: '쓰지 않을 문장 끝',
  period: '문장 끝 마침표',
  length: '줄 길이(글자 수)',
  repeat: '같은 낱말 되풀이',
  regex: '직접 만든 규칙(정규식)'
};
export function ruleSets() {
  if (!Array.isArray(settings.lintSets) || !settings.lintSets.length) {
    settings.lintSets = [
      { id: 'ls-lecture', name: '강의 원고', rules: [
        { id: 'r1', type: 'phrase', on: true, words: '가 아닌, 이 아닌, 보다는', msg: 'AI 투 대조 표현', fix: '' },
        { id: 'r2', type: 'ending', on: true, words: '합니다, 습니다', msg: '‘~합니다’ 대신 ‘~이다’·명사형으로', fix: '' },
        { id: 'r3', type: 'repeat', on: true, msg: '같은 낱말이 잇달아 나옴' }] },
      { id: 'ls-consult', name: '상담일지', rules: [
        { id: 'r4', type: 'period', on: true, mode: 'forbid', msg: '문장 끝 마침표 없음 규칙' },
        { id: 'r5', type: 'length', on: true, min: 80, max: 100, skipShort: 20, msg: '항목당 80~100자' },
        { id: 'r6', type: 'regex', on: true, pattern: '\\*\\*|^#{1,6} ', msg: '마크다운 기호 쓰지 않음', fix: '' }] }
    ];
    saveSettings();
  }
  return settings.lintSets;
}
export const activeSet = () => ruleSets().find(s => s.id === settings.lintActive) || ruleSets()[0];
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const words = (s) => String(s || '').split(/[,\n]/).map(x => x.trim().replace(/^~/, '')).filter(Boolean);

// 글 하나에서 어긋난 곳 찾기(순수 함수 — 시험에서 그대로 씀)
export function check(text, rules) {
  const out = [];
  const push = (from, to, r, message, fix) => out.push({ from, to, rule: r.id, message, fix });
  for (const r of rules.filter(x => x.on !== false)) {
    if (r.type === 'phrase') for (const w of words(r.words)) { const re = new RegExp(esc(w), 'g'); let m; while ((m = re.exec(text))) push(m.index, m.index + w.length, r, `${r.msg || '쓰지 않을 표현'}: ‘${w}’`, r.fix || null); }
    if (r.type === 'ending') for (const w of words(r.words)) { const re = new RegExp(esc(w) + '(?=[.!?。]?\\s*$)', 'gm'); let m; while ((m = re.exec(text))) push(m.index, m.index + w.length, r, `${r.msg || '쓰지 않을 문장 끝'}: ‘~${w}’`, r.fix || null); }
    if (r.type === 'regex' && r.pattern) { let re; try { re = new RegExp(r.pattern, 'gmu'); } catch { continue; } let m; while ((m = re.exec(text))) { if (!m[0].length) { re.lastIndex++; continue; } push(m.index, m.index + m[0].length, r, r.msg || '규칙에 어긋남', r.fix != null && r.fix !== '' ? m[0].replace(new RegExp(r.pattern, 'u'), r.fix) : null); } }
    if (r.type === 'period' || r.type === 'length' || r.type === 'repeat') {
      let pos = 0;
      for (const line of text.split('\n')) {
        const t = line.replace(/\s+$/, '');
        if (r.type === 'period' && t.trim()) {
          if ((r.mode || 'forbid') === 'forbid' && /[.]$/.test(t) && !/\d\.$|\.\.\.$/.test(t)) push(pos + t.length - 1, pos + t.length, r, r.msg || '문장 끝 마침표', '');
          if (r.mode === 'require' && /[가-힣a-zA-Z0-9)]$/.test(t) && t.length > 15) push(pos + t.length - 1, pos + t.length, r, r.msg || '문장 끝에 마침표가 없음', t.slice(-1) + '.');
        }
        if (r.type === 'length' && t.trim() && t.trim().length >= (r.skipShort || 0)) {
          const n = t.trim().length;
          if ((r.min && n < r.min) || (r.max && n > r.max)) push(pos + (line.length - line.trimStart().length), pos + t.length, r, `${r.msg || '줄 길이'}: 지금 ${n}자 (${r.min || 0}~${r.max || '∞'}자)`, null);
        }
        if (r.type === 'repeat') { const re = /(?<![가-힣\w])([가-힣\w]{1,10})\s+\1(?![가-힣\w])/gu; let m; while ((m = re.exec(line))) push(pos + m.index, pos + m.index + m[0].length, r, `${r.msg || '같은 낱말 되풀이'}: ‘${m[1]}’`, m[1]); }
        pos += line.length + 1;
      }
    }
  }
  return out.sort((a, b) => a.from - b.from);
}
// 편집기 확장: 켜져 있고 텍스트·마크다운 문서일 때만
export function lintExtension(lang) {
  if (!settings.lintOn || (lang !== 'text' && lang !== 'markdown')) return [];
  return [linter((view) => {
    const set = activeSet(); if (!set) return [];
    return check(view.state.doc.toString(), set.rules).map(d => ({
      from: d.from, to: Math.max(d.to, d.from + 1), severity: 'warning', source: set.name, message: d.message,
      actions: d.fix != null ? [{ name: d.fix === '' ? '지우기' : `‘${d.fix}’로 고치기`, apply: (v, from, to) => v.dispatch({ changes: { from, to, insert: d.fix }, userEvent: 'input' }) }] : []
    }));
  }, { delay: 500 }), lintGutter()];
}
export function toggleLint() {
  settings.lintOn = !settings.lintOn; saveSettings(); reconfigureAll(); emit('settings'); emit('status');
  toast(settings.lintOn ? `글쓰기 규칙 검사 켬 — ${activeSet().name}` : '글쓰기 규칙 검사 끔', { ms: 1800 });
}
export function openList(view) { if (!settings.lintOn) { toggleLint(); setTimeout(() => view && (forceLinting(view), openLintPanel(view)), 600); return; } forceLinting(view); openLintPanel(view); }
export const lintLabel = () => settings.lintOn ? `검사: ${activeSet().name}` : '검사 끔';

// 규칙 관리 창
export async function manageRules() {
  const sets = JSON.parse(JSON.stringify(ruleSets()));
  let cur = sets.find(s => s.id === settings.lintActive) || sets[0];
  const body = h('div.lr-wrap');
  const field = (r, k, ph, w) => h('input.field', { type: 'text', value: r[k] ?? '', placeholder: ph, style: w ? { width: w } : null, oninput: (e) => { r[k] = e.target.value; } });
  const num = (r, k, ph) => h('input.field.lr-num', { type: 'number', min: 0, value: r[k] ?? '', placeholder: ph, oninput: (e) => { r[k] = e.target.value === '' ? null : +e.target.value; } });
  const draw = () => {
    const rows = cur.rules.map((r, i) => h('div.lr-rule',
      h('div.lr-head', h('input', { type: 'checkbox', checked: r.on !== false, 'aria-label': '규칙 켜기', onchange: (e) => { r.on = e.target.checked; } }), h('b', RULE_TYPES[r.type]),
        h('button.icon-btn', { type: 'button', title: '규칙 지우기', onclick: () => { cur.rules.splice(i, 1); draw(); } }, '✕')),
      h('div.lr-body',
        r.type === 'phrase' || r.type === 'ending' ? [field(r, 'words', r.type === 'phrase' ? '쉼표로: 가 아닌, 보다는' : '쉼표로: 합니다, 습니다'), field(r, 'fix', '고칠 말(비우면 제안 없음)', '170px')] : null,
        r.type === 'regex' ? [field(r, 'pattern', '정규식 예: \\*\\*'), field(r, 'fix', '고칠 말($1 가능)', '170px')] : null,
        r.type === 'period' ? h('select.field', { onchange: (e) => { r.mode = e.target.value; } }, h('option', { value: 'forbid', selected: (r.mode || 'forbid') === 'forbid' }, '마침표 쓰지 않음'), h('option', { value: 'require', selected: r.mode === 'require' }, '마침표 꼭 찍음')) : null,
        r.type === 'length' ? h('span.inline', num(r, 'min', '최소'), '~', num(r, 'max', '최대'), '자  · 이보다 짧은 줄은 건너뜀', num(r, 'skipShort', '0')) : null,
        field(r, 'msg', '밑줄에 띄울 설명'))));
    const add = h('select.field', { 'aria-label': '규칙 더하기' }, h('option', { value: '' }, '+ 규칙 더하기…'), Object.entries(RULE_TYPES).map(([k, l]) => h('option', { value: k }, l)));
    add.onchange = () => { if (!add.value) return; cur.rules.push({ id: uid('r'), type: add.value, on: true, msg: '', words: '', fix: '', min: add.value === 'length' ? 80 : null, max: add.value === 'length' ? 100 : null }); draw(); };
    body.replaceChildren(
      h('div.inline', h('select.field', { 'aria-label': '규칙 묶음', onchange: (e) => { cur = sets.find(s => s.id === e.target.value); draw(); } }, sets.map(s => h('option', { value: s.id, selected: s === cur }, s.name))),
        h('button.btn.small', { type: 'button', onclick: () => { const n = { id: uid('ls'), name: `규칙 묶음 ${sets.length + 1}`, rules: [] }; sets.push(n); cur = n; draw(); } }, '새 묶음'),
        h('button.btn.small', { type: 'button', disabled: sets.length < 2, onclick: () => { sets.splice(sets.indexOf(cur), 1); cur = sets[0]; draw(); } }, '지우기'),
        h('button.btn.small', { type: 'button', onclick: async () => { const it = await loadJson('lulu-lint-sets'); if (it) { for (const s of it) sets.push({ ...s, id: uid('ls') }); cur = sets[sets.length - 1]; draw(); } } }, 'JSON 불러오기…'),
        h('button.btn.small', { type: 'button', onclick: () => saveJson('글쓰기규칙.json', 'lulu-lint-sets', sets) }, 'JSON으로 저장…')),
      h('label.pr-name', h('span', '이름'), h('input.field', { type: 'text', value: cur.name, oninput: (e) => { cur.name = e.target.value; } })),
      h('div.lr-rules', rows.length ? rows : h('p.muted.small', '규칙이 없습니다')), add,
      h('label.check', h('input', { type: 'checkbox', checked: !!settings.lintOn, onchange: (e) => { settings.lintOn = e.target.checked; } }), h('span', '글쓰기 규칙 검사 켜기 (이 묶음으로)')));
  };
  draw();
  const ok = await dialog({ title: '글쓰기 규칙', className: 'lr-dialog', body, buttons: [{ label: '취소', value: false }, { label: '저장', value: true, primary: true }] });
  if (!ok) return;
  settings.lintSets = sets.map(s => ({ ...s, name: (s.name || '').trim() || '이름 없음' }));
  settings.lintActive = cur.id; saveSettings(); reconfigureAll(); emit('settings'); emit('status');
}
