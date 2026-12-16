// 회의록 창: 화면 오른쪽에 따로 뜨는 창. 회의 정보·안건·결정·할 일·질문을 카드로 보고 바로 고침.
// 글이 원본 — 창에서 고친 것은 글의 해당 줄만 바꾸므로 Ctrl+Z로 되돌릴 수 있고, 글을 직접 고쳐도 창이 따라옴.
import { EditorView } from '@codemirror/view';
import { settings, saveSettings } from '../store.js';
import { h, toast, debounce } from '../util.js';
import { activeDoc, activeView, getText, on, emit } from '../core.js';
import { runCommand } from '../commands.js';
import { currentSet } from './parasym.js';
import * as M from './meetmodel.js';

const CIRC = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
const KCLS = { 질문: 'q', 답변: 'a', 메모: 'm', 결정: 'd', '할 일': 't' };
const ADD_KINDS = ['메모', '질문', '결정', '할 일'];
const svg = (d, s = 15) => { const e = document.createElement('span'); e.className = 'mp-ico'; e.innerHTML = `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`; return e; };
const I = {
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', pin: '<path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.800 7 11 7 11z"/><circle cx="12" cy="10" r="2.500"/>',
  users: '<circle cx="9" cy="8" r="3.500"/><path d="M2.500 20c.600-3.600 3.200-5.500 6.500-5.500s5.900 1.900 6.500 5.500"/><path d="M16 4.800a3.500 3.500 0 0 1 0 6.400M18.500 14.900c1.700.800 2.700 2.500 3 5.100"/>',
  pen: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="m13.500 6.500 4 4"/>', plus: '<path d="M12 5v14M5 12h14"/>', trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>', cal: '<rect x="3.500" y="5" width="17" height="15" rx="2"/><path d="M3.500 10h17M8 3v4M16 3v4"/>', user: '<circle cx="12" cy="8" r="3.500"/><path d="M5 20c.700-3.700 3.300-5.500 7-5.500s6.300 1.800 7 5.500"/>',
  note: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 12h7M9 16h5"/>', reply: '<path d="M9 14 4 9l5-5"/><path d="M4 9h9a7 7 0 0 1 7 7v3"/>', flag: '<path d="M5 21V4h11l-1.500 4L16 12H5"/>'
};
const S = { el: null, body: null, kind: '메모', section: null, text: '', who: '', due: '', view: 'agenda', editing: null, key: '', timer: 0 };
const firstToken = () => { const lv0 = currentSet().levels[0] || '□'; return /\d/.test(lv0) ? lv0.replace(/\d+/, '1') : /[가-하]/.test(lv0) ? lv0.replace(/[가-하]/, '가') : /[Ⅰ-Ⅻ]/.test(lv0) ? lv0.replace(/[Ⅰ-Ⅻ]/, 'Ⅰ') : /[①-⑳]/.test(lv0) ? '①' : lv0; };

// ---------- 글 고치기 ----------
function apply(res, { reveal = false } = {}) {
  const v = activeView(); if (!v || !res || !res.changes.length) return false;
  const spec = { changes: res.changes, userEvent: 'input' };
  v.dispatch(spec);
  if (reveal && res.line != null) { const l = v.state.doc.line(Math.min(res.line + 1, v.state.doc.lines)); v.dispatch({ effects: EditorView.scrollIntoView(l.from, { y: 'center' }) }); }
  return true;
}
const text = () => { const d = activeDoc(); return d ? getText(d) : ''; };
function go(line) {
  const v = activeView(); if (!v) return;
  const l = v.state.doc.line(Math.min(line + 1, v.state.doc.lines));
  v.dispatch({ selection: { anchor: l.to }, effects: EditorView.scrollIntoView(l.from, { y: 'center' }) }); v.focus();
}
function rememberPerson(n) { const r = settings.meetingRecent || { places: [], people: [], author: '', titles: [] }; r.people = [n, ...(r.people || []).filter(x => x !== n)].slice(0, 30); settings.meetingRecent = r; saveSettings(); }

