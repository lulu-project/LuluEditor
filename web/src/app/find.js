import { EditorSelection, Transaction } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { undo, isolateHistory } from '@codemirror/commands';
import { buildMatcher, findAll, findNext, findPrev, planReplaceAll, applyChanges, compileReplacement, resultRows, MODES } from '../engine/search.js';
import { encodeText, decodeBytes, detectEol, toInternal } from '../engine/encoding.js';
import { searchField, setSearchHL, setSearchCurrent } from './cmext.js';
import { app, on, emit, activeDoc, activeView, getText, stateOf, panesOf, revealRange, dispatchToDoc, openHandle, walkTextFiles, ensurePerm, docById, checkExternal, openFolderDialog } from './core.js';
import { idb, ls } from './store.js';
import { h, debounce, dialog, toast, fmtNum, isMac, keyLabel, confirmBox, promptBox } from './util.js';
import { icon } from './icons.js';
import { settings } from './store.js';

const HL_LIMIT = 100000;

import { recordFind, recordReplace } from './tools/macro.js';
export const F = {
  query: '', repl: '', mode: MODES.NORMAL, caseSensitive: false, wholeWord: false, wrap: true,
  scope: 'file', recursive: true, quickOpen: false, panelOpen: false, error: null, total: 0, current: -1
};
Object.assign(F, ls.get('findOpts', {}));
export function applyFindDefaults() {
  if (settings.findRemember) return;
  F.mode = settings.findDefaultMode; F.caseSensitive = settings.findDefaultCase; F.wholeWord = settings.findDefaultWord;
}
applyFindDefaults();
if (!['file', 'fromCursor', 'selection', 'open', 'folder'].includes(F.scope)) F.scope = 'file';
F.query = ''; F.repl = '';
const saveOpts = () => ls.set('findOpts', { mode: F.mode, caseSensitive: F.caseSensitive, wholeWord: F.wholeWord, wrap: F.wrap, recursive: F.recursive, includeCode: F.includeCode });

// ---------- 기록·즐겨찾기 ----------
const history = ls.get('findHistory', { find: [], replace: [] });
function pushHistory(kind, v) {
  if (!v) return;
  const list = history[kind].filter(x => x !== v);
  list.unshift(v);
  history[kind] = list.slice(0, 25);
  ls.set('findHistory', history);
}
export function clearHistory() { history.find = []; history.replace = []; ls.set('findHistory', history); toast('검색 기록을 지웠습니다'); }

const DEFAULT_FAVS = [
  { name: '연속된 빈 줄을 한 줄로', find: '\\n([ \\t]*\\n){2,}', replace: '\\n\\n', mode: 'regex' },
  { name: '빈 줄 모두 지우기', find: '^[ \\t]*\\n', replace: '', mode: 'regex' },
  { name: '줄 끝 공백 지우기', find: '[ \\t]+$', replace: '', mode: 'regex' },
  { name: '탭을 공백 4칸으로', find: '\\t', replace: '    ', mode: 'extended' },
  { name: '모든 줄 연결', find: '\\n', replace: ' ', mode: 'extended' },
  { name: '문단 안 줄바꿈만 연결', find: '([^\\n])\\n(?=[^\\n])', replace: '$1 ', mode: 'regex' },
  { name: '세미콜론(;)을 줄바꿈으로', find: ';[ \\t]*', replace: '\\n', mode: 'regex' },
  { name: '연속 공백을 한 칸으로', find: ' {2,}', replace: ' ', mode: 'regex' }
];
export let favorites = ls.get('favorites', null) || DEFAULT_FAVS.map(f => ({ caseSensitive: false, wholeWord: false, ...f }));
export function saveFavorites() { ls.set('favorites', favorites); renderFavMenu(); }

// ---------- 일치 계산 ----------
function matcher() {
  const m = buildMatcher(F.query, { mode: F.mode, caseSensitive: F.caseSensitive, wholeWord: F.wholeWord });
  F.error = m.error || null;
  return m.re || null;
}
function scopeOf(view) {
  const len = view.state.doc.length;
  if (F.scope === 'selection') { const s = view.state.field(searchField).scope; return s ? { from: s.from, to: Math.min(s.to, len) } : { from: 0, to: 0, missing: true }; }
  return { from: 0, to: len };
}

// 현재 보이는 문서들의 강조 갱신
export const refresh = debounce(() => refreshNow(), 120);
function refreshNow() {
  const active = F.quickOpen || F.panelOpen;
  const re = active && F.query ? matcher() : null;
  const seen = new Set();
  for (const p of app.panes) {
    const doc = docById(p.docId);
    if (!doc) continue;
    const view = p.view;
    const fld = view.state.field(searchField);
    if (!re) {
      if (fld.matches.length || (fld.scope && !(active && F.scope === 'selection'))) view.dispatch({ effects: setSearchHL.of({ matches: [], current: -1, scope: active && F.scope === 'selection' ? fld.scope : null }) });
      continue;
    }
    const text = view.state.doc.toString();
    const sc = scopeOf(view);
    const hits = sc.missing ? [] : findAll(text, re, F.scope === 'selection' ? sc.from : 0, F.scope === 'selection' ? sc.to : text.length, HL_LIMIT);
    const matches = hits.map(x => ({ from: x.from, to: x.to }));
    const sel = view.state.selection.main;
    const current = matches.findIndex(m => m.from === sel.from && m.to === sel.to);
    view.dispatch({ effects: setSearchHL.of({ matches, current, scope: F.scope === 'selection' ? fld.scope : null }) });
    if (p === app.panes[app.focused] && !seen.has(doc.id)) { F.total = matches.length; F.current = current; F.capped = hits.length >= HL_LIMIT; }
    seen.add(doc.id);
  }
  if (!re) { F.total = 0; F.current = -1; }
  updateCounts();
}

function updateCurrentIndex(view) {
  const fld = view.state.field(searchField);
  const sel = view.state.selection.main;
  const i = fld.matches.findIndex(m => m.from === sel.from && m.to === sel.to);
  if (i !== fld.current) view.dispatch({ effects: setSearchCurrent.of(i) });
  F.current = i;
  updateCounts();
}

// ---------- 다음/이전 ----------
function select(view, r) {
  view.dispatch({ selection: EditorSelection.range(r.from, r.to), effects: EditorView.scrollIntoView(EditorSelection.range(r.from, r.to), { y: 'center' }), userEvent: 'select.search' });
}

