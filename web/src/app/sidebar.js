import { EditorSelection } from '@codemirror/state';
import { foldEffect, unfoldEffect, foldedRanges } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { listBookmarks, bmRemove } from './cmext.js';
import {
  app, emit, activeDoc, activeView, getText, docById, panesOf, activateDoc, closeDoc,
  openHandle, listDir, walkTextFiles, regrantFolder, closeFolder, openRecent, openFolderDialog, openFilesDialog, persistSoon
} from './core.js';
import { runCommand, setSetting, renameBookmark } from './commands.js';
import { settings, saveSettings } from './store.js';
import { h, debounce, keyLabel, promptBox, toast } from './util.js';
import { plainHeadings } from './export/plain.js';
import { headingPlain } from './tools/headtext.js';
import { icon } from './icons.js';

export const side = { body: null, tabs: null, recent: [] };
const el = { get sideBody() { return side.body; }, get sideTabs() { return side.tabs; }, get sidebar() { return side.body; } };
const recentCache = { get length() { return side.recent.length; }, slice: (...a) => side.recent.slice(...a) };
// ================= 사이드바 =================
const tree = { expanded: new Set(), cache: new Map(), filter: '' };
function sideTab(id, label) {
  return h('button.side-tab', { type: 'button', role: 'tab', 'aria-selected': String(settings.sidebarTab === id), onclick: () => setSetting('sidebarTab', id) }, label);
}
export function renderSidebar() {
  if (!side.body || !settings.sidebar) return;
  side.tabs.replaceChildren(sideTab('docs', '문서'), sideTab('files', '파일'), sideTab('toc', '목차'), sideTab('bookmarks', '책갈피'), sideTab('meet', '회의'), h('span.spacer'), h('button.icon.small', { type: 'button', title: '사이드바 닫기 (' + keyLabel('Mod-KeyB') + ')', 'aria-label': '사이드바 닫기', onclick: () => setSetting('sidebar', false) }, icon('x', 14)));
  if (settings.sidebarTab === 'docs') renderDocs();
  else if (settings.sidebarTab === 'toc') renderToc();
  else if (settings.sidebarTab === 'bookmarks') renderBookmarks();
  else if (settings.sidebarTab === 'meet') renderMeeting();
  else renderFiles();
}

async function getListing(dir, path) {
  if (!tree.cache.has(path)) tree.cache.set(path, await listDir(dir, { all: settings.showOtherFiles }));
  return tree.cache.get(path);
}
function openPaths() { return new Set(app.docs.filter(d => d.path).map(d => d.path)); }

let filesRenderToken = 0;
async function renderFiles() {
  const token = ++filesRenderToken;
  const body = h('div.side-files');
  if (!app.folder) {
    body.append(h('div.side-empty',
      h('p', '폴더를 열면 안에 있는 TXT·MD 파일을 여기서 찾아 열 수 있습니다.'),
      h('div.side-actions', h('button.btn.primary', { type: 'button', onclick: openFolderDialog }, '폴더 열기'), h('button.btn', { type: 'button', onclick: openFilesDialog }, '파일 열기'))));
  } else if (app.folderPerm !== 'granted') {
    body.append(h('div.side-empty',
      h('p', `‘${app.folder.name}’ 폴더를 다시 보려면 접근을 허용하세요.`),
      h('div.side-actions', h('button.btn.primary', { type: 'button', onclick: async () => { await regrantFolder(); renderSidebar(); } }, '폴더 다시 열기'), h('button.btn', { type: 'button', onclick: closeFolder }, '닫기'))));
  } else {
    const filter = h('input.field.side-filter', { type: 'search', placeholder: '파일 이름 찾기', value: tree.filter, 'aria-label': '파일 이름 찾기' });
    filter.addEventListener('input', debounce(() => { tree.filter = filter.value.trim(); renderFileList(listBox); }, 200));
    const listBox = h('div.tree', { role: 'tree' });
    body.append(
      h('div.side-head', h('span.folder-title', { title: app.folder.name }, app.folder.name),
        h('button.icon.small', { type: 'button', title: '새로고침', 'aria-label': '새로고침', onclick: () => { tree.cache.clear(); renderSidebar(); } }, '↻'),
        h('button.icon.small', { type: 'button', title: '폴더 닫기', 'aria-label': '폴더 닫기', onclick: closeFolder }, icon('x', 14))),
      filter,
      h('label.check.small', h('input', { type: 'checkbox', checked: settings.showOtherFiles, onchange: (e) => { settings.showOtherFiles = e.target.checked; saveSettings(); tree.cache.clear(); renderSidebar(); } }), '다른 형식 파일도 보기'),
      listBox);
    renderFileList(listBox);
  }
  if (recentCache.length) {
    const rec = h('details.side-recent', { open: !app.folder },
      h('summary', '최근 파일'),
      recentCache.slice(0, 12).map(r => h('button.tree-file', { type: 'button', title: r.path || r.name, onclick: () => openRecent(r) }, h('span.ico', '·'), h('span', r.path || r.name))));
    body.append(rec);
  }
  if (token !== filesRenderToken) return;
  el.sideBody.replaceChildren(body);
}