// ---------- 조각들 ----------
const tag = (kind, extra = '') => h('span.mtag.mtag-' + KCLS[kind] + extra, kind);
const field = (key, ico, input) => h('label.mp-field', { title: key }, svg(ico), input);
function commitInput(input, fn) {
  input.addEventListener('change', () => fn(input.value));
  input.addEventListener('keydown', (e) => { if (e.isComposing) return; if (e.key === 'Enter') { e.preventDefault(); input.blur(); } else if (e.key === 'Escape') { input.value = input.defaultValue; input.blur(); activeView()?.focus(); } });
  return input;
}

function hero(m) {
  const w = m.when;
  const title = commitInput(h('input.mp-title', { type: 'text', value: m.title, placeholder: '회의 이름', 'aria-label': '회의명', 'data-key': 'title' }), (v) => apply(M.setInfo(text(), '회의명', v)));
  const date = commitInput(h('input.mp-in', { type: 'date', value: w.date, 'aria-label': '날짜', 'data-key': 'date' }), (v) => apply(M.setWhen(text(), { ...M.parseMeeting(text()).when, date: v })));
  const start = commitInput(h('input.mp-in.mp-time', { type: 'time', value: w.start, 'aria-label': '시작 시각', 'data-key': 'start' }), (v) => apply(M.setWhen(text(), { ...M.parseMeeting(text()).when, start: v })));
  const end = commitInput(h('input.mp-in.mp-time', { type: 'time', value: w.end, 'aria-label': '끝 시각', 'data-key': 'end' }), (v) => apply(M.setWhen(text(), { ...M.parseMeeting(text()).when, end: v })));
  const place = commitInput(h('input.mp-in', { type: 'text', value: m.info['장소'] ? m.info['장소'].value : '', placeholder: '장소', 'aria-label': '장소', list: 'mp-places', 'data-key': 'place' }), (v) => apply(M.setInfo(text(), '장소', v)));
  const author = commitInput(h('input.mp-in', { type: 'text', value: m.info['작성자'] ? m.info['작성자'].value : '', placeholder: '작성자', 'aria-label': '작성자', 'data-key': 'author' }), (v) => apply(M.setInfo(text(), '작성자', v)));
  const r = settings.meetingRecent || {};
  const addP = h('input.mp-add-person', { type: 'text', placeholder: m.people.length ? '+ 이름' : '참석자 이름을 적고 Enter', 'aria-label': '참석자 더하기', list: 'mp-people', 'data-key': 'person' });
  const addPerson = () => { const names = addP.value.split(/[,，、]/).map(s => s.trim()).filter(Boolean); if (!names.length) return; const cur = M.parseMeeting(text()).people; for (const n of names) { if (!cur.includes(n)) cur.push(n); rememberPerson(n); } addP.value = ''; apply(M.setPeople(text(), cur)); };
  addP.addEventListener('keydown', (e) => { if (e.isComposing) return; if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addPerson(); } else if (e.key === 'Backspace' && !addP.value && m.people.length) { apply(M.setPeople(text(), m.people.slice(0, -1))); } });
  addP.addEventListener('change', addPerson);
  return h('section.mp-card.mp-hero',
    h('datalist', { id: 'mp-places' }, ...(r.places || []).map(p => h('option', { value: p }))),
    h('datalist', { id: 'mp-people' }, ...(r.people || []).filter(p => !m.people.includes(p)).map(p => h('option', { value: p }))),
    title,
    h('div.mp-when', field('날짜', I.cal, date), field('시각', I.clock, h('span.mp-range', start, h('i', '~'), end))),
    field('장소', I.pin, place),
    h('div.mp-field.mp-people', { title: '참석자' }, svg(I.users),
      h('div.mp-chips', ...m.people.map((p, i) => h('span.mp-chip', p, h('button', { type: 'button', title: `${p} 빼기`, 'aria-label': `${p} 빼기`, onclick: () => apply(M.setPeople(text(), m.people.filter((_, k) => k !== i))) }, '×'))), addP),
      m.people.length ? h('span.mp-count', `${m.people.length}명`) : null),
    field('작성자', I.user, author));
}