export function findStep(dir = 1, { keepFocus = true } = {}) {
  if (F.scope === 'folder') { findAllCmd(); return; }
  let view = activeView();
  if (!view || !F.query) { if (!F.query) openQuick(); return; }
  const re = matcher();
  if (!re) { setMsg(F.error, 'error'); return; }
  pushHistory('find', F.query);
  if (dir > 0) recordFind(F.query, F.mode, F.caseSensitive);
  const text = view.state.doc.toString();
  const sc = scopeOf(view);
  if (sc.missing) { setMsg('선택 영역이 없습니다. 본문에서 범위를 선택한 뒤 ‘선택 영역’을 다시 고르세요.', 'warn'); return; }
  const sel = view.state.selection.main;
  navigated = true;
  if (pendingMatch && dir > 0 && !(sel.from === pendingMatch.from && sel.to === pendingMatch.to)) {
    const pm = pendingMatch; pendingMatch = null;
    if (pm.to <= text.length) { select(view, pm); setMsg(''); updateCurrentIndex(view); return; }
  }
  pendingMatch = null;
  const noWrap = F.scope === 'fromCursor' || !F.wrap;
  let r = dir > 0 ? findNext(text, re, sel.to === sel.from ? sel.to : sel.to, { wrap: !noWrap && F.scope !== 'open', from: sc.from, to: sc.to })
                  : findPrev(text, re, sel.from, { wrap: !noWrap && F.scope !== 'open', from: sc.from, to: sc.to });
  if (r && dir > 0 && r.from === sel.from && r.to === sel.to && r.to === r.from) r = null;
  if (!r && F.scope === 'open') { if (jumpToOtherDoc(dir, re)) return; }
  if (!r) { setMsg(noWrap ? (dir > 0 ? '문서 끝까지 찾았습니다' : '문서 처음까지 찾았습니다') : '찾는 내용이 없습니다', 'warn'); flash(); return; }
  select(view, r);
  setMsg(r.wrapped ? (dir > 0 ? '처음부터 다시 찾았습니다' : '끝에서부터 다시 찾았습니다') : '', r.wrapped ? 'info' : '');
  updateCurrentIndex(view);
}

function jumpToOtherDoc(dir, re) {
  const cur = activeDoc();
  const n = app.docs.length;
  const start = app.docs.indexOf(cur);
  for (let k = 1; k <= n; k++) {
    const d = app.docs[(start + dir * k + n * 2) % n];
    const text = getText(d);
    const all = findAll(text, re, 0, text.length, HL_LIMIT);
    if (!all.length) continue;
    const r = dir > 0 ? all[0] : all[all.length - 1];
    revealRange(d, r.from, r.to, { focus: false });
    refreshNow();
    setMsg(d === cur ? '처음부터 다시 찾았습니다' : `‘${d.name}’에서 계속 찾았습니다`, 'info');
    return true;
  }
  return false;
}

// ---------- 바꾸기 ----------
function selectionIsMatch(view, re) {
  const sel = view.state.selection.main;
  const text = view.state.doc.toString();
  re.lastIndex = sel.from;
  const m = re.exec(text);
  if (m && m.index === sel.from && m.index + m[0].length === sel.to) return m;
  return null;
}

export function replaceOne() {
  const view = activeView();
  if (!view || !F.query) return;
  if (F.scope === 'folder') { setMsg('폴더 범위에서는 ‘모두 바꾸기’를 사용하세요', 'warn'); return; }
  const re = matcher();
  if (!re) { setMsg(F.error, 'error'); return; }
  const m = selectionIsMatch(view, re);
  if (m) {
    const sel = view.state.selection.main;
    const insert = compileReplacement(F.repl, F.mode)(m);
    view.dispatch({ changes: { from: sel.from, to: sel.to, insert }, selection: EditorSelection.cursor(sel.from + insert.length), userEvent: 'input.replace' });
    pushHistory('replace', F.repl);
    refreshNow();
  }
  findStep(1);
}

function planForView(view, re) {
  const text = view.state.doc.toString();
  let from = 0, to = text.length;
  if (F.scope === 'selection') { const sc = scopeOf(view); if (sc.missing) return null; from = sc.from; to = sc.to; }
  if (F.scope === 'fromCursor') from = view.state.selection.main.from;
  return planReplaceAll(text, re, F.repl, F.mode, from, to);
}

function applyToDoc(doc, changes) {
  dispatchToDoc(doc, { changes: changes.map(c => ({ from: c.from, to: c.to, insert: c.insert })), userEvent: 'input.replace.all', annotations: isolateHistory.of('full') });
}

export async function replaceAllCmd() {
  recordReplace(F.query, F.repl, F.mode, F.caseSensitive);
  if (!F.query) { setMsg('찾을 내용을 입력하세요', 'warn'); return; }
  const re = matcher();
  if (!re) { setMsg(F.error, 'error'); return; }
  pushHistory('find', F.query); pushHistory('replace', F.repl);
  if (F.scope === 'open' || F.scope === 'folder') return replaceMulti(re);
  const view = activeView(), doc = activeDoc();
  if (!view) return;
  const changes = planForView(view, re);
  if (changes == null) { setMsg('선택 영역이 없습니다', 'warn'); return; }
  if (!changes.length) { setMsg('바꿀 내용이 없습니다', 'warn'); return; }
  applyToDoc(doc, changes);
  refreshNow();
  setMsg(`${fmtNum(changes.length)}곳을 바꿨습니다`, 'ok');
  toast(`${fmtNum(changes.length)}곳을 바꿨습니다`, { kind: 'ok', action: { label: '실행 취소', run: () => { const v = activeView(); if (v) undo(v); refresh(); } } });
}

// ---------- 미리보기 ----------
function vis(s) { return s.replace(/\n/g, '↵').replace(/\t/g, '→'); }
function contextRow(text, c) {
  const ls0 = text.lastIndexOf('\n', c.from - 1) + 1;
  let le = text.indexOf('\n', c.to); if (le < 0) le = text.length;
  const pre = text.slice(Math.max(ls0, c.from - 60), c.from);
  const post = text.slice(c.to, Math.min(le, c.to + 60));
  return { pre: (c.from - 60 > ls0 ? '…' : '') + pre, before: c.before !== undefined ? c.before : text.slice(c.from, c.to), after: c.insert, post: post + (c.to + 60 < le ? '…' : '') };
}

