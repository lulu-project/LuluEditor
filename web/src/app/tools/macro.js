// 매크로: 키·글자·명령·찾기/바꾸기를 기록해 두었다가 한 번·여러 번·문서 끝까지 되풀이
import { settings, saveSettings } from '../store.js';
import { h, dialog, toast, keyName, keyLabel } from '../util.js';
import { activeView, emit } from '../core.js';
import { saveJson, loadJson, uid } from './jsonio.js';

export const M = { rec: false, steps: [], last: null, running: false, inKey: false };
const NO_REC = new Set(['macroRecord', 'macroPlay', 'macroPlayN', 'macroManage', 'macroToEnd']);
for (let i = 1; i <= 9; i++) NO_REC.add('macroSlot' + i);
const STEP_LABEL = { text: '글자 넣기', key: '키', cmd: '명령', find: '다음 찾기', replace: '모두 바꾸기' };
export const macros = () => (Array.isArray(settings.macros) ? settings.macros : (settings.macros = []));

const push = (st) => {
  const last = M.steps[M.steps.length - 1];
  if (st.k === 'text' && last && last.k === 'text') { last.t += st.t; }
  else M.steps.push(st);
  emit('status');
};
const keyLabelOf = (s) => [s.ctrl && 'Ctrl', s.alt && 'Alt', s.shift && 'Shift', s.meta && 'Meta'].filter(Boolean).concat(({ ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', ' ': 'Space' })[s.key] || s.key).join('+');
export const stepText = (s, cmdLabel) => s.k === 'text' ? `“${s.t.replace(/\n/g, '⏎')}”` : s.k === 'key' ? keyLabelOf(s) : s.k === 'cmd' ? (cmdLabel ? cmdLabel(s.id) : s.id) : s.k === 'find' ? `“${s.q}”${s.mode === 'regex' ? ' (정규식)' : ''}` : `“${s.q}” → “${s.r}”${s.mode === 'regex' ? ' (정규식)' : ''}`;

// ---------- 기록 ----------
let hooks = null;
function onKeyDown(e) {
  if (!M.rec || M.running || e.isComposing || e.keyCode === 229) return;
  if (document.querySelector('.modal-back')) return;
  const inEditor = !!(e.target.closest && e.target.closest('.cm-editor'));
  const name = keyName(e);
  if (window.__luluKeyCmd && window.__luluKeyCmd(name)) return;   // 단축키 명령은 명령 실행 쪽에서 기록
  if (!inEditor) return;
  const printable = e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
  if (printable) return;   // 글자는 beforeinput에서
  if (['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Process', 'HangulMode', 'Unidentified'].includes(e.key)) return;
  if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'Enter' || e.key === 'Tab')) { push({ k: 'key', key: e.key, code: e.code, shift: e.shiftKey }); return; }
  push({ k: 'key', key: e.key, code: e.code, ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey, meta: e.metaKey });
}
function onBeforeInput(e) {
  if (!M.rec || M.running || !(e.target.closest && e.target.closest('.cm-editor'))) return;
  if (e.isComposing) return;
  if ((e.inputType === 'insertText' || e.inputType === 'insertReplacementText') && e.data) push({ k: 'text', t: e.data });
}
function onCompEnd(e) { if (M.rec && !M.running && e.data && e.target.closest && e.target.closest('.cm-editor')) push({ k: 'text', t: e.data }); }
function onPaste(e) { if (!M.rec || M.running || !(e.target.closest && e.target.closest('.cm-editor'))) return; const t = e.clipboardData && e.clipboardData.getData('text/plain'); if (t) push({ k: 'text', t: t.replace(/\r\n?/g, '\n') }); }
export function recordCommand(id) { if (M.rec && !M.running && !NO_REC.has(id)) push({ k: 'cmd', id }); }
export function recordFind(q, mode, cs) { if (M.rec && !M.running && q) push({ k: 'find', q, mode, cs: !!cs }); }
export function recordReplace(q, r, mode, cs) { if (M.rec && !M.running && q) push({ k: 'replace', q, r, mode, cs: !!cs }); }

export async function toggleRecord() {
  if (!M.rec) {
    M.rec = true; M.steps = [];
    if (!hooks) {
      hooks = true;
      document.addEventListener('keydown', onKeyDown, true);
      document.addEventListener('beforeinput', onBeforeInput, true);
      document.addEventListener('compositionend', onCompEnd, true);
      document.addEventListener('paste', onPaste, true);
    }
    emit('status');
    toast('매크로 기록을 시작했습니다 — 다 하면 Ctrl+Shift+R', { ms: 2500 });
    activeView() && activeView().focus();
    return;
  }
  M.rec = false; emit('status');
  const steps = M.steps.slice();
  if (!steps.length) { toast('기록된 동작이 없습니다'); return; }
  M.last = { id: 'last', name: '마지막 기록', steps };
  settings.macroLast = M.last; saveSettings();
  toast(`매크로를 기록했습니다(${steps.length}단계) — Ctrl+M으로 실행`, { ms: 3000, action: { label: '이름 붙여 저장', run: () => manageDialog(M.last) } });
}
export const recLabel = () => M.rec ? `● 매크로 기록 중 ${M.steps.length}` : '';

// ---------- 재생 ----------
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
async function runStep(view, s, api) {
  if (s.k === 'text') { view.dispatch(view.state.replaceSelection(s.t), { userEvent: 'input.type', scrollIntoView: true }); return true; }
  if (s.k === 'key') {
    const ev = new KeyboardEvent('keydown', { key: s.key, code: s.code || '', ctrlKey: !!s.ctrl, altKey: !!s.alt, shiftKey: !!s.shift, metaKey: !!s.meta, bubbles: true, cancelable: true });
    view.contentDOM.dispatchEvent(ev);
    return true;
  }
  if (s.k === 'cmd') { api.runCommand(s.id); await sleep(0); return true; }
  if (s.k === 'find') {
    const before = view.state.selection.main;
    const ok = api.findOnce(view, s);
    if (!ok) return false;
    const after = view.state.selection.main;
    return after.from > before.from || (after.from === before.from && after.to !== before.to) ? true : 'wrapped';
  }
  if (s.k === 'replace') { api.replaceAll(view, s); return true; }
  return true;
}
// api: { runCommand, findOnce, replaceAll } — commands.js에서 넘김
export async function play(mac, { times = 1, toEnd = false } = {}, api) {
  const view = activeView(); if (!view) return;
  mac = mac || M.last || settings.macroLast;
  if (!mac || !mac.steps || !mac.steps.length) { toast('실행할 매크로가 없습니다. Ctrl+Shift+R로 먼저 기록하세요.', { kind: 'warn' }); return; }
  if (M.rec) { toast('기록 중에는 실행할 수 없습니다', { kind: 'warn' }); return; }
  M.running = true;
  let n = 0, stop = '';
  const max = toEnd ? 100000 : times;
  try {
    for (; n < max; n++) {
      const v = activeView(); if (!v) break;
      const startPos = v.state.selection.main.head, startDoc = v.state.doc;
      let res = true;
      for (const s of mac.steps) { res = await runStep(v, s, api); if (res !== true) break; }
      if (res === false) { stop = '찾을 것이 더 없어 멈췄습니다'; break; }
      if (res === 'wrapped') { stop = '문서 끝까지 찾았습니다'; break; }
      if (toEnd) {
        const p = v.state.selection.main.head;
        if (p >= v.state.doc.length) { n++; stop = '문서 끝에 닿았습니다'; break; }
        if (p === startPos && v.state.doc.eq(startDoc)) { n++; stop = '더 바뀌는 것이 없어 멈췄습니다'; break; }
      }
      if (n % 200 === 199) await sleep(0);
    }
  } finally { M.running = false; }
  toast(`매크로 ‘${mac.name}’ ${n}번 실행${stop ? ' — ' + stop : ''}`, { ms: 2600 });
}
// ---------- 저장·편집 ----------
export async function manageDialog(preset, api) {
  const list = JSON.parse(JSON.stringify(macros()));
  let cur = null;
  if (preset) { cur = { id: uid('mc'), name: `매크로 ${list.length + 1}`, steps: JSON.parse(JSON.stringify(preset.steps)), slot: 0 }; list.push(cur); }
  else cur = list[0] || null;
  const label = (id) => (api && api.cmdLabel ? api.cmdLabel(id) : id);
  const body = h('div.mc-wrap');
  const draw = () => {
    const slots = Array.from({ length: 9 }, (_, i) => i + 1);
    body.replaceChildren(
      h('div.tp-two',
        h('div.tp-list', list.map(m => h('button.tp-item' + (m === cur ? '.on' : ''), { type: 'button', onclick: () => { cur = m; draw(); } }, m.name + (m.slot ? `  ·  Ctrl+Alt+Shift+${m.slot}` : ''))),
          h('button.btn.small', { type: 'button', onclick: () => { const m = { id: uid('mc'), name: `매크로 ${list.length + 1}`, steps: [], slot: 0 }; list.push(m); cur = m; draw(); } }, '+ 빈 매크로'),
          (M.last || settings.macroLast) ? h('button.btn.small', { type: 'button', onclick: () => { const m = { id: uid('mc'), name: `매크로 ${list.length + 1}`, steps: JSON.parse(JSON.stringify((M.last || settings.macroLast).steps)), slot: 0 }; list.push(m); cur = m; draw(); } }, '+ 마지막 기록으로') : null),
        cur ? h('div.tpm-edit',
          h('label.pr-name', h('span', '이름'), h('input.field', { type: 'text', value: cur.name, oninput: (e) => { cur.name = e.target.value; } })),
          h('label.pr-name', h('span', '단축키'), h('select.field', { onchange: (e) => { const v = +e.target.value; for (const m of list) if (m !== cur && m.slot === v) m.slot = 0; cur.slot = v; draw(); } }, h('option', { value: 0 }, '없음'), slots.map(i => h('option', { value: i, selected: cur.slot === i }, `Ctrl+Alt+Shift+${i}`)))),
          h('div.dt-label', `단계 ${cur.steps.length}개`),
          h('div.mc-steps', cur.steps.map((s, i) => h('div.mc-step',
            h('span.mg-no', String(i + 1)), h('b', STEP_LABEL[s.k]),
            s.k === 'text' ? h('input.field', { type: 'text', value: s.t.replace(/\n/g, '\\n'), title: '\\n은 줄바꿈', oninput: (e) => { s.t = e.target.value.replace(/\\n/g, '\n'); } })
              : s.k === 'find' ? h('span.inline', h('input.field', { type: 'text', value: s.q, oninput: (e) => { s.q = e.target.value; } }), h('label.check', h('input', { type: 'checkbox', checked: s.mode === 'regex', onchange: (e) => { s.mode = e.target.checked ? 'regex' : 'normal'; } }), h('span', '정규식')))
              : s.k === 'replace' ? h('span.inline', h('input.field', { type: 'text', value: s.q, placeholder: '찾을 말', oninput: (e) => { s.q = e.target.value; } }), '→', h('input.field', { type: 'text', value: s.r, placeholder: '바꿀 말', oninput: (e) => { s.r = e.target.value; } }), h('label.check', h('input', { type: 'checkbox', checked: s.mode === 'regex', onchange: (e) => { s.mode = e.target.checked ? 'regex' : 'normal'; } }), h('span', '정규식')))
              : h('span.mc-val', stepText(s, label)),
            h('button.icon-btn', { type: 'button', title: '위로', disabled: i === 0, onclick: () => { cur.steps.splice(i - 1, 0, cur.steps.splice(i, 1)[0]); draw(); } }, '↑'),
            h('button.icon-btn', { type: 'button', title: '단계 지우기', onclick: () => { cur.steps.splice(i, 1); draw(); } }, '✕')))),
          h('div.inline',
            h('button.btn.small', { type: 'button', onclick: () => { cur.steps.push({ k: 'text', t: '' }); draw(); } }, '+ 글자'),
            h('button.btn.small', { type: 'button', onclick: () => { cur.steps.push({ k: 'find', q: '', mode: 'normal' }); draw(); } }, '+ 다음 찾기'),
            h('button.btn.small', { type: 'button', onclick: () => { cur.steps.push({ k: 'replace', q: '', r: '', mode: 'normal' }); draw(); } }, '+ 모두 바꾸기'),
            h('button.btn.small', { type: 'button', onclick: () => { cur.steps.push({ k: 'key', key: 'Enter', code: 'Enter' }); draw(); } }, '+ 줄바꿈 키')),
          h('div.inline',
            h('button.btn.small', { type: 'button', onclick: () => { list.splice(list.indexOf(cur), 1); cur = list[0] || null; draw(); } }, '이 매크로 지우기'),
            h('button.btn.small', { type: 'button', onclick: async () => { const it = await loadJson('lulu-macros'); if (it) { for (const m of it) list.push({ id: uid('mc'), name: String(m.name || '가져온 매크로'), steps: Array.isArray(m.steps) ? m.steps : [], slot: 0 }); cur = list[list.length - 1]; draw(); } } }, 'JSON 불러오기…'),
            h('button.btn.small', { type: 'button', onclick: () => saveJson('매크로.json', 'lulu-macros', list.map(m => ({ name: m.name, steps: m.steps }))) }, 'JSON으로 저장…'))) : h('p.muted', '저장된 매크로가 없습니다. Ctrl+Shift+R로 기록을 시작하고, 다 하면 다시 Ctrl+Shift+R을 누르세요.')),
      h('p.muted.small', '기록: 글자 입력·붙여넣기, 커서 이동·지우기 같은 키, 단축키·메뉴 명령, 찾기 창의 ‘다음 찾기’·‘모두 바꾸기’. 실행: Ctrl+M 한 번, Ctrl+Shift+M 여러 번·문서 끝까지. ‘다음 찾기’가 더 찾지 못하면 반복을 멈춥니다.'));
  };
  draw();
  const r = await dialog({ title: '매크로', className: 'mc-dialog', body, buttons: [{ label: '취소', value: false }, { label: '저장', value: 'save' }, { label: '저장하고 실행', value: 'run', primary: true }] });
  if (!r) return;
  settings.macros = list.map(m => ({ ...m, name: (m.name || '').trim() || '이름 없는 매크로' }));
  saveSettings();
  if (r === 'run' && cur) play(settings.macros.find(m => m.id === cur.id), {}, api);
}
export async function playNDialog(api) {
  const all = [...(M.last || settings.macroLast ? [M.last || settings.macroLast] : []), ...macros()];
  if (!all.length) { toast('실행할 매크로가 없습니다', { kind: 'warn' }); return; }
  let pick = all[0], mode = 'n';
  const num = h('input.field', { type: 'number', min: 1, value: 10, style: { width: '90px' } });
  const ok = await dialog({ title: '매크로 여러 번 실행', focusSel: 'input.field', body: h('div.mc-wrap',
    h('label.pr-name', h('span', '매크로'), h('select.field', { onchange: (e) => { pick = all[+e.target.value]; } }, all.map((m, i) => h('option', { value: i }, m.name)))),
    h('label.mg-radio', h('input', { type: 'radio', name: 'mcm', checked: true, onchange: () => { mode = 'n'; } }), h('span', '이만큼 '), num, h('span', '번')),
    h('label.mg-radio', h('input', { type: 'radio', name: 'mcm', onchange: () => { mode = 'end'; } }), h('span', '문서 끝까지 (찾을 것이 없거나 더 바뀌지 않으면 멈춤)'))),
    buttons: [{ label: '취소', value: false }, { label: '실행', value: true, primary: true }] });
  if (!ok) return;
  play(pick, mode === 'end' ? { toEnd: true } : { times: Math.max(1, Math.min(100000, +num.value || 1)) }, api);
}
export function slotMacro(i) { return macros().find(m => m.slot === i) || null; }
void keyLabel;
