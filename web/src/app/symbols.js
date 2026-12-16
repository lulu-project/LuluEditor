// 자주 쓰는 특수 기호 막대 — 도구 막대 아래로 펼치는 아코디언
import { EditorSelection } from '@codemirror/state';
import { activeView, emit } from './core.js';
import { settings, saveSettings } from './store.js';
import { h, toast, promptBox } from './util.js';
import { icon } from './icons.js';

export const GROUPS = [
  ['brackets', '괄호·따옴표', ['「」', '『』', '〈〉', '《》', '【】', '〔〕', '“”', '‘’', '()', '[]', '「', '」', '『', '』']],
  ['punct', '문장 부호', ['·', '…', '‥', '―', '–', '—', '※', '〃', '§', '¶', '†', '‡', '‰', '′', '″']],
  ['shapes', '도형·표시', ['○', '●', '◎', '◇', '◆', '□', '■', '△', '▲', '▽', '▼', '☆', '★', '♡', '♥', '☐', '☑', '✓', '✔', '✗', '▶', '◀', '▷', '◁']],
  ['arrows', '화살표', ['→', '←', '↑', '↓', '↔', '↕', '⇒', '⇐', '⇔', '↗', '↘', '↙', '↖', '➔']],
  ['numbers', '원·괄호 숫자', ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩', '⑪', '⑫', '⑬', '⑭', '⑮', '㉠', '㉡', '㉢', '㉣', '㉤', '㉥', '㈎', '㈏', '㈐', '㈑', '㈒', '⑴', '⑵', '⑶', '⑷', '⑸', 'Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ', 'Ⅵ']],
  ['math', '단위·수학', ['±', '×', '÷', '≠', '≤', '≥', '≈', '≒', '∞', '√', '∑', '∆', '∠', '°', '℃', '%', '㎜', '㎝', '㎞', '㎡', '㎥', 'ℓ', '㎖', '㎏', '㎎', '㎾', 'µ', '²', '³', '½', '¼']],
  ['etc', '통화·기타', ['₩', '$', '€', '¥', '£', '©', '®', '™', '№', '℡', '㈜', '♪', '☎', '✉']]
];
const PAIRS = new Set(['「」', '『』', '〈〉', '《》', '【】', '〔〕', '“”', '‘’', '()', '[]']);

// 커서 위치(또는 찾기 입력창)에 넣기. 짝 기호는 선택한 글자를 감쌈
export function insertSymbol(sym) {
  const el = document.activeElement;
  if (el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && /^(text|search)$/.test(el.type))) && !el.readOnly) {
    el.setRangeText(sym, el.selectionStart, el.selectionEnd, 'end');
    el.dispatchEvent(new Event('input'));
  } else {
    const v = activeView();
    if (!v) { toast('먼저 문서를 여세요'); return; }
    if (PAIRS.has(sym)) {
      const [o, c] = [...sym];
      v.dispatch(v.state.changeByRange(r => ({
        changes: [{ from: r.from, insert: o }, { from: r.to, insert: c }],
        range: r.empty ? EditorSelection.cursor(r.from + 1) : EditorSelection.range(r.from + 1, r.to + 1)
      })), { userEvent: 'input.symbol', scrollIntoView: true });
    } else {
      v.dispatch(v.state.replaceSelection(sym), { userEvent: 'input.symbol', scrollIntoView: true });
    }
    v.focus();
  }
  const rec = (settings.recentSymbols || []).filter(x => x !== sym);
  rec.unshift(sym);
  settings.recentSymbols = rec.slice(0, 12);
  saveSettings();
  renderSymbolBar();
}

let barEl = null;
export function buildSymbolBar() {
  barEl = h('div.symbar', { role: 'toolbar', 'aria-label': '특수 기호', hidden: !settings.symbolBar });
  // 누를 때 편집 창(또는 입력창)의 포커스를 빼앗지 않도록
  barEl.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
  renderSymbolBar();
  return barEl;
}

const symBtn = (s, extra = {}) => h('button.sym', { type: 'button', title: PAIRS.has(s) ? `${s} — 선택한 글자를 감쌉니다` : s, 'aria-label': s, onclick: () => insertSymbol(s), ...extra }, s);

export function renderSymbolBar() {
  if (!barEl) return;
  barEl.hidden = !settings.symbolBar;
  if (!settings.symbolBar) return;
  const open = settings.symbolOpen || 'brackets';
  const recent = settings.recentSymbols || [];
  const mine = settings.mySymbols || [];
  const section = (id, label, items, extra) => {
    const isOpen = open === id;
    return h('div.sym-sec' + (isOpen ? '.open' : ''),
      h('button.sym-head', { type: 'button', 'aria-expanded': String(isOpen), title: isOpen ? '접기' : '펼치기', onclick: () => { settings.symbolOpen = isOpen ? '' : id; saveSettings(); renderSymbolBar(); } },
        icon(isOpen ? 'chevronDown' : 'chevronRight', 13), h('span', label)),
      isOpen ? h('div.sym-items', items.map(s => symBtn(s, extra ? extra(s) : {})), id === 'mine' ? h('button.sym.sym-add', { type: 'button', title: '내 기호 추가', 'aria-label': '내 기호 추가', onclick: addMine }, '+') : null) : null);
  };
  barEl.replaceChildren(
    h('div.sym-recent', h('span.sym-label', '최근'), recent.length ? recent.map(s => symBtn(s)) : h('span.sym-empty', '누른 기호가 여기에 모입니다')),
    h('div.sym-groups',
      section('mine', '내 기호', mine, (s) => ({ title: s + ' — 오른쪽 클릭하면 삭제', oncontextmenu: (e) => { e.preventDefault(); settings.mySymbols = mine.filter(x => x !== s); saveSettings(); renderSymbolBar(); toast(`‘${s}’를 내 기호에서 뺐습니다`); } })),
      GROUPS.map(([id, label, items]) => section(id, label, items))),
    h('button.icon.small.sym-close', { type: 'button', title: '기호 막대 닫기', 'aria-label': '기호 막대 닫기', onclick: () => toggleSymbolBar(false) }, icon('x', 14)));
}

async function addMine() {
  const v = await promptBox('내 기호 추가', '기호나 자주 쓰는 글자 (여러 개는 띄어쓰기로 구분)', '');
  if (!v) return;
  const add = v.split(/\s+/).filter(Boolean);
  settings.mySymbols = [...new Set([...(settings.mySymbols || []), ...add])];
  settings.symbolOpen = 'mine';
  saveSettings(); renderSymbolBar();
}

export function toggleSymbolBar(force) {
  settings.symbolBar = force ?? !settings.symbolBar;
  saveSettings(); renderSymbolBar(); emit('layout'); emit('settings');
}