export async function previewCmd() {
  if (!F.query) { setMsg('찾을 내용을 입력하세요', 'warn'); return; }
  const re = matcher();
  if (!re) { setMsg(F.error, 'error'); return; }
  let groups = [];
  if (F.scope === 'open' || F.scope === 'folder') {
    setMsg('바꿀 곳을 모으는 중…');
    groups = await collectMulti(re);
    if (!groups) return;
  } else {
    const view = activeView(), doc = activeDoc();
    if (!view) return;
    const changes = planForView(view, re);
    if (!changes || !changes.length) { setMsg('바꿀 내용이 없습니다', 'warn'); return; }
    groups = [{ doc, label: doc.name, text: view.state.doc.toString(), changes }];
  }
  if (!groups.length) { setMsg('바꿀 내용이 없습니다', 'warn'); return; }
  setMsg('');
  const total = groups.reduce((a, g) => a + g.changes.length, 0);
  const list = h('div.preview-list');
  const MAXROWS = 1500;
  let shown = 0;
  for (const g of groups) {
    const gEl = h('div.preview-group', h('div.preview-file', h('label', h('input', { type: 'checkbox', checked: true, onchange: (e) => gEl.querySelectorAll('.pv-row input').forEach(x => { x.checked = e.target.checked; }) }), ' ', g.label, h('span.count', ` ${fmtNum(g.changes.length)}곳`))));
    const lidx = lineStarts(g.text);
    g.changes.forEach((c, i) => {
      c.include = true;
      if (shown >= MAXROWS) return;
      shown++;
      const cx = contextRow(g.text, c);
      const cb = h('input', { type: 'checkbox', checked: true, onchange: (e) => { c.include = e.target.checked; } });
      gEl.append(h('label.pv-row', cb,
        h('span.pv-line', String(lineOf(lidx, c.from))),
        h('span.pv-texts',
          h('span.pv-before', cx.pre, h('del', vis(cx.before)), cx.post),
          h('span.pv-after', cx.pre, h('ins', vis(cx.after) || '(삭제)'), cx.post))));
    });
    // 그룹 체크박스는 행 체크박스와 연동
    gEl.querySelector('.preview-file input').addEventListener('change', (e) => { g.changes.forEach(c => { c.include = e.target.checked; }); });
    list.append(gEl);
  }
  const body = h('div', h('p.muted', `${groups.length > 1 ? `파일 ${fmtNum(groups.length)}개, ` : ''}${fmtNum(total)}곳이 바뀝니다. 빼고 싶은 항목은 체크를 해제하세요.${shown < total ? ` (앞의 ${fmtNum(shown)}곳만 표시)` : ''}`), list);
  const r = await dialog({ title: '바꾸기 미리보기', body, wide: true, buttons: [{ label: '닫기', value: null }, { label: '선택한 곳 바꾸기', value: 'go', primary: true }] });
  if (r !== 'go') return;
  if (F.scope === 'open' || F.scope === 'folder') return executeMulti(groups.map(g => ({ ...g, changes: g.changes.filter(c => c.include) })).filter(g => g.changes.length));
  const g = groups[0];
  const sel = g.changes.filter(c => c.include);
  if (!sel.length) return;
  if (getText(g.doc) !== g.text) { setMsg('미리보기 뒤에 문서가 바뀌어 적용하지 않았습니다. 다시 시도하세요.', 'warn'); return; }
  applyToDoc(g.doc, sel);
  refreshNow();
  setMsg(`${fmtNum(sel.length)}곳을 바꿨습니다`, 'ok');
}

function lineStarts(text) { const s = [0]; for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) s.push(i + 1); return s; }
function lineOf(starts, pos) { let lo = 0, hi = starts.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (starts[m] <= pos) lo = m; else hi = m - 1; } return lo + 1; }

// ---------- 여러 파일 ----------
let cancelFlag = false;
async function findOpenDocFor(handle) {
  for (const d of app.docs) if (d.handle && d.handle.name === handle.name) { try { if (await d.handle.isSameEntry(handle)) return d; } catch {} }
  return null;
}

// 반환: [{doc?|handle, path, label, text, changes|hits, meta}]
async function collectMulti(re, { forFind = false } = {}) {
  const out = [];
  if (F.scope === 'open') {
    for (const d of app.docs) {
      const text = getText(d);
      const item = { doc: d, label: d.name, text };
      if (forFind) item.hits = findAll(text, re); else item.changes = planReplaceAll(text, re, F.repl, F.mode);
      if ((item.hits || item.changes).length) out.push(item);
    }
    return out;
  }
  // 폴더
  if (!app.folder) { setMsg('먼저 폴더를 여세요(파일 > 폴더 열기)', 'warn'); return null; }
  if (!(await ensurePerm(app.folder, 'read'))) { setMsg('폴더 접근이 허용되지 않았습니다', 'warn'); return null; }
  app.folderPerm = 'granted';
  cancelFlag = false;
  let n = 0;
  for await (const f of walkTextFiles(app.folder, { recursive: F.recursive, includeCode: !!F.includeCode })) {
    if (cancelFlag) { setMsg('검색을 멈췄습니다', 'warn'); break; }
    n++;
    if (n % 20 === 0) setMsg(`파일 ${fmtNum(n)}개 확인 중… (Esc로 중지)`);
    const open = await findOpenDocFor(f.handle);
    let text, meta = null;
    if (open) text = getText(open);
    else {
      try {
        const file = await f.handle.getFile();
        if (file.size > 30 * 1024 * 1024) continue;
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (bytes.subarray(0, 4000).includes(0) && !(bytes[0] === 0xff || bytes[0] === 0xfe)) continue;
        const dec = decodeBytes(bytes);
        meta = { encoding: dec.encoding, bom: dec.bom, eol: detectEol(dec.text).eol || 'LF', lossy: dec.lossy, lastModified: file.lastModified };
        text = toInternal(dec.text);
      } catch (e) { out.push({ handle: f.handle, path: f.path, label: f.path, error: e.message, text: '', hits: [], changes: [] }); continue; }
    }
    const item = { doc: open, handle: f.handle, path: f.path, label: f.path + (open ? ' (열려 있음)' : ''), text, meta };
    if (forFind) item.hits = findAll(text, re); else item.changes = planReplaceAll(text, re, F.repl, F.mode);
    if ((item.hits || item.changes).length) out.push(item);
  }
  return out;
}

