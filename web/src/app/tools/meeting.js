// 회의록 모드: 머리 정보(회의명·일시·장소·참석자·작성자)를 넣어 새 회의록을 만들고,
// 회의 중에는 [질문]·[답변]·[메모]·[결정]·[할 일] 표시를 붙여 적은 뒤, 사이드바 ‘회의’에서 모아 보고 정리 칸에 반영
import { settings, saveSettings } from '../store.js';
import { h, dialog, toast } from '../util.js';
import { activeView, activeDoc, getText, newUntitled } from '../core.js';
import { fmtDate, fmtTime } from './datetime.js';
import { parseLine, currentSet, tokenFor, indentUnit } from './parasym.js';

export const TAGS = ['질문', '답변', '메모', '결정', '할 일', '완료'];
export const TAG_RE = /\[(질문|답변|메모|결정|할 일|완료)\]/;
const TAG_RE_G = /\[(질문|답변|메모|결정|할 일|완료)\]/g;
const SUMMARY_HEAD = /^(#{1,6})\s*(?:\d+\.\s*)?(결정\s*사항|할\s*일|질문\s*[·ㆍ,]\s*메모|질문|메모|정리)\s*$/;
const p2 = (n) => String(n).padStart(2, '0');

// ---------- 새 회의록 ----------
const recent = () => settings.meetingRecent || { places: [], people: [], author: '', titles: [] };
function remember(r) { settings.meetingRecent = r; saveSettings(); }
const pushUniq = (arr, vals, max = 30) => { for (const v of vals) { const t = v.trim(); if (!t) continue; const i = arr.indexOf(t); if (i >= 0) arr.splice(i, 1); arr.unshift(t); } return arr.slice(0, max); };

export function meetingTemplate(f) {
  const set = currentSet(), lv0 = set.levels[0];
  const d = f.date ? new Date(f.date + 'T00:00') : new Date();
  const when = `${fmtDate(d, 'dot')} ${f.start || ''}~${f.end || ''}`.trim();
  const people = f.people.split(/[,，、]/).map(s => s.trim()).filter(Boolean);
  const agendas = f.agenda.split('\n').map(s => s.trim()).filter(Boolean);
  const circ = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
  const first = lv0 === '1.' ? '1.' : /\d/.test(lv0) ? lv0.replace(/\d+/, '1') : /[가-하]/.test(lv0) ? lv0.replace(/[가-하]/, '가') : /[Ⅰ-Ⅻ]/.test(lv0) ? lv0.replace(/[Ⅰ-Ⅻ]/, 'Ⅰ') : /[①-⑳]/.test(lv0) ? '①' : lv0;
  const L = [
    `# 회의록 — ${f.title || '회의'}`, '',
    '| 항목 | 내용 |', '|---|---|',
    `| 회의명 | ${f.title || ''} |`,
    `| 일시 | ${when} |`,
    `| 장소 | ${f.place || ''} |`,
    `| 참석자 | ${people.join(', ')}${people.length ? ` (${people.length}명)` : ''} |`,
    `| 작성자 | ${f.author || ''} |`, '',
    '## 1. 안건', ''
  ];
  if (agendas.length) agendas.forEach((a, i) => L.push(`${circ[i] || (i + 1) + '.'} ${a}`)); else L.push('① ');
  L.push('', '## 2. 논의 내용', '');
  const sections = agendas.length ? agendas : [''];
  sections.forEach((a, i) => { if (a) L.push(`### ${circ[i] || (i + 1) + '.'} ${a}`, ''); L.push(first + ' ', ''); });
  L.push('## 3. 결정 사항', '', '## 4. 할 일', '', '## 5. 질문·메모', '', '## 6. 다음 회의', '', '- 일시: ', '- 장소: ', '');
  return L.join('\n');
}
export async function newMeetingDialog() {
  const r = recent(), now = new Date();
  const field = (label, input) => h('label.mt-field', h('span', label), input);
  const title = h('input.field', { type: 'text', placeholder: '예: 주간 업무 회의', list: 'mt-titles' });
  const date = h('input.field', { type: 'date', value: `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate())}` });
  const start = h('input.field', { type: 'time', value: fmtTime(now, 10, 'nearest') });
  const end = h('input.field', { type: 'time' });
  const place = h('input.field', { type: 'text', placeholder: '예: 본관 3층 회의실', list: 'mt-places', value: r.places[0] || '' });
  const people = h('input.field', { type: 'text', placeholder: '쉼표로 나눠 적기 — 예: 김민준, 이서연' });
  const author = h('input.field', { type: 'text', value: r.author || '' });
  const agenda = h('textarea.field', { rows: 4, placeholder: '안건을 한 줄에 하나씩 (비워 두어도 됩니다)' });
  const addPerson = (n) => { const cur = people.value.split(/[,，]/).map(s => s.trim()).filter(Boolean); if (!cur.includes(n)) cur.push(n); people.value = cur.join(', '); };
  const chips = r.people.length ? h('div.mt-chips', h('span.muted.small', '최근 참석자'), ...r.people.slice(0, 16).map(n => h('button.chip', { type: 'button', onclick: () => addPerson(n) }, n))) : null;
  const body = h('div.mt-form',
    h('datalist', { id: 'mt-places' }, ...r.places.map(p => h('option', { value: p }))),
    h('datalist', { id: 'mt-titles' }, ...(r.titles || []).map(p => h('option', { value: p }))),
    field('회의명', title),
    h('div.mt-row', field('날짜', date), field('시작', start), field('끝', end)),
    field('장소', place), field('참석자', people), chips, field('작성자', author), field('안건', agenda),
    h('p.muted.small', `논의 내용은 ‘${currentSet().name}’ 문단기호로 시작합니다(문단기호 설정에서 바꿈). 회의 중에는 Alt+Shift+Q로 질문·답변·메모·결정·할 일 표시를 붙이세요.`));
  const ok = await dialog({ title: '새 회의록', className: 'mt-dialog', body, focusSel: 'input.field', buttons: [{ label: '취소', value: false }, { label: '회의록 만들기', value: true, primary: true }] });
  if (!ok) return;
  const f = { title: title.value.trim(), date: date.value, start: start.value, end: end.value, place: place.value.trim(), people: people.value, author: author.value.trim(), agenda: agenda.value };
  remember({ places: pushUniq([...r.places], [f.place]), people: pushUniq([...r.people], f.people.split(/[,，、]/)), author: f.author, titles: pushUniq([...(r.titles || [])], [f.title], 15) });
  const text = meetingTemplate(f);
  const ymd = (f.date || '').replace(/-/g, '') || `${now.getFullYear()}${p2(now.getMonth() + 1)}${p2(now.getDate())}`;
  const name = `회의록_${ymd}${f.title ? '_' + f.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() : ''}.md`;
  const d = newUntitled(text, name);
  d.meeting = true;
  // 커서: 논의 내용의 첫 항목
  const v = activeView();
  if (v) { const i = text.indexOf('## 2. 논의 내용'); const lines = text.slice(i).split('\n'); let off = i; for (const l of lines) { if (parseLine(l) && !/^#/.test(l)) { off += l.length; break; } off += l.length + 1; } v.dispatch({ selection: { anchor: Math.min(off, v.state.doc.length) }, scrollIntoView: true }); v.focus(); }
  settings.sidebar = true; settings.sidebarTab = 'meet'; saveSettings();
  const { emit } = await import('../core.js'); emit('layout');
  toast('회의록을 만들었습니다 — Alt+Shift+Q: 질문·메모·결정·할 일 넣기', { kind: 'ok', ms: 3500 });
}

// ---------- 표시 넣기 ----------
export function insertTag(kind, view = activeView()) {
  if (!view) return;
  const st = view.state, doc = st.doc, line = doc.lineAt(st.selection.main.head);
  const tag = `[${kind}] `;
  let p = parseLine(line.text);
  // 답변 줄 다음에 다른 표시를 넣으면 질문과 같은 단계로 돌아감
  if (p && kind !== '답변' && /\[답변\]/.test(line.text)) {
    for (let n = line.number - 1; n >= 1 && n > line.number - 30; n--) { const q = parseLine(doc.line(n).text); if (q && q.level < p.level) { p = { ...q, text: 'x' }; break; } }
  }
  let changes, anchor;
  if (kind === '답변') {
    // 답변은 한 단계 아래 줄로
    const lv = p ? Math.min(p.set.levels.length - 1, p.level + 1) : 0;
    const set = p ? p.set : currentSet();
    const tok = tokenFor(doc, line.number + 1, set, lv);
    const pre = ' '.repeat(lv * indentUnit()) + tok + ' ';
    const ins = '\n' + pre + tag; changes = { from: line.to, insert: ins }; anchor = line.to + ins.length;
  } else if (!line.text.trim()) {
    changes = { from: line.from, to: line.to, insert: tag }; anchor = line.from + tag.length;
  } else if (p && !p.text.trim()) {
    changes = { from: line.to, insert: (/\s$/.test(line.text) ? '' : ' ') + tag }; anchor = line.to + changes.insert.length;
  } else if (p) {
    const tok = p.spec.kind === 'fixed' ? p.tok : tokenFor(doc, line.number + 1, p.set, p.level);
    const ins = '\n' + p.indent + tok + ' ' + tag; changes = { from: line.to, insert: ins }; anchor = line.to + ins.length;
  } else {
    const ins = '\n' + tag; changes = { from: line.to, insert: ins }; anchor = line.to + ins.length;
  }
  if (kind === '할 일') { const extra = '  (담당: , 기한: )'; changes.insert += extra; }
  view.dispatch({ changes, selection: { anchor }, userEvent: 'input', scrollIntoView: true });
  view.focus();
}
// 숫자 하나로 고르는 작은 창
export function tagPicker() {
  const v = activeView(); if (!v) return;
  document.querySelector('.mt-picker')?.remove();
  const kinds = ['질문', '답변', '메모', '결정', '할 일'];
  const c = v.coordsAtPos(v.state.selection.main.head) || { left: 200, bottom: 200 };
  const close = () => { box.remove(); document.removeEventListener('keydown', key, true); document.removeEventListener('mousedown', out, true); v.focus(); };
  const pick = (k) => { close(); insertTag(k, v); };
  const box = h('div.mt-picker', { role: 'menu', style: { left: Math.min(window.innerWidth - 260, c.left) + 'px', top: Math.min(window.innerHeight - 70, c.bottom + 6) + 'px' } },
    ...kinds.map((k, i) => h('button.mt-pick.mtag-' + tagCls(k), { type: 'button', role: 'menuitem', onclick: () => pick(k) }, h('kbd', String(i + 1)), k)));
  const key = (e) => { if (e.isComposing) return; if (/^[1-5]$/.test(e.key)) { e.preventDefault(); e.stopPropagation(); pick(kinds[+e.key - 1]); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
  const out = (e) => { if (!box.contains(e.target)) close(); };
  document.body.append(box);
  document.addEventListener('keydown', key, true); document.addEventListener('mousedown', out, true);
}
export const tagCls = (k) => ({ 질문: 'q', 답변: 'a', 메모: 'm', 결정: 'd', '할 일': 't', 완료: 'done' })[k] || 'm';

// ---------- 모으기 ----------
const clean = (t) => t.replace(TAG_RE_G, '').replace(/\s+/g, ' ').trim();
export function collect(text) {
  const L = text.split('\n');
  const out = { info: {}, q: [], d: [], t: [], m: [], isMeeting: /^#\s*회의록/.test(L[0] || '') };
  let inSummary = false, sumLv = 0, fence = false;
  for (let i = 0; i < L.length; i++) {
    const l = L[i];
    if (/^\s{0,3}(`{3,}|~{3,})/.test(l)) { fence = !fence; continue; }
    if (fence) continue;
    const hm = /^(#{1,6})\s/.exec(l);
    if (hm) { const sm = SUMMARY_HEAD.exec(l.trim()); if (sm) { inSummary = true; sumLv = hm[1].length; } else if (inSummary && hm[1].length <= sumLv) inSummary = false; continue; }
    const row = /^\|\s*(회의명|일시|장소|참석자|작성자)\s*\|\s*(.*?)\s*\|\s*$/.exec(l);
    if (row) { out.info[row[1]] = row[2]; continue; }
    if (inSummary) continue;
    const m = TAG_RE.exec(l); if (!m) continue;
    const p = parseLine(l);
    const item = { line: i + 1, text: clean(p ? p.text : l), level: p ? p.level : 0 };
    if (m[1] === '질문') {
      // 답: 같은 줄의 → 뒤, 또는 바로 아래 더 깊은 줄의 [답변]
      const arrow = /(?:→|->|답[:：])\s*(.+)$/.exec(item.text);
      if (arrow) { item.answer = arrow[1].trim(); item.text = item.text.slice(0, arrow.index).trim(); }
      for (let k = i + 1; k < L.length && k < i + 12; k++) {
        const t = L[k]; if (!t.trim()) continue;
        if (/\[답변\]/.test(t)) { item.answer = (item.answer ? item.answer + ' / ' : '') + clean((parseLine(t) || { text: t }).text); continue; }
        break;
      }
      out.q.push(item);
    } else if (m[1] === '결정') out.d.push(item);
    else if (m[1] === '할 일' || m[1] === '완료') {
      item.done = m[1] === '완료';
      const who = /담당[:：]\s*([^,)，\n]*)/.exec(item.text), due = /기한[:：]\s*([^,)，\n]*)/.exec(item.text);
      item.who = who ? who[1].trim() : ''; item.due = due ? due[1].trim() : '';
      item.task = item.text.replace(/\(\s*담당[:：][^)]*\)/, '').replace(/\s+$/, '').trim();
      out.t.push(item);
    } else if (m[1] === '메모') out.m.push(item);
  }
  return out;
}

// ---------- 정리 칸에 반영 ----------
const CIRC = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
const num = (i) => CIRC[i] || `(${i + 1})`;
export function summaryParts(c) {
  const d = c.d.map((x, i) => `${num(i)} ${x.text}`);
  const t = c.t.map((x, i) => `${num(i)} ${x.task || x.text}${x.who || x.due ? ` — 담당: ${x.who || '미기재'}, 기한: ${x.due || '미기재'}` : ''}${x.done ? ' (완료)' : ''}`);
  const qm = [...c.q.map(x => `Q. ${x.text}${x.answer ? ` → A. ${x.answer}` : ' → 답변 대기'}`), ...c.m.map(x => `메모. ${x.text}`)].map((s, i) => `${num(i)} ${s}`);
  return { d, t, qm };
}
export function applySummary(view = activeView(), { quiet = false, extra = [] } = {}) {
  if (!view) return null;
  const doc = view.state.doc, text = doc.toString(), c = collect(text), parts = summaryParts(c);
  const L = text.split('\n');
  const find = (re) => L.findIndex(l => re.test(l.trim()) && /^#{1,6}\s/.test(l));
  const secs = [
    { re: /^#{1,6}\s*(?:\d+\.\s*)?결정\s*사항\s*$/, lines: parts.d, title: '결정 사항' },
    { re: /^#{1,6}\s*(?:\d+\.\s*)?할\s*일\s*$/, lines: parts.t, title: '할 일' },
    { re: /^#{1,6}\s*(?:\d+\.\s*)?질문\s*[·ㆍ,]?\s*메모\s*$/, lines: parts.qm, title: '질문·메모' }
  ];
  const changes = [...extra]; const missing = [];
  for (const s of secs) {
    const i = find(s.re);
    if (i < 0) { missing.push(s); continue; }
    const lv = /^(#+)/.exec(L[i])[1].length;
    let j = i + 1; while (j < L.length && !(/^(#{1,6})\s/.test(L[j]) && /^(#+)/.exec(L[j])[1].length <= lv)) j++;
    const from = doc.line(i + 1).to, to = j < L.length ? doc.line(j + 1).from : doc.length;
    const body = '\n\n' + (s.lines.length ? s.lines.join('\n') + '\n' : '') + (j < L.length ? '\n' : '');
    changes.push({ from, to, insert: body });
  }
  if (missing.length) {
    let add = (text.endsWith('\n') ? '' : '\n') + '\n## 정리\n';
    for (const s of missing) add += `\n### ${s.title}\n\n${s.lines.length ? s.lines.join('\n') + '\n' : ''}`;
    changes.push({ from: doc.length, insert: add });
  }
  view.dispatch({ changes, userEvent: 'input', scrollIntoView: false });
  if (!quiet) toast(`정리 칸에 넣었습니다 — 결정 ${c.d.length} · 할 일 ${c.t.length} · 질문 ${c.q.length} · 메모 ${c.m.length} (Ctrl+Z로 되돌림)`, { kind: 'ok', ms: 3500 });
  return c;
}
// 회의 끝내기: 일시의 끝 시각을 지금으로 + 정리 반영
export function endMeeting(view = activeView()) {
  if (!view) return;
  const doc = view.state.doc, t = fmtTime(new Date(), 1);
  const extra = [];
  for (let n = 1; n <= Math.min(doc.lines, 40); n++) {
    const l = doc.line(n), m = /^(\|\s*일시\s*\|\s*)(.*?)(\s*\|\s*)$/.exec(l.text);
    if (!m) continue;
    let v = m[2];
    v = /~\s*\d{1,2}:\d{2}\s*$/.test(v) ? v.replace(/~\s*\d{1,2}:\d{2}\s*$/, '~' + t) : /~\s*$/.test(v) ? v.replace(/~\s*$/, '~' + t) : v + '~' + t;
    extra.push({ from: l.from + m[1].length, to: l.from + m[1].length + m[2].length, insert: v });
    break;
  }
  const c = applySummary(view, { quiet: true, extra });
  toast(`회의를 마쳤습니다 — 끝 시각 ${t}, 결정 ${c.d.length} · 할 일 ${c.t.length} · 질문 ${c.q.length} · 메모 ${c.m.length}을 정리 칸에 넣음`, { kind: 'ok', ms: 4500 });
}
// 할 일 완료 표시 바꾸기
export function toggleDone(view, lineNo) {
  const l = view.state.doc.line(lineNo), m = /\[(할 일|완료)\]/.exec(l.text); if (!m) return;
  view.dispatch({ changes: { from: l.from + m.index, to: l.from + m.index + m[0].length, insert: m[1] === '완료' ? '[할 일]' : '[완료]' }, userEvent: 'input' });
}
export const isMeetingDoc = (d) => !!d && (d.meeting || /^#\s*회의록/.test(getText(d).slice(0, 60)));
export { activeDoc };