async function renderFileList(box) {
  const open = openPaths();
  if (tree.filter) {
    box.replaceChildren(h('div.muted.small', '찾는 중…'));
    const q = tree.filter.toLowerCase();
    const found = [];
    let n = 0;
    try {
      for await (const f of walkTextFiles(app.folder, { recursive: true })) {
        if (++n > 20000) break;
        if (f.path.toLowerCase().includes(q)) found.push(f);
        if (found.length >= 300) break;
      }
    } catch (e) { box.replaceChildren(h('div.err', '폴더를 읽지 못했습니다: ' + e.message)); return; }
    box.replaceChildren(...(found.length ? found.map(f => fileBtn(f.handle, f.path, 0, open, true)) : [h('div.muted.small', '일치하는 파일이 없습니다')]));
    return;
  }
  const frag = [];
  try { await renderDir(app.folder, '', 0, frag, open); } catch (e) { frag.push(h('div.err', '폴더를 읽지 못했습니다: ' + e.message)); }
  if (!frag.length) frag.push(h('div.muted.small', 'TXT·MD 파일이 없습니다'));
  box.replaceChildren(...frag);
}
function fileBtn(handle, path, depth, open, showPath) {
  return h('button.tree-file' + (open.has(path) ? '.open' : ''), { type: 'button', role: 'treeitem', title: path, style: { paddingLeft: (10 + depth * 14) + 'px' }, onclick: () => openHandle(handle, { path }) },
    h('span.ico', /\.(md|markdown)$/i.test(handle.name) ? 'M' : /\.html?$/i.test(handle.name) ? 'H' : /\.(txt|text|log)$/i.test(handle.name) || !handle.name.includes('.') ? 'T' : '{}'), h('span', showPath ? path : handle.name));
}
async function renderDir(dir, path, depth, out, open) {
  const { dirs, files } = await getListing(dir, path);
  for (const d of dirs) {
    const p = path + d.name + '/';
    const exp = tree.expanded.has(p);
    out.push(h('button.tree-dir', { type: 'button', role: 'treeitem', 'aria-expanded': String(exp), style: { paddingLeft: (10 + depth * 14) + 'px' }, onclick: () => { if (exp) tree.expanded.delete(p); else tree.expanded.add(p); renderSidebar(); } },
      h('span.caret', exp ? '▾' : '▸'), h('span', d.name)));
    if (exp) await renderDir(d, p, depth + 1, out, open);
  }
  for (const f of files) out.push(fileBtn(f, path + f.name, depth, open));
}