async function replaceMulti(re) {
  setMsg('바꿀 곳을 모으는 중…');
  const groups = await collectMulti(re);
  if (!groups) return;
  const valid = groups.filter(g => !g.error);
  if (!valid.length) { setMsg('바꿀 내용이 없습니다', 'warn'); return; }
  setMsg('');
  const total = valid.reduce((a, g) => a + g.changes.length, 0);
  const rows = valid.map(g => { g.include = true; return h('label.file-check', h('input', { type: 'checkbox', checked: true, onchange: e => { g.include = e.target.checked; } }), h('span.name', g.label), h('span.count', `${fmtNum(g.changes.length)}곳`)); });
  const closedCount = valid.filter(g => !g.doc).length;
  const body = h('div',
    h('p', `파일 ${fmtNum(valid.length)}개에서 ${fmtNum(total)}곳을 바꿉니다.`),
    closedCount ? h('p.muted', `열려 있지 않은 파일 ${fmtNum(closedCount)}개는 바로 디스크에 저장됩니다. 원본은 복구 저장소에 백업되며 ‘검색 > 마지막 일괄 바꾸기 되돌리기’로 되돌릴 수 있습니다.`) : null,
    valid.some(g => g.doc) ? h('p.muted', '열려 있는 파일은 편집기 안에서만 바뀌며(저장 전) 실행 취소로 되돌릴 수 있습니다.') : null,
    h('div.file-checks', rows));
  const r = await dialog({ title: '여러 파일 모두 바꾸기', body, wide: true, buttons: [{ label: '취소', value: null }, { label: '미리보기', value: 'preview' }, { label: '모두 바꾸기', value: 'go', primary: true, danger: true }] });
  if (r === 'preview') return previewCmd();
  if (r !== 'go') return;
  return executeMulti(valid.filter(g => g.include));
}

async function executeMulti(groups) {
  const closed = groups.filter(g => !g.doc);
  if (closed.length && !(await ensurePerm(app.folder, 'readwrite'))) { await dialog({ title: '쓰기 권한 필요', body: '폴더에 저장하려면 쓰기 권한을 허용해야 합니다. 아무 파일도 바꾸지 않았습니다.' }); return; }
  const batch = { t: Date.now(), items: [] };
  const okFiles = [], failed = [];
  let count = 0;
  for (const g of groups) {
    try {
      if (g.doc) {
        if (getText(g.doc) !== g.text) throw new Error('찾은 뒤 내용이 바뀌어 건너뜀');
        applyToDoc(g.doc, g.changes);
        g.doc.batchUndo = true;
        okFiles.push({ label: g.label, n: g.changes.length, doc: g.doc });
        count += g.changes.length;
        continue;
      }
      const file = await g.handle.getFile();
      if (file.lastModified !== g.meta.lastModified) throw new Error('찾은 뒤 다른 프로그램이 파일을 바꿔 건너뜀');
      if (g.meta.lossy) throw new Error('인코딩을 확실히 알 수 없어 건너뜀');
      const original = new Uint8Array(await file.arrayBuffer());
      const newText = applyChanges(g.text, g.changes);
      const { bytes, unencodable } = encodeText(newText, g.meta);
      if (unencodable) throw new Error('원래 인코딩으로 쓸 수 없는 글자가 있어 건너뜀');
      const item = { name: g.handle.name, path: g.path, handle: g.handle, bytes: original, written: 0 };
      batch.items.push(item);
      await idb.set('batch:last', batch); // 쓰기 전에 백업 확보
      const w = await g.handle.createWritable();
      await w.write(bytes); await w.close();
      item.written = (await g.handle.getFile()).lastModified;
      okFiles.push({ label: g.label, n: g.changes.length });
      count += g.changes.length;
    } catch (e) {
      failed.push({ label: g.label, error: e.message || String(e) });
    }
  }
  if (batch.items.length) await idb.set('batch:last', batch).catch(() => {});
  refreshNow();
  const body = h('div',
    h('p', `파일 ${fmtNum(okFiles.length)}개에서 ${fmtNum(count)}곳을 바꿨습니다.`),
    failed.length ? h('div', h('p.err', `${fmtNum(failed.length)}개 파일은 바꾸지 못했습니다:`), h('ul.fail-list', failed.map(f => h('li', h('b', f.label), ' — ', f.error)))) : null,
    okFiles.length ? h('details', h('summary', '바뀐 파일 목록'), h('ul.ok-list', okFiles.map(f => h('li', `${f.label} — ${fmtNum(f.n)}곳`)))) : null);
  const r = await dialog({ title: '일괄 바꾸기 결과', body, wide: true, buttons: [{ label: '모두 되돌리기', value: 'undo', danger: true }, { label: '확인', value: true, primary: true }] });
  if (r === 'undo') {
    for (const f of okFiles) if (f.doc) undoDoc(f.doc);
    if (batch.items.length) await restoreBatch(true);
    refresh();
  }
}

function undoDoc(doc) {
  const p = panesOf(doc)[0];
  if (p) undo(p.view);
  else undo({ state: doc.state, dispatch: (tr) => { doc.state = tr.state; } });
}

export async function restoreBatch(skipConfirm = false) {
  const batch = await idb.get('batch:last').catch(() => null);
  if (!batch || !batch.items || !batch.items.length) { toast('되돌릴 일괄 바꾸기 기록이 없습니다'); return; }
  if (!skipConfirm && !(await confirmBox('마지막 일괄 바꾸기 되돌리기', `${new Date(batch.t).toLocaleString('ko-KR')}에 디스크에서 바꾼 파일 ${batch.items.length}개를 원래 내용으로 되돌립니다.`, '되돌리기', true))) return;
  let ok = 0; const failed = [];
  for (const it of batch.items) {
    try {
      if (!(await ensurePerm(it.handle, 'readwrite'))) throw new Error('쓰기 권한 없음');
      const f = await it.handle.getFile();
      if (it.written && f.lastModified !== it.written && !(await confirmBox('이후에 바뀐 파일', `‘${it.path}’은 일괄 바꾸기 뒤에 다시 수정되었습니다. 그래도 일괄 바꾸기 전 내용으로 되돌릴까요?`, '되돌리기', true))) { failed.push(it.path + ' (건너뜀)'); continue; }
      const w = await it.handle.createWritable(); await w.write(it.bytes); await w.close();
      ok++;
    } catch (e) { failed.push(`${it.path} (${e.message})`); }
  }
  await idb.del('batch:last');
  await dialog({ title: '되돌리기 결과', body: `파일 ${ok}개를 원래대로 되돌렸습니다.` + (failed.length ? `\n되돌리지 못한 파일: ${failed.join(', ')}` : '') });
  for (const d of app.docs) if (d.handle) checkExternal(d, true);
}

// ---------- 모두 찾기(결과 목록) ----------
export const results = { groups: [], query: '', visible: false };