function stats(m) {
  const c = m.count, pct = c.t ? Math.round(c.done / c.t * 100) : 0;
  const tile = (n, label, cls, extra) => h('div.mp-stat' + cls, h('b', String(n)), h('span', label), extra || null);
  return h('div.mp-stats',
    tile(m.agendas.length, '안건', ''),
    tile(c.d, '결정', '.d'),
    tile(c.t ? `${c.done}/${c.t}` : '0', '할 일', '.t', c.t ? h('i.mp-bar', h('i', { style: { width: pct + '%' } })) : null),
    tile(c.wait, c.wait ? '답변 대기' : '질문 ' + c.q, c.wait ? '.q.warn' : '.q'));
}
function elapsed(m) {
  const w = m.when; if (!w.date || !w.start || w.end) return null;
  const st = new Date(`${w.date}T${w.start}`), min = Math.floor((Date.now() - st) / 60000);
  if (isNaN(min) || min < 0 || min > 12 * 60) return null;
  return h('span.mp-live', { title: '시작 시각부터 지난 시간' }, h('i'), `진행 ${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`);
}

// 빠른 입력: 종류를 고르고 한 줄 적어 Enter
function capture(m) {
  const secs = m.sections;
  if (S.section != null && !secs[S.section]) S.section = null;
  const input = h('textarea.mp-cap-in', { rows: 1, placeholder: { 메모: '메모를 적고 Enter', 질문: '질문을 적고 Enter', 결정: '결정한 내용을 적고 Enter', '할 일': '할 일을 적고 Enter' }[S.kind], 'aria-label': '회의 내용 빠르게 넣기', 'data-key': 'cap' });
  input.value = S.text;
  const grow = () => { input.style.height = 'auto'; input.style.height = Math.min(120, input.scrollHeight) + 'px'; };
  input.addEventListener('input', () => { S.text = input.value; grow(); });
  const add = () => {
    const body = input.value.trim(); if (!body) return;
    if (!activeView()) { toast('열린 문서가 없습니다 — ‘새 회의록’으로 시작하세요', { kind: 'warn' }); return; }
    S.text = '';
    const o = { section: S.section, token: firstToken() };
    if (S.kind === '할 일') { o.who = S.who; o.due = S.due; S.due = ''; }
    S.focusKey = 'cap';
    apply(M.addItem(text(), S.kind, body, o), { reveal: true });
  };
  input.addEventListener('keydown', (e) => { if (e.isComposing) return; if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); add(); } else if (e.altKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); const i = ADD_KINDS.indexOf(S.kind) + (e.key === 'ArrowDown' ? 1 : -1); S.kind = ADD_KINDS[(i + ADD_KINDS.length) % ADD_KINDS.length]; S.text = input.value; S.focusKey = 'cap'; render(true); } });
  setTimeout(grow, 0);
  const kinds = h('div.mp-kinds', { role: 'radiogroup', 'aria-label': '넣을 종류' }, ...ADD_KINDS.map((k) => h('button.mp-kind.mtag-' + KCLS[k] + (S.kind === k ? '.on' : ''), { type: 'button', role: 'radio', 'aria-checked': String(S.kind === k), title: `${k} (입력 칸에서 Alt+↑·↓로 바꿈)`, onclick: () => { S.kind = k; S.focusKey = 'cap'; render(true); } }, k)));
  const where = secs.length ? h('select.mp-sel', { 'aria-label': '넣을 안건', title: '어느 안건에 넣을지', 'data-key': 'capsec', onchange: (e) => { S.section = e.target.value === '' ? null : +e.target.value; } },
    h('option', { value: '', selected: S.section == null }, '논의 내용 맨 위'), ...secs.map((s, i) => h('option', { value: String(i), selected: S.section === i }, `${CIRC[s.agenda >= 0 ? s.agenda : i] || i + 1} ${s.title}`))) : null;
  if (secs.length && S.section == null && !S.sectionTouched) { S.section = lastUsedSection(m); if (where) where.value = S.section == null ? '' : String(S.section); }
  if (where) where.addEventListener('change', () => { S.sectionTouched = true; });
  const todo = S.kind === '할 일' ? h('div.mp-cap-todo',
    h('select.mp-sel', { 'aria-label': '담당', 'data-key': 'capwho', onchange: (e) => { S.who = e.target.value; } }, h('option', { value: '' }, '담당 없음'), ...m.people.map(p => h('option', { value: p, selected: S.who === p }, p))),
    h('input.mp-in.mp-due', { type: 'text', placeholder: '기한 (예: 12/20)', value: S.due, 'aria-label': '기한', 'data-key': 'capdue', oninput: (e) => { S.due = e.target.value; } })) : null;
  return h('section.mp-card.mp-capture', h('div.mp-cap-top', kinds, where), h('div.mp-cap-row', input, h('button.mp-send', { type: 'button', title: '넣기 (Enter)', 'aria-label': '넣기', onclick: add }, svg(I.plus, 17))), todo);
}
// 커서가 있는 안건 칸(없으면 마지막으로 적은 칸)
function lastUsedSection(m) {
  const v = activeView(); if (!v) return null;
  const ln = v.state.doc.lineAt(v.state.selection.main.head).number - 1;
  const i = m.sections.findIndex(s => ln >= s.head && ln < s.end);
  return i >= 0 ? i : null;
}

