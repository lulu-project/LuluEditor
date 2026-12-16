// 붙여넣기 자동 정리: 정해 둔 순서대로 글 정리를 한 번에(붙인 직후 Ctrl+Z 한 번이면 원문)
import { settings, saveSettings } from '../store.js';
import { h, dialog, toast } from '../util.js';
import * as T from '../../engine/texttools.js';
import { isolateHistory } from '@codemirror/commands';
import { emit } from '../core.js';

export const STEPS = {
  md: ['MD 기호 지우기', (t) => T.stripMarkdown(t, { removeBlank: false })],
  collapseBlank: ['연속 빈 줄을 한 줄로', T.collapseBlankLines],
  removeBlank: ['빈 줄 모두 지우기', T.removeEmptyLines],
  unwrap: ['끊긴 줄 잇기(문단 안 줄바꿈 없애기)', T.unwrapCopiedText],
  join: ['한 문단으로 잇기', T.joinLines],
  trim: ['줄 끝 공백 지우기', T.trimTrailing],
  spaces: ['겹친 공백 하나로', T.collapseSpaces],
  straight: ['곧은 따옴표로 (“” → "")', T.toStraightQuotes],
  curly: ['굽은 따옴표로 ("" → “”)', (t) => T.toCurlyQuotes(t)]
};
const uid = () => 'pr' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
export function presets() {
  if (!Array.isArray(settings.pastePresets) || !settings.pastePresets.length) {
    settings.pastePresets = [
      { id: 'pr-ai', name: 'AI 답변 → 글자만', steps: ['md', 'removeBlank', 'trim'] },
      { id: 'pr-para', name: 'AI 답변 → 문단 유지', steps: ['md', 'collapseBlank', 'trim'] },
      { id: 'pr-pdf', name: 'PDF·웹 글 줄 잇기', steps: ['unwrap', 'spaces', 'trim'] }
    ];
    saveSettings();
  }
  return settings.pastePresets;
}
export const activePreset = () => presets().find(p => p.id === settings.pasteActive) || null;
export function applySteps(text, steps) { let t = text.replace(/\r\n?/g, '\n'); for (const s of steps) if (STEPS[s]) t = STEPS[s][1](t); return t; }
export const pasteLabel = () => { const p = activePreset(); return p ? `붙여넣기 정리: ${p.name}` : '붙여넣기 정리: 끔'; };

