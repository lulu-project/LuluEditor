// 날짜·요일·시각 넣기, 날짜 → 요일 찾기
import { settings, saveSettings } from '../store.js';
import { h, dialog, toast } from '../util.js';
import { activeView } from '../core.js';

export const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
export const DATE_FORMATS = [
  ['dot', '2026.11.20.(금)'], ['dotsp', '2026. 11. 20.(금)'], ['dash', '2026-11-20(금)'],
  ['kor', '2026년 11월 20일(금)'], ['korLong', '2026년 11월 20일 금요일'], ['short', '11.20.(금)']
];
const p2 = (n) => String(n).padStart(2, '0');
export function fmtDate(d, f = settings.dateFormat || 'dot') {
  const y = d.getFullYear(), m = d.getMonth() + 1, day = d.getDate(), w = WEEK[d.getDay()];
  switch (f) {
    case 'dotsp': return `${y}. ${m}. ${day}.(${w})`;
    case 'dash': return `${y}-${p2(m)}-${p2(day)}(${w})`;
    case 'kor': return `${y}년 ${m}월 ${day}일(${w})`;
    case 'korLong': return `${y}년 ${m}월 ${day}일 ${w}요일`;
    case 'short': return `${p2(m)}.${p2(day)}.(${w})`;
    default: return `${y}.${p2(m)}.${p2(day)}.(${w})`;
  }
}
// 시각: 정한 단위(기본 30분)로 가장 가까운 시각에 맞춤(반올림) 또는 내림
export function fmtTime(d, step = settings.timeStep || 30, mode = settings.timeRound || 'nearest') {
  let mins = d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
  mins = mode === 'floor' ? Math.floor(mins / step) * step : Math.round(mins / step) * step;
  mins = ((mins % 1440) + 1440) % 1440;
  return `${p2(Math.floor(mins / 60))}:${p2(mins % 60)}`;
}
const valid = (y, m, d) => { const t = new Date(y, m - 1, d); return t.getFullYear() === y && t.getMonth() === m - 1 && t.getDate() === d ? t : null; };
// 글 안의 날짜 찾기: 2026.11.20 / 2026. 11. 20. / 2026-11-20 / 2026/11/20 / 2026년 11월 20일 / 26.11.20 / 11월 20일 / 11.20.
const DATE_RE = /(?<![\d.])(?:(\d{4}|\d{2})\s*(?:[.\-/]|년)\s*(\d{1,2})\s*(?:[.\-/]|월)\s*(\d{1,2})(?:\s*일|\.)?|(\d{1,2})\s*월\s*(\d{1,2})\s*일|(\d{1,2})\.(\d{1,2})\.(?!\d))/g;
export function findDates(text, baseYear = new Date().getFullYear()) {
  const out = []; let m;
  DATE_RE.lastIndex = 0;
  while ((m = DATE_RE.exec(text))) {
    let y, mo, d;
    if (m[1]) { y = +m[1]; if (m[1].length === 2) y += 2000; mo = +m[2]; d = +m[3]; }
    else if (m[4]) { y = baseYear; mo = +m[4]; d = +m[5]; }
    else { y = baseYear; mo = +m[6]; d = +m[7]; }
    const date = valid(y, mo, d);
    if (date) out.push({ from: m.index, to: m.index + m[0].length, date, hasYear: !!m[1] });
  }
  return out;
}
export function parseDate(s) {
  s = String(s || '').trim();
  const now = new Date(); now.setHours(0, 0, 0, 0);
  if (/^(오늘|today)$/i.test(s)) return now;
  if (/^(내일)$/.test(s)) return new Date(now.getTime() + 864e5);
  if (/^(어제)$/.test(s)) return new Date(now.getTime() - 864e5);
  const rel = /^([+-])\s*(\d+)\s*(일|주|개월|달)?\s*(뒤|후|전)?$/.exec(s);
  if (rel) {
    const n = +rel[2] * (rel[1] === '-' ? -1 : 1), u = rel[3] || '일', t = new Date(now);
    if (u === '주') t.setDate(t.getDate() + n * 7); else if (u === '개월' || u === '달') t.setMonth(t.getMonth() + n); else t.setDate(t.getDate() + n);
    return t;
  }
  const r = /^(\d+)\s*(일|주|개월|달)\s*(뒤|후|전)$/.exec(s);
  if (r) return parseDate((r[3] === '전' ? '-' : '+') + r[1] + r[2]);
  const f = findDates(s); return f.length ? f[0].date : null;
}
const dday = (d) => { const t = new Date(); t.setHours(0, 0, 0, 0); const n = Math.round((d - t) / 864e5); return n === 0 ? '오늘' : n > 0 ? `${n}일 뒤 (D-${n})` : `${-n}일 전 (D+${-n})`; };

function insert(text) {
  const v = activeView(); if (!v) return;
  const s = v.state.selection.main;
  v.dispatch({ changes: { from: s.from, to: s.to, insert: text }, selection: { anchor: s.from + text.length }, userEvent: 'input', scrollIntoView: true });
  v.focus();
}
export const insertToday = () => insert(fmtDate(new Date()));
export const insertNow = () => insert(fmtTime(new Date()));
export const insertTodayNow = () => insert(fmtDate(new Date()) + ' ' + fmtTime(new Date()));

