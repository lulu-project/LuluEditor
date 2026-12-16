// replaceChildren·append·prepend에 null·undefined·false가 들어오면 'null' 글자로 찍히는 것을 막음
if (typeof Element !== 'undefined' && !Element.prototype.__luluNoNull) {
  for (const name of ['replaceChildren', 'append', 'prepend']) {
    const orig = Element.prototype[name];
    Element.prototype[name] = function (...nodes) { return orig.apply(this, nodes.flat(Infinity).filter(n => n !== null && n !== undefined && n !== false)); };
  }
  Element.prototype.__luluNoNull = true;
}
export const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const isWin = /Win/.test(navigator.platform || navigator.userAgent);
// 안드로이드 앱(웹뷰)에는 파일 직접 저장 기능이 없음 — 시험용 가짜 연결일 때도 같게
export const hasFSA = typeof window.showOpenFilePicker === 'function' && !window.__lulu_capMock;

export const $ = (sel, root = document) => root.querySelector(sel);

// 간단한 엘리먼트 생성기: h('div.cls', {attr}, ...children)
export function h(tag, attrs, ...children) {
  const m = tag.match(/^([a-z0-9]+)?((?:[.#][\w-]+)*)$/i);
  const el = document.createElement(m[1] || 'div');
  (m[2].match(/[.#][\w-]+/g) || []).forEach(t => t[0] === '.' ? el.classList.add(t.slice(1)) : (el.id = t.slice(1)));
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) { children.unshift(attrs); attrs = null; }
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}

export function debounce(fn, ms) {
  let t = null;
  const d = (...a) => { clearTimeout(t); t = setTimeout(() => { t = null; fn(...a); }, ms); };
  d.flush = (...a) => { clearTimeout(t); t = null; fn(...a); };
  d.cancel = () => { clearTimeout(t); t = null; };
  return d;
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
export const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const fmtNum = (n) => n.toLocaleString('ko-KR');

// 키 이름: 'Mod-Shift-KeyS' 형식(e.code 기준이라 한글 입력 상태에서도 동작)
export function keyName(e) {
  const p = [];
  if (isMac) { if (e.metaKey) p.push('Mod'); if (e.ctrlKey) p.push('Ctrl'); }
  else { if (e.ctrlKey) p.push('Mod'); if (e.metaKey) p.push('Meta'); }
  if (e.altKey) p.push('Alt');
  if (e.shiftKey) p.push('Shift');
  let code = e.code || e.key;
  if (code === 'NumpadAdd') code = 'Equal';
  if (code === 'NumpadSubtract') code = 'Minus';
  p.push(code);
  return p.join('-');
}

const KEY_LABEL = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Equal: '=', Minus: '-', Digit0: '0', Space: 'Space', PageUp: 'PageUp', PageDown: 'PageDown', Enter: 'Enter', Escape: 'Esc', Backslash: '\\', Slash: '/', BracketLeft: '[', BracketRight: ']', Comma: ',', Period: '.' };
export function keyLabel(k) {
  if (!k) return '';
  const parts = k.split('-');
  const code = parts.pop();
  let main = KEY_LABEL[code] || code.replace(/^Key/, '').replace(/^Digit/, '');
  if (isMac) {
    const sym = { Mod: '⌘', Ctrl: '⌃', Alt: '⌥', Shift: '⇧' };
    return parts.map(x => sym[x] || x).join('') + main;
  }
  return [...parts.map(x => (x === 'Mod' ? 'Ctrl' : x)), main].join('+');
}

// ---- 알림 ----
let toastWrap;
export function toast(msg, { kind = 'info', ms = 2600, action } = {}) {
  if (!toastWrap) { toastWrap = h('div.toasts', { role: 'status', 'aria-live': 'polite' }); document.body.append(toastWrap); }
  const el = h('div.toast.' + kind, h('span', msg));
  if (action) el.append(h('button.toast-act', { onclick: () => { action.run(); el.remove(); } }, action.label));
  toastWrap.append(el);
  setTimeout(() => el.remove(), action ? Math.max(ms, 7000) : ms);
  return el;
}

// ---- 대화상자 ----
// buttons: [{label, value, primary, danger}]  → Promise<value>  (Esc/바깥 클릭 = cancelValue)
// 열린 대화상자 순서(맨 위 것만 Enter·Esc를 받음 — 창 위에 창을 띄웠을 때 아래 창이 같이 닫히지 않게)
const MODAL_STACK = [];
export function dialog({ title, body, buttons = [{ label: '확인', value: true, primary: true }], cancelValue = null, wide = false, onOpen, className = '', focusSel = null }) {
  return new Promise(resolve => {
    const prevFocus = document.activeElement;
    const back = h('div.modal-back');
    const box = h('div.modal' + (wide ? '.wide' : '') + (className ? '.' + className : ''), { role: 'dialog', 'aria-modal': 'true', 'aria-label': title || '' });
    if (title) box.append(h('h2.modal-title', title));
    const content = h('div.modal-body');
    if (typeof body === 'string') content.append(...body.split('\n').map(t => h('p', t)));
    else if (body) content.append(body);
    box.append(content);
    const bar = h('div.modal-buttons');
    const close = (v) => { back.remove(); const i = MODAL_STACK.indexOf(back); if (i >= 0) MODAL_STACK.splice(i, 1); document.removeEventListener('keydown', onKey, true); resolve(v); if (prevFocus && prevFocus.focus) prevFocus.focus(); };
    for (const b of buttons) {
      bar.append(h('button.btn' + (b.primary ? '.primary' : '') + (b.danger ? '.danger' : ''), { type: 'button', onclick: () => close(typeof b.value === 'function' ? b.value(box) : b.value) }, b.label));
    }
    box.append(bar);
    back.append(box);
    back.addEventListener('mousedown', (e) => { if (e.target === back) close(cancelValue); });
    const onKey = (e) => {
      if (e.isComposing || MODAL_STACK[MODAL_STACK.length - 1] !== back) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(cancelValue); }
      else if (e.key === 'Enter' && !e.shiftKey && e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'BUTTON' && e.target.tagName !== 'SELECT') {
        const p = buttons.find(b => b.primary); if (p) { e.preventDefault(); close(typeof p.value === 'function' ? p.value(box) : p.value); }
      }
    };
    document.addEventListener('keydown', onKey, true);
    document.body.append(back);
    MODAL_STACK.push(back);
    box._close = close;
    if (onOpen) onOpen(box, close);
    const f = (focusSel && box.querySelector(focusSel)) || box.querySelector('input,textarea,select') || bar.querySelector('.primary') || bar.querySelector('button');
    if (f) setTimeout(() => { f.focus(); if (f.select && f.tagName === 'INPUT') f.select(); }, 0);
  });
}

export const confirmBox = (title, message, ok = '확인', danger = false) =>
  dialog({ title, body: message, buttons: [{ label: '취소', value: false }, { label: ok, value: true, primary: true, danger }], cancelValue: false });

export function promptBox(title, label, value = '', { placeholder = '' } = {}) {
  const input = h('input.field', { type: 'text', value, placeholder, 'aria-label': label });
  const body = h('label.form-row', h('span', label), input);
  return dialog({ title, body, buttons: [{ label: '취소', value: null }, { label: '확인', value: () => input.value, primary: true }] });
}

export function alertBox(title, message) { return dialog({ title, body: message }); }