export async function findAllCmd() {
  if (!F.query) { openPanel(); return; }
  const re = matcher();
  if (!re) { setMsg(F.error, 'error'); return; }
  pushHistory('find', F.query);
  let groups = [];
  if (F.scope === 'open' || F.scope === 'folder') {
    setMsg('찾는 중…');
    const g = await collectMulti(re, { forFind: true });
    if (!g) return;
    groups = g;
  } else {
    const view = activeView(), doc = activeDoc();
    if (!view) return;
    const text = view.state.doc.toString();
    let from = 0, to = text.length;
    if (F.scope === 'selection') { const sc = scopeOf(view); if (sc.missing) { setMsg('선택 영역이 없습니다', 'warn'); return; } from = sc.from; to = sc.to; }
    if (F.scope === 'fromCursor') from = view.state.selection.main.from;
    groups = [{ doc, label: doc.name, text, hits: findAll(text, re, from, to) }];
  }
  results.groups = groups.filter(g => g.error || (g.hits && g.hits.length)).map(g => ({ ...g, rows: g.error ? [] : resultRows(g.text, g.hits, 3000), count: g.hits ? g.hits.length : 0, text: null }));
  results.query = F.query;
  const total = results.groups.reduce((a, g) => a + g.count, 0);
  setMsg(total ? `${fmtNum(total)}곳 찾음${results.groups.length > 1 ? ` (파일 ${fmtNum(results.groups.length)}개)` : ''}` : '찾는 내용이 없습니다', total ? 'ok' : 'warn');
  showResults();
}

export function showResults(show = true) { results.visible = show; renderResults(); emit('layout'); }

async function openResult(g, row) {
  let doc = g.doc && app.docs.includes(g.doc) ? g.doc : null;
  if (!doc && g.handle) doc = await openHandle(g.handle, { path: g.path });
  if (!doc) return;
  revealRange(doc, row.from, row.to);
}

function resultsAsText() {
  const lines = [`검색: ${results.query}`];
  for (const g of results.groups) {
    lines.push('', `${g.label} (${g.count})`);
    for (const r of g.rows) lines.push(`${g.label}:${r.line}: ${r.text}`);
  }
  return lines.join('\n');
}

// ---------- DOM ----------
let panelEl, findTA, replTA, msgEl, countEl, replAllBtn, favMenuEl, resultsEl, scopeSel, folderRow, advEl;
let quickInput = null, quickCount = null, quickEl = null; // 이전 구조 호환

function setMsg(text, kind = '') {
  if (!msgEl) return;
  msgEl.replaceChildren();
  if (text) {
    const ic = kind === 'error' || kind === 'warn' ? 'alert' : kind === 'ok' ? 'check' : 'info';
    msgEl.append(icon(ic, 14), h('span', text));
  }
  msgEl.className = 'find-msg ' + kind;
}
function flash() { if (!findTA) return; findTA.classList.remove('flash'); void findTA.offsetWidth; findTA.classList.add('flash'); }

function updateCounts() {
  if (countEl) {
    const multi = F.scope === 'open' || F.scope === 'folder';
    let t = '', cls = '';
    if (!F.query) t = '';
    else if (F.error) { t = '오류'; cls = 'err'; }
    else if (!F.total) { t = '결과 없음'; cls = 'none'; }
    else t = `${F.current >= 0 ? fmtNum(F.current + 1) : '–'}/${fmtNum(F.total)}${F.capped ? '+' : ''}`;
    countEl.textContent = t;
    countEl.className = 'fp-count find-count ' + cls;
    countEl.title = multi ? '현재 파일 기준 개수입니다. 다른 파일은 ‘목록’으로 확인하세요.' : '';
  }
  if (F.error) setMsg(F.error, 'error');
  else if (msgEl && msgEl.classList.contains('error')) setMsg('');
  if (replAllBtn) replAllBtn.lastChild.textContent = (F.scope === 'open' || F.scope === 'folder') ? '모두 바꾸기…' : F.query && F.total ? `모두 바꾸기 (${fmtNum(F.total)})` : '모두 바꾸기';
}

function syncInputs() {
  if (findTA && findTA.value !== F.query) { findTA.value = F.query; autoGrow(findTA); }
  if (replTA && replTA.value !== F.repl) { replTA.value = F.repl; autoGrow(replTA); }
  document.querySelectorAll('[data-fopt]').forEach(el => {
    const k = el.dataset.fopt;
    if (el.type === 'checkbox') el.checked = !!F[k];
    else if (el.tagName === 'BUTTON') {
      const on = k === 'regex' ? F.mode === 'regex' : k === 'extended' ? F.mode === 'extended' : !!F[k];
      el.setAttribute('aria-pressed', String(on));
    } else if (el.tagName === 'SELECT') el.value = F[k];
  });
  if (folderRow) { folderRow.hidden = F.scope !== 'folder'; const nm = folderRow.querySelector('.folder-name'); if (nm) nm.textContent = app.folder ? app.folder.name : '열린 폴더 없음'; }
  if (panelEl) {
    panelEl.dataset.mode = F.panelOpen ? 'replace' : 'find';
    const ex = panelEl.querySelector('.fp-expand');
    if (ex) { ex.setAttribute('aria-expanded', String(F.panelOpen)); ex.title = F.panelOpen ? '바꾸기 접기' : '바꾸기 펼치기 (' + keyLabel(isMac ? 'Mod-Alt-KeyF' : 'Mod-KeyH') + ')'; }
    const sc = panelEl.querySelector('.fp-scope-badge');
    if (sc) { const lab = { file: '', fromCursor: '커서 이후', selection: '선택 영역', open: '열린 파일 모두', folder: '폴더' }[F.scope]; sc.textContent = lab; sc.hidden = !lab; }
  }
  updateCounts();
}

function setOpt(k, v) { F[k] = v; saveOpts(); syncInputs(); refresh(); }
function autoGrow(ta) { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight + 2, 150) + 'px'; }
function selectionText() { const v = activeView(); if (!v) return ''; const s = v.state.selection.main; return s.empty ? '' : v.state.sliceDoc(s.from, s.to); }

function textareaKeys(e, onEnter) {
  if (e.isComposing || e.keyCode === 229) return;
  // 찾기 ↔ 바꾸기 입력창 사이를 Tab으로 바로 이동
  if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && !e.metaKey && F.panelOpen) {
    const to = e.target === findTA && !e.shiftKey ? replTA : e.target === replTA && e.shiftKey ? findTA : null;
    if (to) { e.preventDefault(); to.focus(); to.select(); return; }
  }
  if (e.key === 'Enter' && (e.ctrlKey || e.altKey || e.metaKey)) {
    e.preventDefault();
    const ta = e.target;
    ta.setRangeText('\n', ta.selectionStart, ta.selectionEnd, 'end');
    ta.dispatchEvent(new Event('input'));
    return;
  }
  if (e.key === 'Enter') { e.preventDefault(); onEnter(e.shiftKey ? -1 : 1); }
}