// 날짜 뒤의 요일 표시: '(금)', ' (금)', '(금요일)', ' 금요일'
const WD_AFTER = /^(\s?)\((월|화|수|목|금|토|일)(요일)?\)|^(\s)(월|화|수|목|금|토|일)요일/;
function weekdayEdits(text, offset = 0) {
  const edits = []; let fixed = 0, added = 0;
  for (const f of findDates(text)) {
    const w = WEEK[f.date.getDay()];
    const rest = text.slice(f.to, f.to + 6), m = WD_AFTER.exec(rest);
    if (m) {
      const cur = m[2] || m[5];
      if (cur !== w) { const s = f.to + m.index + (m[1] || m[4] || '').length + (m[2] ? 1 : 0); edits.push({ from: offset + s, to: offset + s + 1, insert: w }); fixed++; }
    } else { edits.push({ from: offset + f.to, to: offset + f.to, insert: `(${w})` }); added++; }
  }
  return { edits, fixed, added };
}
// 커서 자리(또는 선택한 글)의 날짜에 요일 붙이기·바로잡기
export function addWeekday() {
  const v = activeView(); if (!v) return;
  const st = v.state, sel = st.selection.main;
  let from, text;
  if (!sel.empty) { from = sel.from; text = st.sliceDoc(sel.from, sel.to); }
  else {
    const line = st.doc.lineAt(sel.head); const all = findDates(line.text);
    const pos = sel.head - line.from;
    const hit = all.find(f => pos >= f.from && pos <= f.to + 4) || all.filter(f => f.to <= pos).pop() || all[0];
    if (!hit) { toast('이 줄에서 날짜를 찾지 못했습니다. 날짜를 고르거나 ‘날짜·요일 찾기’를 쓰세요.', { kind: 'warn' }); return; }
    from = line.from + hit.from; text = line.text.slice(hit.from, Math.min(line.text.length, hit.to + 6));
  }
  const { edits, fixed, added } = weekdayEdits(text, from);
  if (!edits.length) { toast('요일이 이미 맞게 붙어 있습니다'); return; }
  v.dispatch({ changes: edits, userEvent: 'input' });
  toast(fixed ? `요일을 바로잡았습니다${added ? ` · ${added}곳 붙임` : ''}` : `요일을 붙였습니다`, { ms: 1800 });
}
// 문서 전체(연도가 있는 날짜만): 요일 붙이기·틀린 요일 바로잡기
export async function weekdayAll() {
  const v = activeView(); if (!v) return;
  const text = v.state.doc.toString();
  const { edits } = weekdayEdits(text);
  const dates = findDates(text);
  const keep = edits.filter(e => { const f = dates.find(x => x.to <= e.from && e.from - x.to <= 6); return f && f.hasYear; });
  if (!keep.length) { toast('바꿀 곳이 없습니다 — 연도가 있는 날짜의 요일이 모두 맞습니다'); return; }
  const ok = await dialog({ title: '문서 전체 날짜에 요일', body: h('p', `연도가 있는 날짜에서 요일을 붙이거나 틀린 요일을 바로잡습니다. 바뀌는 곳: ${keep.length}곳`), buttons: [{ label: '취소', value: false }, { label: '바꾸기', value: true, primary: true }] });
  if (!ok) return;
  v.dispatch({ changes: keep, userEvent: 'input' });
  toast(`${keep.length}곳을 고쳤습니다 — Ctrl+Z로 되돌릴 수 있습니다`, { kind: 'ok' });
}

// 날짜·요일 찾기 창: 날짜(또는 ‘+30’, ‘2주 뒤’)를 넣으면 요일·D-day를 보여 주고 원하는 형식으로 넣기
export function dateDialog() {
  const inp = h('input.field', { type: 'text', placeholder: '예: 2026.12.25  /  12월 25일  /  +30  /  2주 뒤', 'aria-label': '날짜' });
  const out = h('div.dt-out');
  let fmt = settings.dateFormat || 'dot';
  const fmts = h('div.dt-fmts');
  const draw = () => {
    const d = parseDate(inp.value || '오늘');
    if (!d) { out.replaceChildren(h('span.muted', '날짜를 읽지 못했습니다')); fmts.replaceChildren(); return; }
    out.replaceChildren(h('b', `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 ${WEEK[d.getDay()]}요일`), h('span.muted', ' · ' + dday(d)));
    fmts.replaceChildren(...DATE_FORMATS.map(([k]) => h('label.mg-radio', h('input', { type: 'radio', name: 'dtfmt', checked: k === fmt, onchange: () => { fmt = k; } }), h('span', fmtDate(d, k)))));
  };
  inp.addEventListener('input', draw); draw();
  return dialog({
    title: '날짜·요일 찾기', className: 'dt-dialog', focusSel: 'input.field',
    body: h('div.dt-wrap', inp, out, h('div.dt-label', '넣을 형식'), fmts, h('p.muted.small', '비워 두면 오늘입니다. ‘+7’, ‘-3’, ‘2주 뒤’, ‘3개월 후’, ‘내일’도 됩니다. 고른 형식은 ‘오늘 날짜 넣기’에도 그대로 씁니다.')),
    buttons: [{ label: '닫기', value: false }, { label: '넣기', value: true, primary: true }]
  }).then((ok) => {
    settings.dateFormat = fmt; saveSettings();
    const d = parseDate(inp.value || '오늘');
    if (ok && d) insert(fmtDate(d, fmt));
  });
}