// 붙인 직후 호출: [from, from+len) 구간을 정리한 글로 바꿈(따로 되돌리기 단계)
export function afterPaste(view, from, len) {
  const p = activePreset(); if (!p || !p.steps.length) return false;
  const raw = view.state.sliceDoc(from, from + len);
  const out = applySteps(raw, p.steps);
  if (out === raw) return false;
  view.dispatch({ changes: { from, to: from + len, insert: out }, selection: { anchor: from + out.length }, userEvent: 'input.paste', annotations: isolateHistory.of('before'), scrollIntoView: true });
  toast(`붙여넣기 정리(${p.name}) — Ctrl+Z 한 번이면 원문`, { ms: 2600, action: { label: '원문으로', run: () => { const cur = view.state.sliceDoc(from, from + out.length); if (cur === out) view.dispatch({ changes: { from, to: from + out.length, insert: raw }, userEvent: 'input.paste' }); } } });
  return true;
}
// 상태 표시줄 단추에서 여는 작은 메뉴
export function pasteMenu(anchor, popup) {
  const list = presets();
  const item = (label, on, fn) => h('button.pop-item' + (on ? '.on' : ''), { type: 'button', role: 'menuitemradio', 'aria-checked': String(on), onclick: () => { m.remove(); fn(); } }, h('span.pop-check', on ? '✓' : ''), h('span', label));
  const set = (id) => { settings.pasteActive = id; saveSettings(); emit('status'); toast(pasteLabel(), { ms: 1600 }); };
  const m = h('div.pop-menu', { role: 'menu' },
    h('div.pop-head', '붙여 넣을 때 자동 정리'),
    item('끄기 (그대로 붙이기)', !settings.pasteActive, () => set(null)),
    ...list.map(p => item(p.name, p.id === settings.pasteActive, () => set(p.id))),
    h('div.menu-sep'), h('button.pop-item', { type: 'button', onclick: () => { m.remove(); editPresets(); } }, h('span.pop-check', ''), h('span', '정리 규칙 고치기…')));
  popup(m, anchor);
}
export async function editPresets() {
  const list = JSON.parse(JSON.stringify(presets()));
  let cur = list.find(p => p.id === settings.pasteActive) || list[0];
  const body = h('div.pr-wrap');
  const draw = () => {
    const sel = h('select.field', { 'aria-label': '정리 묶음', onchange: (e) => { cur = list.find(p => p.id === e.target.value); draw(); } }, list.map(p => h('option', { value: p.id, selected: p === cur }, p.name)));
    const steps = cur.steps;
    const rows = steps.map((s, i) => h('div.pr-step', h('span.mg-no', String(i + 1)), h('span', STEPS[s][0]),
      h('button.icon-btn', { type: 'button', title: '위로', disabled: i === 0, onclick: () => { steps.splice(i - 1, 0, steps.splice(i, 1)[0]); draw(); } }, '↑'),
      h('button.icon-btn', { type: 'button', title: '아래로', disabled: i === steps.length - 1, onclick: () => { steps.splice(i + 1, 0, steps.splice(i, 1)[0]); draw(); } }, '↓'),
      h('button.icon-btn', { type: 'button', title: '빼기', onclick: () => { steps.splice(i, 1); draw(); } }, '✕')));
    const addSel = h('select.field', { 'aria-label': '더할 정리' }, h('option', { value: '' }, '정리 더하기…'), Object.entries(STEPS).filter(([k]) => !steps.includes(k)).map(([k, [l]]) => h('option', { value: k }, l)));
    addSel.onchange = () => { if (addSel.value) { steps.push(addSel.value); draw(); } };
    const sample = h('textarea.field.pr-sample', { rows: 4, placeholder: '여기에 글을 붙여 넣어 결과를 미리 봅니다' }, body._sample || '## 제목\n\n**굵은** 글과 "따옴표".\n\n\n- 목록');
    const prev = h('pre.pr-prev');
    const run = () => { body._sample = sample.value; prev.textContent = applySteps(sample.value, steps); };
    sample.addEventListener('input', run); run();
    body.replaceChildren(
      h('div.inline', sel,
        h('button.btn.small', { type: 'button', onclick: () => { const n = { id: uid(), name: `정리 묶음 ${list.length + 1}`, steps: ['md'] }; list.push(n); cur = n; draw(); } }, '새 묶음'),
        h('button.btn.small', { type: 'button', disabled: list.length < 2, onclick: () => { list.splice(list.indexOf(cur), 1); cur = list[0]; draw(); } }, '지우기')),
      h('label.pr-name', h('span', '이름'), h('input.field', { type: 'text', value: cur.name, oninput: (e) => { cur.name = e.target.value; } })),
      h('div.dt-label', '이 순서대로 정리'), h('div.pr-steps', rows.length ? rows : h('p.muted.small', '정리가 없습니다')), addSel,
      h('div.dt-label', '미리 보기'), h('div.pr-preview', sample, prev));
  };
  draw();
  const ok = await dialog({ title: '붙여넣기 정리 규칙', className: 'pr-dialog', body, buttons: [{ label: '취소', value: false }, { label: '저장', value: true, primary: true }] });
  if (!ok) return;
  settings.pastePresets = list.map(p => ({ ...p, name: (p.name || '').trim() || '이름 없음' }));
  if (settings.pasteActive && !list.some(p => p.id === settings.pasteActive)) settings.pasteActive = null;
  saveSettings(); emit('status');
}