function histMenu(kind, target) {
  const list = history[kind];
  const menu = h('div.pop-menu', { role: 'menu' }, h('div.pop-head', kind === 'find' ? '최근 찾은 내용' : '최근 바꾼 내용'));
  if (!list.length) menu.append(h('div.pop-empty', '기록이 없습니다'));
  for (const v of list) menu.append(h('button.pop-item', { type: 'button', onclick: () => { if (kind === 'find') F.query = v; else F.repl = v; syncInputs(); refresh(); menu.remove(); (kind === 'find' ? findTA : replTA).focus(); } }, vis(v).slice(0, 80)));
  if (list.length) menu.append(h('div.menu-sep'), h('button.pop-item.danger', { type: 'button', onclick: () => { history[kind] = []; ls.set('findHistory', history); menu.remove(); } }, '기록 지우기'));
  return popup(menu, target);
}

const SPECIALS = [['줄바꿈', '\\n'], ['Windows 줄바꿈', '\\r\\n'], ['탭', '\\t'], ['캐리지 리턴', '\\r'], ['역슬래시', '\\\\']];
function specialMenu(ta, anchor) {
  const menu = h('div.pop-menu.special', { role: 'menu' }, h('div.pop-head', '특수문자 삽입'),
    SPECIALS.map(([label, seq]) => h('button.pop-item.kv', { type: 'button', onclick: () => {
      menu.remove();
      ta.focus();
      ta.setRangeText(seq, ta.selectionStart, ta.selectionEnd, 'end');
      ta.dispatchEvent(new Event('input'));
      if (F.mode === 'normal') { setOpt('mode', 'extended'); setMsg('특수문자를 해석하도록 ‘확장 문자(\\n)’ 모드를 켰습니다', 'info'); }
    } }, h('span', label), h('code', seq))));
  return popup(menu, anchor);
}

export function popup(menu, anchor) {
  document.querySelectorAll('.pop-menu').forEach(m => m.remove());
  const r = anchor.getBoundingClientRect();
  document.body.append(menu);
  const mw = menu.offsetWidth, mh = menu.offsetHeight;
  menu.style.left = Math.max(8, Math.min(r.left, innerWidth - mw - 8)) + 'px';
  menu.style.top = (r.bottom + mh + 8 > innerHeight ? Math.max(8, r.top - mh - 4) : r.bottom + 4) + 'px';
  const off = (e) => { if (!menu.contains(e.target) && !anchor.contains(e.target)) { menu.remove(); document.removeEventListener('mousedown', off, true); } };
  const esc = (e) => { if (e.key === 'Escape') { e.stopPropagation(); menu.remove(); document.removeEventListener('keydown', esc, true); anchor.focus && anchor.focus(); } };
  setTimeout(() => { document.addEventListener('mousedown', off, true); document.addEventListener('keydown', esc, true); }, 0);
  const first = menu.querySelector('button:not([disabled])');
  menu.addEventListener('keydown', (e) => {
    const items = [...menu.querySelectorAll('button:not([disabled])')];
    const i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); (items[i + 1] || items[0]).focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); (items[i - 1] || items[items.length - 1]).focus(); }
  });
  if (first && anchor.matches && anchor.matches(':focus-visible')) first.focus();
  return menu;
}

function renderFavMenu() {
  if (!favMenuEl) return;
  favMenuEl.replaceChildren(h('option', { value: '' }, '즐겨찾기 불러오기…'), ...favorites.map((f, i) => h('option', { value: String(i) }, f.name)));
}

export function loadFavorite(f) {
  Object.assign(F, { query: f.find, repl: f.replace, mode: f.mode, caseSensitive: !!f.caseSensitive, wholeWord: !!f.wholeWord });
  if (!F.panelOpen) openPanel();
  saveOpts(); syncInputs(); refresh();
  setMsg(`‘${f.name}’을 불러왔습니다. 범위를 확인하고 실행하세요.`, 'info');
}

async function saveFavoriteCmd() {
  if (!F.query) { setMsg('저장할 찾기 조건을 먼저 입력하세요', 'warn'); return; }
  const name = await promptBox('검색 즐겨찾기 저장', '이름', F.query.slice(0, 30));
  if (!name) return;
  favorites.push({ name, find: F.query, replace: F.repl, mode: F.mode, caseSensitive: F.caseSensitive, wholeWord: F.wholeWord });
  saveFavorites();
  toast(`‘${name}’을 즐겨찾기에 저장했습니다`, { kind: 'ok' });
}

const tip = (label, key) => key ? `${label} (${keyLabel(key)})` : label;