// 목차
const FENCE = /^\s{0,3}(`{3,}|~{3,})/;
export function headings(text) {
  const out = [];
  let inF = false, n = 0, pos = 0;
  for (const line of text.split('\n')) {
    n++;
    if (FENCE.test(line)) inF = !inF;
    else if (!inF) { const m = (settings.looseHeading ? /^(#{1,6})[ \t]*([^#\s].*?)[ \t]*#*[ \t]*$/ : /^(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/).exec(line); if (m) out.push({ level: m[1].length, text: headingPlain(m[2]) || m[2], line: n, pos }); }
    pos += line.length + 1;
  }
  return out;
}
// 분량 세기: 마크다운 기호는 빼고, 줄바꿈 제외(공백 포함/제외 선택)
export function countChars(text, md, mode = settings.tocCount) {
  let s = text;
  if (md) s = s.replace(/^\s{0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\s{0,3}\1[^\n]*$/gm, '').replace(/^\s{0,3}(`{3,}|~{3,}).*$/gm, '').replace(/^#{1,6}\s*/gm, '').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_~`]/g, '').replace(/^\s*[-*+]\s+/gm, '').replace(/^\s*\|?[\s:|-]+\|?\s*$/gm, '').replace(/\|/g, ' ').replace(/^\s*>\s?/gm, '');
  s = s.replace(/\n/g, '');
  if (mode === 'nospace') s = s.replace(/[\s\u3000]/g, '');
  let n = 0; for (const _ of s) n++;
  return n;
}
const targetKey = (d) => 'lulu.targets::' + (d.path || (d.handle && d.handle.path) || d.name);
const loadTargets = (d) => { try { return JSON.parse(localStorage.getItem(targetKey(d)) || '{}'); } catch { return {}; } };
const saveTargets = (d, t) => { try { localStorage.setItem(targetKey(d), JSON.stringify(t)); } catch {} };
export function docHeadings(d, text) {
  if (d.lang === 'markdown') return headings(text);
  if (d.lang === 'text') { const md = headings(text); if (md.length) return md; return plainHeadings(text); }
  return [];
}
// 절(제목 + 그 아래 내용, 하위 절 포함) 범위: 1부터 세는 줄 번호 [시작, 끝]
export function sectionRange(hs, i, nLines) { let end = nLines; for (let j = i + 1; j < hs.length; j++) if (hs[j].level <= hs[i].level) { end = hs[j].line - 1; break; } return [hs[i].line, end]; }
// [a, b] 줄 덩어리를 beforeLine 줄 앞으로(beforeLine > 줄 수면 맨 끝으로). 옮긴 덩어리 앞뒤에 빈 줄 하나씩
export function moveSection(text, [a, b], beforeLine) {
  const lines = text.split('\n');
  if (beforeLine >= a && beforeLine <= b + 1) return { text, at: a };
  let block = lines.slice(a - 1, b);
  while (block.length && !block[block.length - 1].trim()) block.pop();
  const rest = [...lines.slice(0, a - 1), ...lines.slice(b)];
  let at = beforeLine > b ? beforeLine - 1 - (b - a + 1) : beforeLine - 1;
  at = Math.max(0, Math.min(rest.length, at));
  const before = rest.slice(0, at), after = rest.slice(at);
  while (before.length && !before[before.length - 1].trim()) before.pop();
  while (after.length && !after[0].trim()) after.shift();
  const out = [...before, ...(before.length ? [''] : []), ...block, ...(after.length ? [''] : []), ...after];
  return { text: out.join('\n'), at: before.length + (before.length ? 1 : 0) + 1 };
}
function applyMove(d, hs, i, beforeLine) {
  const v = activeView(); if (!v) return;
  const text = v.state.doc.toString(), range = sectionRange(hs, i, v.state.doc.lines);
  const r = moveSection(text, range, beforeLine);
  if (r.text === text) return;
  v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: r.text }, userEvent: 'input' });
  const l = v.state.doc.line(Math.min(r.at, v.state.doc.lines));
  v.dispatch({ selection: EditorSelection.cursor(l.from), effects: EditorView.scrollIntoView(l.from, { y: 'start', yMargin: 40 }) });
  toast('단락을 옮겼습니다 — Ctrl+Z로 되돌릴 수 있습니다', { ms: 1600 });
}
export function renderToc() {
  const d = activeDoc();
  if (!d) { el.sideBody.replaceChildren(h('div.side-empty', h('p', '열린 문서가 없습니다'))); return; }
  const text = getText(d);
  const hs = docHeadings(d, text);
  const md = d.lang === 'markdown' || (d.lang === 'text' && headings(text).length > 0);
  const mode = settings.tocCount || 'space';
  const total = countChars(text, md, mode);
  const fmt = (n) => n.toLocaleString('ko-KR');
  const head = h('div.toc-head',
    h('span.toc-total', `전체 ${fmt(total)}자`),
    h('div.seg.toc-mode', { role: 'radiogroup', 'aria-label': '글자 수 세는 방식' }, [['space', '공백 포함'], ['nospace', '공백 제외']].map(([v, l]) => h('button.seg-btn', { type: 'button', role: 'radio', 'aria-checked': String(mode === v), onclick: () => { settings.tocCount = v; saveSettings(); renderToc(); } }, l))));
  if (!hs.length) { el.sideBody.replaceChildren(head, h('div.side-empty', h('p', '이 문서에는 제목이 없습니다.'), h('p.muted', '마크다운 제목(# 제목)이나 Ⅰ.·1.·가. 같은 번호 제목을 쓰면 목차와 장·절별 분량이 나옵니다.'))); return; }
  const lines = text.split('\n');
  const targets = loadTargets(d);
  const cur = activeView() ? activeView().state.doc.lineAt(activeView().state.selection.main.head).number : 0;
  let curIdx = -1; hs.forEach((x, i) => { if (x.line <= cur) curIdx = i; });
  const minLevel = Math.min(...hs.map(x => x.level));
  const items = hs.map((x, i) => {
    // 이 제목부터 같거나 높은 단계의 다음 제목 전까지(하위 절 포함)
    let end = lines.length;
    for (let j = i + 1; j < hs.length; j++) if (hs[j].level <= x.level) { end = hs[j].line - 1; break; }
    const n = countChars(lines.slice(x.line, end).join('\n'), md, mode);
    const tg = targets[x.text];
    const over = tg && n > tg;
    const cnt = h('button.toc-count' + (over ? '.over' : tg ? '.has' : ''), {
      type: 'button', title: tg ? `목표 ${fmt(tg)}자 — 클릭해서 바꾸기` : '클릭해서 목표 분량 정하기',
      onclick: async (e) => {
        e.stopPropagation();
        const v = await promptBox('목표 분량', `‘${x.text.slice(0, 30)}’ 목표 글자 수 (비우면 해제, ${mode === 'space' ? '공백 포함' : '공백 제외'})`, tg ? String(tg) : '');
        if (v == null) return;
        const num = parseInt(String(v).replace(/[^\d]/g, ''), 10);
        const t2 = loadTargets(d);
        if (num > 0) t2[x.text] = num; else delete t2[x.text];
        saveTargets(d, t2); renderToc();
      }
    }, tg ? (over ? `${fmt(n)} / ${fmt(tg)} 초과` : `${fmt(n)} / ${fmt(tg)}`) : fmt(n));
    const v0 = activeView(), [sa, sb] = sectionRange(hs, i, lines.length);
    const foldFrom = v0 ? v0.state.doc.line(sa).to : 0, foldTo = v0 && sb > sa ? v0.state.doc.line(sb).to : 0;
    let folded = false; if (v0 && foldTo > foldFrom) foldedRanges(v0.state).between(foldFrom, foldFrom + 1, (f, t) => { if (f === foldFrom) folded = true; });
    const sib = (dir) => { for (let j = i + dir; j >= 0 && j < hs.length; j += dir) { if (hs[j].level < x.level) return -1; if (hs[j].level === x.level) return j; } return -1; };
    const prevSib = sib(-1), nextSib = sib(1);
    const row = h('div.toc-row' + (i === curIdx ? '.current' : '') + (over ? '.over' : ''), { role: 'listitem', draggable: true, 'data-i': i },
      h('button.toc-fold', { type: 'button', title: folded ? '이 단락 펴기' : '이 단락 접기', 'aria-label': folded ? '펴기' : '접기', disabled: !(foldTo > foldFrom), onclick: (e) => { e.stopPropagation(); const v = activeView(); if (!v) return; v.dispatch({ effects: (folded ? unfoldEffect : foldEffect).of({ from: foldFrom, to: foldTo }) }); renderToc(); } }, foldTo > foldFrom ? (folded ? '▸' : '▾') : ''),
      h('span.toc-move', h('button.icon-btn', { type: 'button', title: '같은 단계 앞 단락과 자리 바꾸기', 'aria-label': '위로', disabled: prevSib < 0, onclick: (e) => { e.stopPropagation(); applyMove(d, hs, i, hs[prevSib].line); } }, '↑'),
        h('button.icon-btn', { type: 'button', title: '같은 단계 뒤 단락과 자리 바꾸기', 'aria-label': '아래로', disabled: nextSib < 0, onclick: (e) => { e.stopPropagation(); applyMove(d, hs, i, sectionRange(hs, nextSib, lines.length)[1] + 1); } }, '↓')),
      h('button.toc-item', {
        type: 'button', title: `${x.line}번째 줄`, style: { paddingLeft: (10 + (x.level - minLevel) * 14) + 'px' }, 'data-level': x.level - minLevel + 1,
        onclick: () => { const v = activeView(); if (!v) return; const l = v.state.doc.line(Math.min(x.line, v.state.doc.lines)); v.dispatch({ selection: EditorSelection.cursor(l.from), effects: EditorView.scrollIntoView(l.from, { y: 'start', yMargin: 40 }) }); v.focus(); }
      }, x.text), cnt);
    // 끌어서 옮기기: 다른 제목 위쪽 절반에 놓으면 그 앞으로, 아래쪽 절반이면 그 단락 뒤로
    row.addEventListener('dragstart', (e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/lulu-toc', String(i)); row.classList.add('dragging'); });
    row.addEventListener('dragend', () => { row.classList.remove('dragging'); document.querySelectorAll('.toc-row.drop-before,.toc-row.drop-after').forEach(r => r.classList.remove('drop-before', 'drop-after')); });
    row.addEventListener('dragover', (e) => { if (![...e.dataTransfer.types].includes('text/lulu-toc')) return; e.preventDefault(); const rc = row.getBoundingClientRect(), after = e.clientY > rc.top + rc.height / 2; document.querySelectorAll('.toc-row.drop-before,.toc-row.drop-after').forEach(r => r.classList.remove('drop-before', 'drop-after')); row.classList.add(after ? 'drop-after' : 'drop-before'); });
    row.addEventListener('drop', (e) => {
      const from = +e.dataTransfer.getData('text/lulu-toc'); if (isNaN(from)) return; e.preventDefault();
      const rc = row.getBoundingClientRect(), after = e.clientY > rc.top + rc.height / 2;
      applyMove(d, hs, from, after ? sectionRange(hs, i, lines.length)[1] + 1 : x.line);
    });
    return row;
  });
  el.sideBody.replaceChildren(head, h('div.toc', { role: 'list' }, items), h('p.toc-tip.muted.small', '제목을 끌어 옮기면 그 아래 내용까지 함께 옮겨집니다. ▾로 접고 펴기, ↑↓로 같은 단계끼리 자리 바꾸기.'));
}

// 책갈피
export function renderBookmarks() {
  const v = activeView(), d = activeDoc();
  if (!v || !d) { el.sideBody.replaceChildren(h('div.side-empty', h('p', '열린 문서가 없습니다'))); return; }
  const list = listBookmarks(v.state);
  const head = h('div.side-head', h('span.folder-title', d.name), h('button.icon', { type: 'button', title: '현재 줄에 책갈피 (' + keyLabel('Mod-F2') + ')', onclick: () => runCommand('bmToggle') }, '+'));
  if (!list.length) { el.sideBody.replaceChildren(head, h('div.side-empty', h('p', '책갈피가 없습니다.'), h('p.muted', `${keyLabel('Mod-F2')} 현재 줄에 설정·해제, ${keyLabel('F2')} 다음 책갈피, 줄 번호 왼쪽을 클릭해도 됩니다.`))); return; }
  el.sideBody.replaceChildren(head, h('div.bm-list', list.map(b => h('div.bm-item',
    h('button.bm-go', { type: 'button', onclick: () => { v.dispatch({ selection: EditorSelection.cursor(b.pos), effects: EditorView.scrollIntoView(b.pos, { y: 'center' }) }); v.focus(); } },
      h('span.bm-line', String(b.line)), h('span.bm-name', b.name || b.text.trim().slice(0, 60) || '(빈 줄)')),
    h('button.icon.small', { type: 'button', title: '이름 바꾸기', onclick: () => renameBookmark(v, b.pos, b.name) }, '✎'),
    h('button.icon.small', { type: 'button', title: '삭제', onclick: () => { v.dispatch({ effects: bmRemove.of({ pos: b.pos }) }); emit('bookmarks'); persistSoon(); } }, '×')))));
}


// 열린 문서 목록
function renderDocs() {
  const act = activeDoc();
  if (!app.docs.length) { side.body.replaceChildren(h('div.side-empty', h('p', '열린 문서가 없습니다'))); return; }
  side.body.replaceChildren(h('div.doc-list', { role: 'list' }, app.docs.map(d => h('div.doc-item' + (d === act ? '.current' : ''), { role: 'listitem' },
    h('button.doc-go', { type: 'button', title: d.path || d.name, onclick: () => activateDoc(d) }, icon(/\.(md|markdown)$/i.test(d.name) ? 'type' : 'file', 15), h('span.doc-name', d.name), d.dirty ? h('span.dot', { title: '저장하지 않음', 'aria-label': '저장하지 않음' }) : null),
    h('button.icon.small', { type: 'button', title: '닫기', 'aria-label': d.name + ' 닫기', onclick: () => closeDoc(d) }, icon('x', 13))))));
}
export function resetTree() { tree.cache.clear(); tree.expanded.clear(); }

// ================= 회의 정리 =================
let meetMod = null;
async function renderMeeting() {
  if (!meetMod) meetMod = await import('./tools/meeting.js');
  const M = meetMod, d = activeDoc(), v = activeView();
  const body = h('div.side-meet');
  const btn = (label, fn, cls = '') => h('button.btn.small' + cls, { type: 'button', onclick: fn }, label);
  if (!d) { body.append(h('div.side-empty', h('p', '열린 문서가 없습니다'), btn('새 회의록…', () => runCommand('meetingNew'), '.primary'))); el.sideBody.replaceChildren(body); return; }
  const c = M.collect(getText(d));
  const any = c.q.length + c.d.length + c.t.length + c.m.length;
  const go = (line) => { const vv = activeView(); if (!vv) return; const l = vv.state.doc.line(Math.min(line, vv.state.doc.lines)); vv.dispatch({ selection: { anchor: l.to }, effects: EditorView.scrollIntoView(l.from, { y: 'center' }) }); vv.focus(); };
  if (!c.isMeeting && !any) {
    body.append(h('div.side-empty', h('p', '회의록을 시작하면 질문·답변·메모·결정·할 일을 여기서 모아 보고, 정리 칸에 한 번에 넣을 수 있습니다.'), btn('새 회의록…', () => runCommand('meetingNew'), '.primary'),
      h('p.muted.small', '아무 문서에서나 Alt+Shift+Q로 [질문]·[메모] 같은 표시를 붙이면 여기에 모입니다.')));
    el.sideBody.replaceChildren(body); return;
  }
  const info = c.info;
  if (Object.keys(info).length) body.append(h('div.mt-info', ...['회의명', '일시', '장소', '참석자'].filter(k => info[k]).map(k => h('div', h('span.muted', k), h('b', info[k])))));
  body.append(h('div.mt-add', ...['질문', '답변', '메모', '결정', '할 일'].map((k, i) => h('button.mt-pick.mtag-' + M.tagCls(k), { type: 'button', title: `${k} 넣기 (Alt+Shift+Q 뒤 ${i + 1})`, onclick: () => M.insertTag(k) }, k))));
  const group = (title, cls, items, render) => h('details.mt-group', { open: true }, h('summary', h('span.mtag.mtag-' + cls, title), h('span.muted', ` ${items.length}`)),
    items.length ? h('ul.mt-list', ...items.map(it => h('li', { onclick: (e) => { if (e.target.tagName !== 'INPUT') go(it.line); } }, render(it)))) : h('p.muted.small.mt-none', '아직 없음'));
  body.append(
    group('결정', 'd', c.d, (it) => h('span', it.text)),
    group('할 일', 't', c.t, (it) => [h('input', { type: 'checkbox', checked: it.done, title: '완료 표시', onchange: () => { const vv = activeView(); if (vv) M.toggleDone(vv, it.line); } }), h('span' + (it.done ? '.mt-done' : ''), it.task || it.text), (it.who || it.due) ? h('small.muted', ` ${it.who ? '담당 ' + it.who : ''}${it.due ? ' · ' + it.due : ''}`) : null]),
    group('질문', 'q', c.q, (it) => [h('span', it.text), h('small' + (it.answer ? '.mt-ans' : '.mt-wait'), it.answer ? ' → ' + it.answer : ' 답변 대기')]),
    group('메모', 'm', c.m, (it) => h('span', it.text)),
    h('div.mt-actions', btn('회의록 창 열기', () => runCommand('meetingPanel')), btn('정리 칸에 반영', () => runCommand('meetingSummary')), btn('회의 끝내기', () => runCommand('meetingEnd'), '.primary')),
    h('p.muted.small', '정리 칸(결정 사항·할 일·질문·메모)은 반영할 때마다 새로 씁니다. Ctrl+Z로 되돌릴 수 있습니다.'));
  void v;
  el.sideBody.replaceChildren(body);
}