// 항목 한 줄
function itemRow(m, it) {
  const editing = S.editing === it.line;
  const row = h('li.mp-item.k-' + KCLS[it.kind] + (it.done ? '.done' : ''), { 'data-line': String(it.line) });
  const kindBtn = h('button.mp-tagbtn', { type: 'button', title: '종류 바꾸기', 'aria-label': `종류: ${it.kind} — 눌러서 바꾸기`, onclick: (e) => kindMenu(e.currentTarget, it) }, tag(it.kind));
  let main;
  if (editing) {
    const inp = h('textarea.mp-edit', { rows: 1, 'aria-label': '내용 고치기', 'data-key': 'edit' }); inp.value = it.text;
    const done = (save) => { S.editing = null; if (save && inp.value.trim() && inp.value.trim() !== it.text) apply(M.editItem(text(), it.line, { text: inp.value })); else render(true); };
    inp.addEventListener('keydown', (e) => { if (e.isComposing) return; if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); done(true); } else if (e.key === 'Escape') { e.preventDefault(); done(false); } });
    inp.addEventListener('blur', () => { if (S.editing === it.line) done(true); });
    setTimeout(() => { inp.style.height = Math.min(140, inp.scrollHeight) + 'px'; }, 0);
    main = inp;
  } else main = h('button.mp-text', { type: 'button', title: '글에서 이 줄로 가기 (두 번 누르면 고치기)', onclick: () => go(it.line), ondblclick: () => { S.editing = it.line; S.focusKey = 'edit'; render(true); } }, it.text || '(내용 없음)');
  const tools = h('span.mp-tools',
    h('button', { type: 'button', title: '고치기', 'aria-label': '고치기', onclick: () => { S.editing = it.line; S.focusKey = 'edit'; render(true); } }, svg(I.pen, 13)),
    h('button', { type: 'button', title: '지우기 (Ctrl+Z로 되돌림)', 'aria-label': '지우기', onclick: () => { apply(M.removeItem(text(), it.line)); toast('지웠습니다 — Ctrl+Z로 되돌릴 수 있습니다', { ms: 2500 }); } }, svg(I.trash, 13)));
  if (it.kind === '할 일') {
    const cb = h('input.mp-check', { type: 'checkbox', checked: !!it.done, title: it.done ? '다시 할 일로' : '완료로 표시', 'aria-label': '완료', onchange: () => apply(M.editItem(text(), it.line, { done: !it.done })) });
    const who = h('select.mp-pill' + (it.who ? '' : '.empty'), { 'aria-label': '담당', title: '담당', onchange: (e) => apply(M.editItem(text(), it.line, { who: e.target.value })) },
      h('option', { value: '' }, '담당'), ...[...new Set([...m.people, it.who].filter(Boolean))].map(p => h('option', { value: p, selected: p === it.who }, p)));
    const due = commitInput(h('input.mp-pill.mp-duein' + (it.due ? '' : '.empty'), { type: 'text', value: it.due, placeholder: '기한', 'aria-label': '기한', title: '기한', size: Math.max(4, (it.due || '기한').length + 1) }), (v) => apply(M.editItem(text(), it.line, { due: v.trim() })));
    row.append(cb, h('div.mp-main', main, h('div.mp-meta', who, due)), tools);
  } else if (it.kind === '질문') {
    const answers = [...(it.inline ? [{ text: it.inline, line: it.line, inline: true }] : []), ...it.answers];
    const ansList = answers.map(a => h('div.mp-answer', svg(I.reply, 13), h('button.mp-text', { type: 'button', onclick: () => go(a.line) }, a.text)));
    const ai = h('input.mp-ans-in', { type: 'text', placeholder: answers.length ? '답변 더 적기' : '답변 적고 Enter', 'aria-label': '답변 적기', 'data-key': 'ans' + it.line });
    ai.addEventListener('keydown', (e) => { if (e.isComposing) return; if (e.key === 'Enter' && ai.value.trim()) { e.preventDefault(); apply(M.addAnswer(text(), it.line, ai.value)); } });
    row.append(kindBtn, h('div.mp-main', main, ...ansList, h('div.mp-answer.mp-answer-new' + (answers.length ? '' : '.wait'), answers.length ? svg(I.reply, 13) : h('span.mp-waitdot', { title: '답변 대기' }), ai)), tools);
  } else row.append(kindBtn, h('div.mp-main', main), tools);
  return row;
}
function kindMenu(anchor, it) {
  document.querySelector('.mp-menu')?.remove();
  const r = anchor.getBoundingClientRect();
  const close = () => { menu.remove(); document.removeEventListener('mousedown', out, true); };
  const menu = h('div.mp-menu', { role: 'menu', style: { left: r.left + 'px', top: r.bottom + 4 + 'px' } }, ...ADD_KINDS.filter(k => k !== it.kind).map(k => h('button', { type: 'button', role: 'menuitem', onclick: () => { close(); apply(M.editItem(text(), it.line, { kind: k })); } }, tag(k), '(으)로 바꾸기')));
  const out = (e) => { if (!menu.contains(e.target)) close(); };
  document.body.append(menu); document.addEventListener('mousedown', out, true);
}
const list = (m, items, empty) => items.length ? h('ul.mp-list', ...items.map(it => itemRow(m, it))) : h('p.mp-none', empty);

