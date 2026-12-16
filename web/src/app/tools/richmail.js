// 글자 색 넣기와 메일용 서식 복사 창
import { settings, saveSettings } from '../store.js';
import { h, dialog, toast } from '../util.js';
import { activeView, activeDoc, getText } from '../core.js';
import { MARKS, MARK_NAMES, TAG_RE, styleOf } from './marks.js';
import { buildMailHtml, copyRich, PRINT_COLORS, printColorPicker } from '../preview.js';
import { stripMarkdown } from '../../engine/texttools.js';

// 고른 글을 <파랑>…</파랑>으로 감싸기(이미 같은 색으로 감싸여 있으면 풀기). 고른 글이 없으면 빈 태그를 넣고 그 안에 커서
export function wrapMark(name) {
  const v = activeView(); if (!v) return;
  const st = v.state, open = `<${name}>`, close = `</${name}>`;
  const changes = [], ranges = [];
  for (const r of st.selection.ranges) {
    const before = st.sliceDoc(Math.max(0, r.from - open.length), r.from), after = st.sliceDoc(r.to, r.to + close.length);
    const inner = st.sliceDoc(r.from, r.to);
    if (before === open && after === close) { changes.push({ from: r.from - open.length, to: r.from, insert: '' }, { from: r.to, to: r.to + close.length, insert: '' }); continue; }
    if (inner.startsWith(open) && inner.endsWith(close)) { changes.push({ from: r.from, to: r.to, insert: inner.slice(open.length, -close.length) }); continue; }
    changes.push({ from: r.from, insert: open }, { from: r.to, insert: close });
    ranges.push(r);
  }
  v.dispatch({ changes, userEvent: 'input' });
  if (st.selection.main.empty && ranges.length) { const p = st.selection.main.from + open.length; v.dispatch({ selection: { anchor: p } }); }
  v.focus();
}
// 고른 부분(없으면 커서가 있는 줄)의 글자 색 태그 지우기
export function clearMarks() {
  const v = activeView(); if (!v) return;
  const st = v.state, s = st.selection.main;
  const from = s.empty ? st.doc.lineAt(s.head).from : s.from, to = s.empty ? st.doc.lineAt(s.head).to : s.to;
  const t = st.sliceDoc(from, to), out = t.replace(TAG_RE, '');
  if (t === out) { toast('지울 글자 색이 없습니다'); return; }
  v.dispatch({ changes: { from, to, insert: out }, userEvent: 'input' }); v.focus();
}
export function markPopover(anchor, popup) {
  const m = h('div.pop-menu.mk-pop', { role: 'menu' },
    h('div.pop-head', '글자 색 — 고른 글에 입히기'),
    ...MARK_NAMES.map((n, i) => h('button.pop-item', { type: 'button', onclick: () => { m.remove(); wrapMark(n); } },
      h('span.mk-chip', { style: styleOf(MARKS[n]) + (MARKS[n].color ? '' : ';color:inherit') }, n === '형광' ? '형광펜' : n === '밑줄' ? '밑줄' : '가나다 ' + n),
      i < 5 ? h('kbd.pop-kbd', `Ctrl+Alt+${i + 1}`) : null)),
    h('div.menu-sep'),
    h('button.pop-item', { type: 'button', onclick: () => { m.remove(); clearMarks(); } }, h('span', '글자 색 지우기'), h('kbd.pop-kbd', 'Ctrl+Alt+0')),
    h('p.pop-note', '문서에는 <파랑>글자</파랑>처럼 들어가고, 미리보기·PDF·HWPX·워드·메일 복사에서 색으로 나옵니다. MD 지우기를 하면 태그는 빠집니다.'));
  popup(m, anchor);
}
// 메일 모양으로 보기·복사
export async function mailDialog() {
  const d = activeDoc(), v = activeView(); if (!d || !v) return;
  const sel = v.state.selection.main;
  let scope = sel.empty ? 'all' : 'sel';
  const src = () => scope === 'sel' ? v.state.sliceDoc(sel.from, sel.to) : getText(d);
  const frame = h('iframe.mail-frame', { title: '메일 모양 미리보기', sandbox: 'allow-same-origin' });
  let html = '', plain = '';
  const draw = async () => {
    html = await buildMailHtml(src(), d.lang === 'html' ? 'text' : d.lang);
    plain = stripMarkdown(src(), { removeBlank: false });
    frame.srcdoc = `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;padding:16px 18px;background:#fff">${html}</body></html>`;
  };
  const seg = (key, opts, cur) => h('div.seg', opts.map(([val, l]) => h('button.seg-btn', { type: 'button', role: 'radio', 'aria-checked': String(cur() === val), onclick: (e) => { if (key === 'scope') scope = val; else { settings[key] = val; saveSettings(); } e.currentTarget.parentElement.querySelectorAll('.seg-btn').forEach(b => b.setAttribute('aria-checked', String(b === e.currentTarget))); draw(); } }, l)));
  const colorBox = printColorPicker({ key: 'mailColors', onChange: () => draw() });
  await draw();
  const body = h('div.mail-wrap',
    h('div.mail-opts',
      h('div.mg-line', h('b', '범위'), seg('scope', [['sel', '선택 영역'], ['all', '문서 전체']].filter(x => x[0] !== 'sel' || !sel.empty), () => scope)),
      h('div.mg-line', h('b', '색 구성'), colorBox),
      h('div.mg-line', h('b', '글꼴'), seg('mailFont', [['malgun', '맑은 고딕'], ['nanum', '나눔고딕'], ['system', '이 컴퓨터 기본']], () => settings.mailFont || 'malgun')),
      h('div.mg-line', h('b', '크기'), seg('mailSize', [[10, '10pt'], [10.5, '10.5pt'], [11, '11pt'], [12, '12pt']], () => settings.mailSize || 10.5))),
    frame,
    h('p.muted.small', '복사한 뒤 지메일·아웃룩·네이버 메일 쓰기 창에 그대로 붙여 넣으면 이 모양으로 들어갑니다. 서식은 글자마다 직접 넣어서 메일 편집기가 바꾸지 않습니다. 글자 색은 ‘글자 색’ 단추나 Ctrl+Alt+1~5로 넣습니다.'));
  const ok = await dialog({ title: '메일용 서식 복사', className: 'mail-dialog', body, buttons: [{ label: '닫기', value: false }, { label: '서식 그대로 복사', value: true, primary: true }] });
  if (!ok) return;
  if (await copyRich(html, plain)) toast('메일용 서식으로 복사했습니다 — 메일 쓰기 창에 붙여 넣으세요', { kind: 'ok', ms: 3000 });
  else toast('복사하지 못했습니다', { kind: 'error' });
}