export function buildFindUI(quickHost, panelHost, resultsHost) {
  const mkTA = (ph, label) => h('textarea.find-ta', { rows: 1, spellcheck: false, placeholder: ph, 'aria-label': label });
  findTA = mkTA('찾을 내용', '찾을 내용'); replTA = mkTA('바꿀 내용', '바꿀 내용');
  findTA.addEventListener('input', () => { F.query = findTA.value; autoGrow(findTA); refreshAndIncremental(); });
  replTA.addEventListener('input', () => { F.repl = replTA.value; autoGrow(replTA); });
  findTA.addEventListener('keydown', (e) => textareaKeys(e, (d) => findStep(d)));
  replTA.addEventListener('keydown', (e) => textareaKeys(e, () => replaceOne()));
  const ibtn = (ic, title, fn, cls = '') => h('button.icon' + cls, { type: 'button', title, 'aria-label': title, onclick: fn }, icon(ic, 16));
  const specialBtn = (ta) => h('button.fp-special', { type: 'button', title: '특수문자 삽입 (\\n, \\t …)', 'aria-label': '특수문자 삽입', onclick: (e) => specialMenu(ta, e.currentTarget) }, icon('newline', 14), icon('chevronDown', 12));
  const histBtn = (kind) => h('button.fp-hist', { type: 'button', title: '최근 기록', 'aria-label': '최근 기록', onclick: (e) => histMenu(kind, e.currentTarget) }, icon('list', 14));
  countEl = h('span.fp-count.find-count', { 'aria-live': 'polite' });
  msgEl = h('div.find-msg', { 'aria-live': 'polite' });
  const tog = (k, label, title) => h('button.tog', { type: 'button', 'data-fopt': k, title, 'aria-label': title, 'aria-pressed': 'false', onclick: () => {
    if (k === 'regex' || k === 'extended') setOpt('mode', F.mode === k ? 'normal' : k); else setOpt(k, !F[k]);
  } }, label);
  replAllBtn = h('button.btn.caution', { type: 'button', 'data-act': 'replaceAll', title: '범위 안의 모든 결과를 한 번에 바꿉니다. 실행 취소로 되돌릴 수 있습니다.', onclick: () => settings.previewBeforeReplaceAll ? previewCmd() : replaceAllCmd() }, icon('replace', 15), h('span', '모두 바꾸기'));
  favMenuEl = h('select.field.fav-select', { 'aria-label': '검색 즐겨찾기', onchange: (e) => { const f = favorites[+e.target.value]; if (f) loadFavorite(f); e.target.value = ''; } });
  renderFavMenu();
  scopeSel = h('select.field', { 'data-fopt': 'scope', 'aria-label': '검색 범위', onchange: (e) => setScope(e.target.value) },
    h('option', { value: 'file' }, '현재 파일 전체'),
    h('option', { value: 'fromCursor' }, '현재 파일 – 커서 이후'),
    h('option', { value: 'selection' }, '선택 영역'),
    h('option', { value: 'open' }, '열린 파일 모두'),
    h('option', { value: 'folder' }, '폴더의 문서 파일'));
  folderRow = h('div.folder-row', { hidden: true },
    icon('folderOpen', 14), h('span.folder-name', '열린 폴더 없음'),
    h('button.link', { type: 'button', onclick: async () => { await openFolderDialog(); syncInputs(); } }, '폴더 선택'),
    h('label.check', h('input', { type: 'checkbox', 'data-fopt': 'recursive', onchange: (e) => setOpt('recursive', e.target.checked) }), '하위 폴더 포함'),
    h('label.check', { title: '기본은 TXT·MD·HTML만 찾습니다. 켜면 .gs·.js·.json 같은 코드·설정 파일도 찾고 바꿉니다.' }, h('input', { type: 'checkbox', 'data-fopt': 'includeCode', onchange: (e) => setOpt('includeCode', e.target.checked) }), '코드·설정 파일 포함'));
  const help = h('details.find-help',
    h('summary', '검색 방식과 줄바꿈 입력 안내'),
    h('div', { html: `
      <p><b>기본</b> 입력한 글자 그대로 찾습니다. 여러 줄을 붙여 넣으면 줄바꿈까지 포함해 찾습니다.</p>
      <p><b>\\n 확장 문자</b> <code>\\n</code> 줄바꿈, <code>\\t</code> 탭, <code>\\\\</code> 역슬래시. <code>\\r\\n</code>·<code>\\r</code>도 줄바꿈 하나로 찾습니다.</p>
      <p><b>.* 정규표현식</b> <code>^</code> <code>$</code>는 줄의 시작·끝, <code>\\n</code>은 줄바꿈. 바꿀 내용에 <code>$1</code> 또는 <code>\\1</code>, <code>\\n</code> <code>\\t</code>를 쓸 수 있습니다.</p>
      <p>편집기 안에서 줄바꿈은 파일의 LF·CRLF·CR 형식과 관계없이 하나로 다루고, 저장할 때 원래 형식으로 기록합니다.</p>
      <p>Enter 다음, Shift+Enter 이전, ${isMac ? '⌘' : 'Ctrl'}+Enter 입력창에 줄바꿈 넣기, Tab 다음 입력창, Esc 닫기.</p>` }));
  advEl = h('div.fp-adv', { hidden: true },
    h('label.scope-row', h('span', '범위'), scopeSel),
    folderRow,
    h('label.check', h('input', { type: 'checkbox', 'data-fopt': 'wrap', onchange: (e) => setOpt('wrap', e.target.checked) }), '끝까지 찾으면 처음부터 계속'),
    h('div.fav-row', favMenuEl, h('button.btn.small', { type: 'button', onclick: saveFavoriteCmd }, icon('star', 14), h('span', '현재 조건 저장'))),
    help);
  const advBtn = h('button.fp-adv-btn', { type: 'button', 'aria-expanded': 'false', onclick: () => { advEl.hidden = !advEl.hidden; advBtn.setAttribute('aria-expanded', String(!advEl.hidden)); } }, h('span', '고급 옵션'), icon('chevronDown', 13));
  panelEl = h('aside.find-panel', { hidden: true, 'aria-label': '찾기 및 바꾸기', role: 'search', 'data-mode': 'find' },
    h('div.fp-row.fp-find',
      h('button.fp-expand', { type: 'button', 'aria-label': '바꾸기 펼치기', onclick: () => { if (F.panelOpen) collapseToFind(); else openPanel(); } }, icon('chevronRight', 15)),
      h('div.fp-input', findTA, histBtn('find'), specialBtn(findTA)),
      countEl,
      ibtn('up', tip('이전 결과', 'Shift-F3'), () => findStep(-1)),
      ibtn('down', tip('다음 결과', 'F3'), () => findStep(1)),
      ibtn('x', '닫기 (Esc)', () => closeAll(), '.fp-close')),
    h('div.fp-row.fp-repl',
      h('span.fp-gap'),
      h('div.fp-input', replTA, histBtn('replace'), specialBtn(replTA))),
    h('div.fp-row.fp-toggles',
      h('span.fp-gap'),
      tog('caseSensitive', 'Aa', '대소문자 구분'), tog('wholeWord', '단어', '전체 단어 일치'), tog('regex', '.*', '정규표현식'), tog('extended', '\\n', '줄바꿈·탭 등 특수문자 해석 (\\n \\t \\\\)'),
      h('span.fp-scope-badge', { hidden: true }),
      h('span.spacer'),
      h('button.fp-mini', { type: 'button', title: '모든 결과를 목록으로 보기', onclick: findAllCmd }, icon('list', 14), h('span', '목록')),
      advBtn),
    h('div.fp-row.fp-actions',
      h('span.fp-gap'),
      h('button.btn', { type: 'button', 'data-act': 'replaceOne', title: '현재 결과를 바꾸고 다음으로 (바꿀 내용에서 Enter)', onclick: replaceOne }, h('span', '바꾸기')),
      replAllBtn,
      h('button.btn.ghost', { type: 'button', 'data-act': 'preview', title: '바뀔 내용을 확인하고 일부를 빼고 바꿉니다', onclick: previewCmd }, icon('eye', 15), h('span', '변경 미리보기'))),
    advEl,
    msgEl);
  panelEl.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !e.isComposing) { if (e.target.tagName === 'SELECT') return; e.preventDefault(); cancelFlag = true; closeAll(); }
  });
  panelHost.append(panelEl);

  resultsEl = h('section.results', { hidden: true, 'aria-label': '검색 결과' });
  resultsHost.append(resultsEl);

  on('docchange', () => { if (F.quickOpen || F.panelOpen) refresh(); });
  on('active', () => { if (F.quickOpen || F.panelOpen) refresh(); });
  on('cursor', (pane) => { if ((F.quickOpen || F.panelOpen) && pane === app.panes[app.focused]) updateCurrentIndex(pane.view); });
  syncInputs();
}