// 안건별 보기
function byAgenda(m) {
  const out = [];
  const loose = m.items.filter(it => it.section < 0);
  const card = (n, title, items, sec, agendaIdx) => {
    const cnt = (k) => items.filter(i => i.kind === k).length;
    const head = h('div.mp-ag-head',
      h('span.mp-num', n),
      agendaIdx != null && agendaIdx >= 0
        ? commitInput(h('input.mp-ag-title', { type: 'text', value: title, 'aria-label': '안건 이름', 'data-key': 'ag' + agendaIdx }), (v) => { if (v.trim() && v.trim() !== title) apply(M.renameAgenda(text(), agendaIdx, v)); })
        : h('span.mp-ag-title.plain', title),
      h('span.mp-ag-counts', ...['결정', '할 일', '질문', '메모'].filter(k => cnt(k)).map(k => h('span.mtag.mtag-' + KCLS[k], { title: k }, String(cnt(k))))),
      sec != null ? h('button.mp-ag-go', { type: 'button', title: '여기에 적기 — 입력 칸이 이 안건으로 맞춰지고 글도 이 안건으로 갑니다', onclick: () => { S.section = sec; S.sectionTouched = true; S.focusKey = 'cap'; go(m.sections[sec].head); render(true); S.el.querySelector('.mp-cap-in')?.focus(); } }, '여기에 적기') : null);
    return h('section.mp-card.mp-agenda' + (sec != null && S.section === sec ? '.target' : ''), head, list(m, items, '아직 적은 것이 없습니다'));
  };
  if (loose.length) out.push(card('·', m.sections.length ? '안건 밖에 적은 것' : '논의 내용', loose, null, null));
  m.sections.forEach((s, i) => out.push(card(CIRC[s.agenda >= 0 ? s.agenda : i] || String(i + 1), s.title || '(이름 없는 안건)', m.items.filter(it => it.section === i), i, s.agenda)));
  // 논의 칸이 없는 안건(목록에만 있는 것)
  m.agendas.forEach((a, i) => { if (!m.sections.some(s => s.agenda === i)) out.push(card(CIRC[i] || String(i + 1), a.text, [], null, i)); });
  const add = h('input.mp-ag-add', { type: 'text', placeholder: '+ 안건 더하기', 'aria-label': '안건 더하기', 'data-key': 'agadd' });
  add.addEventListener('keydown', (e) => { if (e.isComposing) return; if (e.key === 'Enter' && add.value.trim()) { e.preventDefault(); S.focusKey = 'agadd'; apply(M.addAgenda(text(), add.value, { token: firstToken() })); } });
  out.push(add);
  return out;
}
// 종류별 보기
function byKind(m) {
  const grp = (kind, label, empty) => { const items = m.items.filter(i => i.kind === kind); return h('section.mp-card.mp-group', h('div.mp-ag-head', tag(kind), h('span.mp-ag-title.plain', label), h('span.mp-count', String(items.length))), list(m, items, empty)); };
  return [grp('결정', '결정한 것', '아직 결정한 것이 없습니다'), grp('할 일', '할 일', '아직 할 일이 없습니다'), grp('질문', '질문과 답변', '아직 질문이 없습니다'), grp('메모', '메모', '아직 메모가 없습니다')];
}

// ---------- 그리기 ----------
function render(force) {
  if (!S.el || S.el.hidden) return;
  const d = activeDoc(), t = d ? getText(d) : '';
  const key = (d ? d.id : '') + '|' + t.length + '|' + S.kind + S.section + S.view + S.editing + '|' + hash(t);
  if (!force && key === S.key) return;
  S.key = key;
  const inside = S.el.contains(document.activeElement);
  const active = document.activeElement, keep = S.focusKey || (S.el.contains(active) && active.dataset ? active.dataset.key : null);
  const sel = keep && active && 'selectionStart' in active && S.el.contains(active) ? [active.selectionStart, active.selectionEnd, active.value] : null;
  S.focusKey = null;
  const scroll = S.body ? S.body.scrollTop : 0;
  const m = M.parseMeeting(t);
  const head = h('header.mp-top', h('div.mp-top-title', svg(I.note, 16), h('b', '회의록'), elapsed(m)),
    h('button.mp-top-btn', { type: 'button', title: '새 회의록 만들기', onclick: () => runCommand('meetingNew') }, svg(I.plus, 14), '새 회의록'),
    h('button.mp-x', { type: 'button', title: '회의록 창 닫기', 'aria-label': '회의록 창 닫기', onclick: () => toggleMeetPanel(false) }, svg(I.x, 15)));
  let body;
  if (!d) body = h('div.mp-body', h('div.mp-empty', h('div.mp-empty-art', svg(I.note, 34)), h('h3', '열린 문서가 없습니다'), h('p', '회의 이름·일시·장소·참석자를 넣고 바로 적기 시작하세요.'), h('button.btn.primary', { type: 'button', onclick: () => runCommand('meetingNew') }, '새 회의록 만들기')));
  else if (!m.isMeeting && !m.items.length && !Object.keys(m.info).length) body = h('div.mp-body', h('div.mp-empty', h('div.mp-empty-art', svg(I.note, 34)), h('h3', '이 문서는 회의록이 아닙니다'), h('p', '새 회의록을 만들거나, 아래 입력 칸에 적으면 이 문서 끝에 [메모]·[결정]·[할 일] 표시와 함께 들어갑니다.'), h('button.btn.primary', { type: 'button', onclick: () => runCommand('meetingNew') }, '새 회의록 만들기')), capture(m));
  else {
    const seg = h('div.mp-seg', { role: 'tablist' }, ...[['agenda', '안건별'], ['kind', '종류별']].map(([k, l]) => h('button' + (S.view === k ? '.on' : ''), { type: 'button', role: 'tab', 'aria-selected': String(S.view === k), onclick: () => { S.view = k; settings.meetPanelView = k; saveSettings(); render(true); } }, l)));
    body = h('div.mp-body', hero(m), stats(m), capture(m), h('div.mp-viewbar', seg, h('span.mp-hint', '두 번 누르면 고치기')), ...(S.view === 'kind' ? byKind(m) : byAgenda(m)));
  }
  const foot = d ? h('footer.mp-foot',
    h('button.btn.small', { type: 'button', title: '결정 사항·할 일·질문·메모 칸을 지금 내용으로 새로 씁니다', onclick: () => runCommand('meetingSummary') }, '정리 칸에 반영'),
    h('button.btn.small.primary', { type: 'button', title: '끝 시각을 지금으로 넣고 정리 칸에 반영합니다', onclick: () => runCommand('meetingEnd') }, '회의 끝내기')) : null;
  S.body = body;
  S.el.replaceChildren(head, body, foot || '');
  body.scrollTop = scroll;
  body.tabIndex = -1;
  if (inside && !keep) body.focus({ preventScroll: true });   // 누른 단추가 다시 그려져 사라져도 창 안에 머묾(Ctrl+Z가 바로 듣게)
  if (keep) { const n = S.el.querySelector(`[data-key="${keep}"]`); if (n) { n.focus({ preventScroll: true }); if (sel && n.value === sel[2]) { try { n.setSelectionRange(sel[0], sel[1]); } catch {} } } }
}
const hash = (s) => { let x = 0; for (let i = 0; i < s.length; i += 1 + (s.length >> 12)) x = (x * 31 + s.charCodeAt(i)) | 0; return x; };
const renderSoon = debounce(() => render(false), 140);