// 입력하는 동안: 선택은 그대로 두고 가장 가까운 결과만 표시·스크롤
let incOrigin = null, incScroll = null, navigated = false, pendingMatch = null;
function refreshAndIncremental() { refresh(); incremental(); }
const incremental = debounce(() => {
  const view = activeView();
  pendingMatch = null;
  if (!view || !F.query || F.scope === 'folder' || F.scope === 'open') return;
  const re = matcher();
  if (!re) { updateCounts(); return; }
  if (incOrigin == null) { incOrigin = view.state.selection.main.from; incScroll = view.scrollDOM.scrollTop; }
  const text = view.state.doc.toString();
  const sc = scopeOf(view);
  if (sc.missing) return;
  const r = findNext(text, re, Math.max(incOrigin, sc.from), { wrap: F.scope !== 'fromCursor', from: sc.from, to: sc.to });
  refresh.flush();
  if (!r) return;
  pendingMatch = { from: r.from, to: r.to };
  const fld = view.state.field(searchField);
  const idx = fld.matches.findIndex(m => m.from === r.from);
  view.dispatch({ effects: [setSearchCurrent.of(idx), EditorView.scrollIntoView(r.from, { y: 'center' })] });
  F.current = idx; updateCounts();
}, 140);

function setScope(v) {
  if (v === 'selection') {
    const view = activeView();
    const s = view && view.state.selection.main;
    if (view && s && !s.empty) view.dispatch({ effects: setSearchHL.of({ ...view.state.field(searchField), scope: { from: s.from, to: s.to } }) });
    else if (view && !view.state.field(searchField).scope) setMsg('본문에서 범위를 먼저 선택하세요', 'warn');
  } else clearScope();
  setOpt('scope', v);
}
function clearScope() { for (const p of app.panes) { const f = p.view.state.field(searchField); if (f.scope) p.view.dispatch({ effects: setSearchHL.of({ ...f, scope: null }) }); } }
export function setFindScope(v) { if (advEl) advEl.hidden = false; setScope(v); }

function showPanel(replace) {
  const wasOpen = F.quickOpen || F.panelOpen;
  F.panelOpen = replace; F.quickOpen = !replace;
  panelEl.hidden = false;
  if (!wasOpen) { incOrigin = null; navigated = false; }
  syncInputs(); emit('layout');
  refresh();
}
export function openQuick() {
  const sel = selectionText();
  if (sel && !sel.includes('\n') && sel.length < 300) F.query = sel;
  if (!F.panelOpen && !F.quickOpen && F.scope === 'selection') { clearScope(); F.scope = 'file'; }
  showPanel(F.panelOpen);
  findTA.focus(); findTA.select(); autoGrow(findTA);
}
export function openPanel() {
  const sel = selectionText();
  const view = activeView();
  const wasOpen = F.quickOpen || F.panelOpen;
  if (sel && sel.includes('\n') && view) {
    const s = view.state.selection.main;
    view.dispatch({ effects: setSearchHL.of({ ...view.state.field(searchField), scope: { from: s.from, to: s.to } }) });
    F.scope = 'selection';
  } else if (sel && sel.length < 300) F.query = sel;
  showPanel(true);
  if (wasOpen && F.query) { replTA.focus(); replTA.select(); } else { findTA.focus(); findTA.select(); }
  autoGrow(findTA); autoGrow(replTA);
}
function collapseToFind() { showPanel(false); findTA.focus(); }
function closeAll() {
  if (!F.quickOpen && !F.panelOpen) return;
  F.quickOpen = false; F.panelOpen = false; panelEl.hidden = true;
  clearScope(); if (F.scope === 'selection') F.scope = 'file';
  refresh.cancel(); refreshNow(); emit('layout');
  const v = activeView();
  if (v) {
    // 결과로 이동하지 않았다면 원래 보던 위치로
    if (!navigated && incScroll != null) { const top = incScroll; requestAnimationFrame(() => { v.scrollDOM.scrollTop = top; }); }
    v.focus();
  }
  incOrigin = null; incScroll = null; pendingMatch = null;
}
export const closeQuick = closeAll;
export const closePanel = closeAll;
export function focusReplace() { openPanel(); setTimeout(() => replTA.focus(), 10); }
export const findIsOpen = () => F.quickOpen || F.panelOpen;
export function cancelSearch() { cancelFlag = true; }
export function setFindMsg(t, k) { setMsg(t, k); }

function renderResults() {
  if (!resultsEl) return;
  resultsEl.hidden = !results.visible;
  if (!results.visible) return;
  const total = results.groups.reduce((a, g) => a + g.count, 0);
  const head = h('div.results-head',
    h('h2', '검색 결과'),
    h('span.muted', results.query ? `‘${vis(results.query).slice(0, 40)}’ ${fmtNum(total)}곳` : ''),
    h('span.spacer'),
    h('button.link', { type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(resultsAsText()); toast('검색 결과를 복사했습니다'); } catch { toast('클립보드에 복사하지 못했습니다', { kind: 'error' }); } } }, '결과 복사'),
    h('button.icon.close', { type: 'button', title: '닫기', onclick: () => showResults(false) }, '×'));
  const body = h('div.results-body', { role: 'list' });
  if (!results.groups.length) body.append(h('div.results-empty', results.query ? '찾는 내용이 없습니다' : '찾기·바꾸기 패널에서 ‘모두 찾기’를 누르면 결과가 여기에 나옵니다'));
  for (const g of results.groups) {
    const grp = h('div.res-group');
    const title = h('button.res-file', { type: 'button', 'aria-expanded': 'true', onclick: () => { const c = grp.classList.toggle('collapsed'); title.setAttribute('aria-expanded', String(!c)); } }, h('span.caret', '▾'), h('span', g.label), h('span.count', g.error ? '읽기 실패' : `${fmtNum(g.count)}`));
    grp.append(title);
    if (g.error) grp.append(h('div.res-row.err', g.error));
    for (const r of g.rows) {
      const t = r.text;
      const a = Math.max(0, r.hlFrom - 80);
      const line = h('button.res-row', { type: 'button', role: 'listitem', onclick: () => openResult(g, r) },
        h('span.res-ln', String(r.line)),
        h('span.res-text', (a > 0 ? '…' : '') + t.slice(a, r.hlFrom).replace(/\t/g, ' '), h('mark', t.slice(r.hlFrom, r.hlTo) || ' '), t.slice(r.hlTo, r.hlTo + 160).replace(/\t/g, ' '), r.multiline ? h('span.res-more', ` (+${r.lines - 1}줄)`) : null));
      grp.append(line);
    }
    if (g.rows.length < g.count) grp.append(h('div.res-row.muted', `… 나머지 ${fmtNum(g.count - g.rows.length)}곳은 생략`));
    body.append(grp);
  }
  resultsEl.replaceChildren(head, body);
}