// ---------- 열고 닫기 ----------
export function mountMeetPanel(el) {
  S.el = el; S.view = settings.meetPanelView || 'agenda';
  on('docchange', renderSoon); on('active', renderSoon); on('tabs', renderSoon);
  // 창에서 고친 것도 Ctrl+Z로 되돌림(입력 칸에 적던 글이 있으면 그 칸 안에서만)
  el.addEventListener('keydown', (e) => {
    if (e.isComposing || !(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase(); if (k !== 'z' && k !== 'y') return;
    const t = e.target, typing = /^(INPUT|TEXTAREA)$/.test(t.tagName) && t.type !== 'checkbox' && t.value !== (t.defaultValue || '');
    if (typing) return;
    e.preventDefault(); e.stopPropagation();
    runCommand(k === 'y' || e.shiftKey ? 'redo' : 'undo');
  });
  el.hidden = !settings.meetPanel;
  if (settings.meetPanel) { render(true); tick(); }
}
function tick() { clearInterval(S.timer); S.timer = setInterval(() => { if (S.el && !S.el.hidden && !S.el.contains(document.activeElement)) render(true); }, 30000); }
export function toggleMeetPanel(open) {
  const v = open == null ? !settings.meetPanel : !!open;
  settings.meetPanel = v; saveSettings();
  if (!S.el) return;
  S.el.hidden = !v;
  emit('layout');
  if (v) { render(true); tick(); } else { clearInterval(S.timer); activeView()?.focus(); }
}
export const focusCapture = () => { toggleMeetPanel(true); setTimeout(() => S.el?.querySelector('.mp-cap-in')?.focus(), 220); };
