import { EditorSelection, Transaction } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import {
  undo, redo, selectAll, selectLine, deleteLine, copyLineDown, moveLineUp, moveLineDown,
  addCursorAbove, addCursorBelow, indentMore, indentLess, isolateHistory
} from '@codemirror/commands';
import * as T from '../engine/texttools.js';
import { ENCODINGS, encodingLabel } from '../engine/encoding.js';
import { bmToggle, bmRename, bmSetAll, listBookmarks, setColumnMode, getColumnMode } from './cmext.js';
import {
  app, emit, activeDoc, activeView, newUntitled, openFilesDialog, openFolderDialog, saveDoc, saveAll, closeDoc, closeOthers,
  activateDoc, reloadFromDisk, setSplit, recomputeDirty, persistSoon, reconfigureAll, reopenWithEncoding, getText, stateOf, importDocFile } from './core.js';
import { openQuick, openPanel, findStep, findAllCmd, showResults, results, restoreBatch, closeQuick, closePanel, F, setFindScope } from './find.js';
import { settings, saveSettings } from './store.js';
import { applySettings, WIDTH_MODES } from './appearance.js';
import { setPreview, printPreview, printDoc, exportDoc, copyDocForDocs, canPreviewDoc } from './preview.js';
import { canPreviewLang } from './syntax.js';
import { parseTSV, rowsToMarkdown, formatMarkdownTable } from './tables.js';
import { isCapApp, capClipRead, capClipWrite } from './capapp.js';
import * as DT from './tools/datetime.js';
import * as MC from './tools/macro.js';
import * as CALC from './tools/calc.js';
import { afterPaste, editPresets, pasteMenu } from './tools/pasterules.js';
import { replaceListDialog } from './tools/replacelist.js';
import * as TPL from './tools/templates.js';
import { toggleLint, manageRules, openList } from './tools/lint.js';
import { compareDialog } from './tools/diff.js';
import { aiPolish, managePrompts } from './tools/ai.js';
import { popup as popMenu } from './find.js';
import { isMac, keyName, toast, dialog, promptBox, h, fmtNum } from './util.js';

export const commands = {};
const keyMap = new Map();

function def(id, label, run, o = {}) {
  commands[id] = { id, label, run, ...o, defaultKeys: [].concat(o.keys || []) };
  return commands[id];
}
// 사용자 지정 단축키 반영
export function keysOf(c) {
  const ov = settings.keyOverrides || {};
  if (Object.prototype.hasOwnProperty.call(ov, c.id)) return ov[c.id] ? [ov[c.id]] : [];
  return c.defaultKeys || [];
}
export function rebuildKeyMap() {
  keyMap.clear();
  for (const c of Object.values(commands)) for (const k of keysOf(c)) if (!keyMap.has(k)) keyMap.set(k, c);
}
export function registerCommand(id, label, run, o = {}) { return def(id, label, run, o); }
export function runCommand(id) {
  const c = commands[id];
  if (!c) return false;
  if (c.enabled && !c.enabled()) return false;
  MC.recordCommand(id);
  try { const r = c.run(); return r !== false; } catch (e) { console.error(e); toast('명령 실행 중 오류: ' + e.message, { kind: 'error' }); return false; }
}

const V = () => activeView();
const needView = () => !!activeView();
function onView(fn) {
  return () => { const v = V(); if (!v) return false; const r = fn(v); v.focus(); return r; };
}

// 공통 문자열 앞뒤를 제외한 최소 변경
function minimalChange(from, oldStr, newStr) {
  let p = 0;
  const max = Math.min(oldStr.length, newStr.length);
  while (p < max && oldStr.charCodeAt(p) === newStr.charCodeAt(p)) p++;
  let s = 0;
  while (s < max - p && oldStr.charCodeAt(oldStr.length - 1 - s) === newStr.charCodeAt(newStr.length - 1 - s)) s++;
  return { from: from + p, to: from + oldStr.length - s, insert: newStr.slice(p, newStr.length - s) };
}

// 선택한 줄(없으면 문서 전체 또는 현재 문단)에 텍스트 변환 적용
function lineRange(st, ifEmpty) {
  const sel = st.selection.main;
  if (sel.empty) {
    if (ifEmpty === 'paragraph') return paragraphRange(st, sel.head);
    if (ifEmpty === 'line') { const l = st.doc.lineAt(sel.head); return { from: l.from, to: l.to }; }
    return { from: 0, to: st.doc.length, whole: true };
  }
  const a = st.doc.lineAt(sel.from);
  let b = st.doc.lineAt(sel.to);
  if (sel.to === b.from && b.number > a.number) b = st.doc.line(b.number - 1);
  return { from: a.from, to: b.to };
}
function transform(fn, label, ifEmpty = 'doc') {
  return onView((v) => {
    const st = v.state;
    const r = lineRange(st, ifEmpty);
    if (!r) { toast('대상 문단이 없습니다'); return false; }
    const old = st.sliceDoc(r.from, r.to);
    const nw = fn(old);
    if (nw === old) { toast('바뀐 내용이 없습니다'); return true; }
    const ch = minimalChange(r.from, old, nw);
    const hadSel = !st.selection.main.empty;
    v.dispatch({
      changes: ch,
      selection: hadSel ? EditorSelection.range(r.from, r.from + nw.length) : undefined,
      userEvent: 'input.tool', annotations: isolateHistory.of('full'),
      scrollIntoView: true
    });
    toast(`${label}: ${r.whole ? '문서 전체' : '선택한 줄'}에 적용했습니다`, { ms: 1800 });
    return true;
  });
}

// ---------- 문장·문단 범위 ----------
function paragraphRange(st, pos) {
  const doc = st.doc;
  let l = doc.lineAt(pos);
  if (T.isBlank(l.text)) {
    let n = l.number;
    while (n < doc.lines && T.isBlank(doc.line(n).text)) n++;
    if (T.isBlank(doc.line(n).text)) { n = l.number; while (n > 1 && T.isBlank(doc.line(n).text)) n--; if (T.isBlank(doc.line(n).text)) return null; }
    l = doc.line(n);
  }
  let a = l, b = l;
  while (a.number > 1 && !T.isBlank(doc.line(a.number - 1).text)) a = doc.line(a.number - 1);
  while (b.number < doc.lines && !T.isBlank(doc.line(b.number + 1).text)) b = doc.line(b.number + 1);
  return { from: a.from, to: b.to, startLine: a.number, endLine: b.number };
}
function sentenceRange(st, pos) {
  const p = paragraphRange(st, pos);
  if (!p) return null;
  const text = st.sliceDoc(p.from, p.to);
  const rel = pos - p.from;
  const re = /[.?!。…]+["'”’」』)\]]*(?=\s|$)/g;
  let s = 0, e = text.length, m;
  while ((m = re.exec(text))) { const end = m.index + m[0].length; if (end <= rel && end < text.length) s = end; else { e = end; break; } }
  while (s < e && /\s/.test(text[s])) s++;
  return { from: p.from + s, to: p.from + e };
}
function wordRange(st, pos) { const w = st.wordAt(pos); return w ? { from: w.from, to: w.to } : null; }
const contains = (o, i) => o && o.from <= i.from && o.to >= i.to;
const same = (a, b) => a && b && a.from === b.from && a.to === b.to;
function selectRange(v, r) { if (!r) return false; v.dispatch({ selection: EditorSelection.range(r.from, r.to), scrollIntoView: true, userEvent: 'select' }); return true; }

function expandSelection(v) {
  const st = v.state, cur = st.selection.main;
  const cands = [wordRange(st, cur.from), sentenceRange(st, cur.from), paragraphRange(st, cur.from), { from: 0, to: st.doc.length }];
  for (const c of cands) if (c && contains(c, cur) && !same(c, cur)) return selectRange(v, c);
  return false;
}

// ---------- 문단 이동·복제·연결 ----------
function paragraphBlocksOf(st) {
  const lines = []; for (const it = st.doc.iterLines(); !it.next().done;) lines.push(it.value);
  return T.paragraphBlocks(lines);
}
function blockRange(st, b) { return { from: st.doc.line(b.start).from, to: st.doc.line(b.end).to }; }
function moveParagraph(v, dir) {
  const st = v.state;
  const blocks = paragraphBlocksOf(st);
  const ln = st.doc.lineAt(st.selection.main.head).number;
  let i = blocks.findIndex(b => ln >= b.start && ln <= b.end);
  if (i < 0) i = blocks.findIndex(b => b.start > ln);
  if (i < 0) return false;
  const j = i + dir;
  if (j < 0 || j >= blocks.length) { toast(dir < 0 ? '첫 문단입니다' : '마지막 문단입니다'); return true; }
  const A = blockRange(st, blocks[Math.min(i, j)]), B = blockRange(st, blocks[Math.max(i, j)]);
  const ta = st.sliceDoc(A.from, A.to), tb = st.sliceDoc(B.from, B.to), between = st.sliceDoc(A.to, B.from);
  const head = st.selection.main.head;
  const curR = blockRange(st, blocks[i]);
  const off = Math.max(0, head - curR.from);
  const insert = tb + between + ta;
  const newStart = dir < 0 ? A.from : A.from + tb.length + between.length;
  v.dispatch({ changes: { from: A.from, to: B.to, insert }, selection: EditorSelection.cursor(newStart + off), scrollIntoView: true, userEvent: 'move.paragraph' });
  return true;
}
function duplicateParagraph(v) {
  const st = v.state;
  const p = paragraphRange(st, st.selection.main.head);
  if (!p) return false;
  const t = st.sliceDoc(p.from, p.to);
  v.dispatch({ changes: { from: p.to, insert: '\n\n' + t }, userEvent: 'input.duplicate', scrollIntoView: true });
  return true;
}

// ---------- 다중 선택 ----------
function selectNextOccurrence(v) {
  const st = v.state, main = st.selection.main;
  if (main.empty) { const w = st.wordAt(main.head); if (!w) return false; v.dispatch({ selection: EditorSelection.create([...st.selection.ranges.filter(r => r !== main), EditorSelection.range(w.from, w.to)], st.selection.ranges.length - (st.selection.ranges.includes(main) ? 1 : 0)) }); return true; }
  const word = st.sliceDoc(main.from, main.to);
  const text = st.doc.toString();
  const last = st.selection.ranges.reduce((a, r) => Math.max(a, r.to), 0);
  let i = text.indexOf(word, last);
  if (i < 0) i = text.indexOf(word);
  while (i >= 0 && st.selection.ranges.some(r => r.from === i)) { i = text.indexOf(word, i + 1); if (i < 0) break; }
  if (i < 0) { toast('더 이상 같은 글자가 없습니다'); return true; }
  v.dispatch({ selection: st.selection.addRange(EditorSelection.range(i, i + word.length)), effects: EditorView.scrollIntoView(i), userEvent: 'select' });
  return true;
}

// ---------- 책갈피 ----------
function bmJump(v, dir) {
  const list = listBookmarks(v.state);
  if (!list.length) { toast('책갈피가 없습니다. ' + (isMac ? '⌘' : 'Ctrl') + '+F2로 현재 줄에 설정하세요.'); return true; }
  const ln = v.state.doc.lineAt(v.state.selection.main.head).number;
  let t = dir > 0 ? list.find(b => b.line > ln) || list[0] : [...list].reverse().find(b => b.line < ln) || list[list.length - 1];
  v.dispatch({ selection: EditorSelection.cursor(t.pos), effects: EditorView.scrollIntoView(t.pos, { y: 'center' }) });
  return true;
}
export async function renameBookmark(v, pos, current = '') {
  const name = await promptBox('책갈피 이름', '이름 (비워 두면 이름 없음)', current);
  if (name == null) return;
  v.dispatch({ effects: bmRename.of({ pos, name: name.trim() }) });
  emit('bookmarks'); persistSoon();
}

// ---------- 클립보드 ----------
async function copySel(cut) {
  const v = V(); if (!v) return;
  const st = v.state;
  let parts = st.selection.ranges.filter(r => !r.empty).map(r => st.sliceDoc(r.from, r.to));
  let ranges = st.selection.ranges.filter(r => !r.empty);
  if (!parts.length) { const l = st.doc.lineAt(st.selection.main.head); parts = [l.text + '\n']; ranges = [{ from: l.from, to: Math.min(l.to + 1, st.doc.length) }]; }
  try { await navigator.clipboard.writeText(parts.join('\n')); } catch { document.execCommand(cut ? 'cut' : 'copy'); return; }
  if (cut) v.dispatch({ changes: ranges.map(r => ({ from: r.from, to: r.to })), userEvent: 'delete.cut' });
  v.focus();
}
// 클립보드 읽기·쓰기: 설치판은 운영체제 클립보드를 직접, 웹판은 브라우저 클립보드
async function readClip() {
  if (isCapApp) return capClipRead();
  const n = window.luluNative;
  if (n && n.clipRead) return n.clipRead();
  return navigator.clipboard.readText();
}
async function writeClip(t) {
  if (isCapApp) return capClipWrite(t);
  const n = window.luluNative;
  if (n && n.clipWrite) return n.clipWrite(t);
  return navigator.clipboard.writeText(t);
}
async function pasteClip() {
  const v = V(); if (!v) return;
  let t;
  try { t = await readClip(); } catch { toast(`메뉴에서 붙여넣기가 허용되지 않았습니다. ${isMac ? '⌘' : 'Ctrl'}+V를 사용하세요.`, { kind: 'warn' }); return; }
  v.dispatch(v.state.replaceSelection(t.replace(/\r\n?/g, '\n')), { userEvent: 'input.paste', scrollIntoView: true });
  v.focus();
}

// ---------- 줄 이동(줄 번호) ----------
async function gotoLine() {
  const v = V(); if (!v) return;
  const total = v.state.doc.lines;
  const cur = v.state.doc.lineAt(v.state.selection.main.head).number;
  const s = await promptBox('줄 번호로 이동', `줄 번호 (1–${fmtNum(total)}, 줄:열 형식도 가능)`, String(cur));
  if (!s) return;
  const m = s.trim().match(/^(\d+)(?:[:,\s]+(\d+))?$/);
  if (!m) { toast('숫자로 입력하세요', { kind: 'warn' }); return; }
  const line = v.state.doc.line(Math.max(1, Math.min(total, +m[1])));
  const pos = Math.min(line.to, line.from + Math.max(0, (+m[2] || 1) - 1));
  v.dispatch({ selection: EditorSelection.cursor(pos), effects: EditorView.scrollIntoView(pos, { y: 'center' }) });
  v.focus();
}

// ---------- 통계 ----------
function statsDialog() {
  const v = V(); if (!v) return;
  const more = (o) => o && Object.assign(o, { manuscript: Math.ceil(o.chars / 200), a4: Math.max(1, Math.round(o.chars / 1600 * 10) / 10) });
  const all = more(T.textStats(v.state.doc.toString()));
  const sel = v.state.selection.ranges.filter(r => !r.empty).map(r => v.state.sliceDoc(r.from, r.to)).join('\n');
  const ss = sel ? more(T.textStats(sel)) : null;
  const row = (k, label) => h('tr', h('th', label), h('td', fmtNum(all[k])), h('td', ss ? fmtNum(ss[k]) : '–'));
  const tbl = h('table.stats', h('thead', h('tr', h('th', ''), h('th', '문서 전체'), h('th', '선택 영역'))),
    h('tbody', row('chars', '글자 수 (공백 포함)'), row('nonSpace', '글자 수 (공백 제외)'), row('words', '단어 수 (어절)'), row('lines', '줄 수'), row('paragraphs', '문단 수'), row('manuscript', '원고지 (200자) 매수'), row('a4', 'A4 쪽수 (추정)')));
  void 0;
  dialog({ title: '분량 (텍스트 통계)', body: h('div', tbl, h('p.muted', '글자 수에는 줄바꿈을 넣지 않습니다. 문단은 빈 줄로 구분합니다. A4 쪽수는 10.5pt 본문 한 쪽 약 1,600자로 어림한 값입니다. 줄마다 글자 수 범위를 맞춰야 하면 ‘도구 > 글쓰기 규칙’의 줄 길이 규칙을 켜세요.')) });
}

// ---------- 줄바꿈·인코딩 ----------
export function setEol(eol) {
  const d = activeDoc(); if (!d) return;
  if (d.eol === eol && !d.eolMixed) return;
  d.eol = eol; d.eolMixed = false;
  recomputeDirty(d); emit('status'); emit('notices'); persistSoon();
  toast(`줄바꿈 형식을 ${eol}로 바꿨습니다. 저장할 때 적용됩니다.`);
}
export function setEncoding(enc, bom) {
  const d = activeDoc(); if (!d) return;
  d.encoding = enc; d.bom = !!bom;
  recomputeDirty(d); emit('status'); persistSoon();
  toast(`저장 인코딩: ${encodingLabel(enc, bom)}`);
}

// ---------- 문서 형식 ----------
export function setLang(lg) {
  const d = activeDoc(); if (!d) return;
  d.lang = lg;
  if (!canPreviewLang(lg) && lg !== 'text') d.preview = null;
  reconfigureAll(); emit('status'); emit('toc'); emit('preview'); persistSoon();
}

// ---------- 보기 ----------
export { applySettings };
export function setSetting(k, v, { reconfig = false } = {}) {
  settings[k] = v; saveSettings(); applySettings();
  if (reconfig) reconfigureAll();
  emit('layout'); emit('settings');
}
const toggleSetting = (k, reconfig) => () => setSetting(k, !settings[k], { reconfig });

export function toggleFocusMode(force) {
  const on = force ?? !document.body.classList.contains('focus-mode');
  document.body.classList.toggle('focus-mode', on);
  if (on) toast('집중 모드 — F9 또는 Esc로 돌아갑니다', { ms: 2200 });
  emit('layout');
  const v = V(); if (v) setTimeout(() => v.focus(), 0);
}

function cycleTab(dir) {
  const d = activeDoc(); const n = app.docs.length; if (!n) return;
  const i = d ? app.docs.indexOf(d) : 0;
  activateDoc(app.docs[(i + dir + n) % n]);
}

// ================= 명령 정의 =================
const M = isMac;
// 파일
def('new', '새 파일', () => newUntitled(), { keys: 'Alt-KeyN' });
def('open', '열기…', () => openFilesDialog(), { keys: 'Mod-KeyO' });
def('openFolder', '폴더 열기…', () => openFolderDialog(), { keys: 'Mod-Shift-KeyO' });
def('save', '저장', () => saveDoc(activeDoc()), { keys: 'Mod-KeyS', enabled: () => !!activeDoc() });
def('saveAs', '다른 이름으로 저장…', () => saveDoc(activeDoc(), { saveAs: true }), { keys: 'Mod-Shift-KeyS', enabled: () => !!activeDoc() });
def('saveAll', '모두 저장', () => saveAll(), { keys: 'Mod-Alt-KeyS' });
def('reload', '디스크에서 다시 불러오기', async () => { const d = activeDoc(); if (!d) return; if (d.dirty && !(await dialog({ title: '다시 불러오기', body: '저장하지 않은 변경 내용을 디스크의 내용으로 바꿉니다. 실행 취소로 되돌릴 수 있습니다.', buttons: [{ label: '취소', value: false }, { label: '다시 불러오기', value: true, primary: true }] }))) return; if (await reloadFromDisk(d)) toast('디스크 내용으로 다시 불러왔습니다'); }, { enabled: () => !!(activeDoc() && activeDoc().handle) });
def('close', '탭 닫기', () => closeDoc(activeDoc()), { keys: 'Alt-KeyW', enabled: () => !!activeDoc() });
def('closeOthers', '다른 탭 모두 닫기', () => closeOthers(activeDoc()), { enabled: () => app.docs.length > 1 });
def('nextTab', '다음 탭', () => cycleTab(1), { keys: 'Alt-PageDown' });
def('prevTab', '이전 탭', () => cycleTab(-1), { keys: 'Alt-PageUp' });
for (let i = 1; i <= 9; i++) def('tab' + i, `${i}번째 탭`, () => { const d = i === 9 ? app.docs[app.docs.length - 1] : app.docs[i - 1]; if (d) activateDoc(d); }, { keys: 'Alt-Digit' + i, hidden: true });

// 편집
def('undo', '실행 취소', onView(v => undo(v)), { display: 'Mod-KeyZ', enabled: needView });
def('redo', '다시 실행', onView(v => redo(v)), { display: M ? 'Mod-Shift-KeyZ' : 'Mod-KeyY', enabled: needView });
def('cut', '잘라내기', () => copySel(true), { display: 'Mod-KeyX', enabled: needView });
def('copy', '복사', () => copySel(false), { display: 'Mod-KeyC', enabled: needView });
def('paste', '붙여넣기', () => pasteClip(), { display: 'Mod-KeyV', enabled: needView });
def('deleteSel', '선택 영역 삭제', onView(v => { v.dispatch(v.state.replaceSelection(''), { userEvent: 'delete' }); }), { enabled: needView });
def('selToNew', '선택 영역을 새 파일로', () => { const v = V(); if (!v) return; const t = v.state.selection.ranges.filter(r => !r.empty).map(r => v.state.sliceDoc(r.from, r.to)).join('\n'); if (!t) { toast('먼저 텍스트를 선택하세요'); return; } newUntitled(t); }, { enabled: needView });
def('dupLine', '줄 복제', onView(v => copyLineDown(v)), { keys: 'Mod-Shift-KeyD', scope: 'editor' });
def('delLine', '줄 삭제', onView(v => deleteLine(v)), { keys: 'Mod-Shift-KeyK', scope: 'editor' });
def('lineUp', '줄 위로 이동', onView(v => moveLineUp(v)), { keys: 'Alt-ArrowUp', scope: 'editor' });
def('lineDown', '줄 아래로 이동', onView(v => moveLineDown(v)), { keys: 'Alt-ArrowDown', scope: 'editor' });
def('indent', '들여쓰기', onView(v => indentMore(v)), { display: 'Tab', enabled: needView });
def('outdent', '내어쓰기', onView(v => indentLess(v)), { display: 'Shift-Tab', enabled: needView });
def('paraUp', '문단 위로 이동', onView(v => moveParagraph(v, -1)), { keys: 'Alt-Shift-ArrowUp', scope: 'editor' });
def('paraDown', '문단 아래로 이동', onView(v => moveParagraph(v, 1)), { keys: 'Alt-Shift-ArrowDown', scope: 'editor' });
def('paraDup', '문단 복제', onView(v => duplicateParagraph(v)), { enabled: needView });
def('paraJoin', '문단 안 줄바꿈 연결', transform(T.joinParagraphLines, '문단 안 줄바꿈 연결', 'paragraph'), { keys: 'Mod-KeyJ', scope: 'editor' });

// 검색
def('find', '빠른 찾기', () => openQuick(), { keys: 'Mod-KeyF' });
def('replace', '찾기·바꾸기…', () => openPanel(), { keys: M ? 'Mod-Alt-KeyF' : 'Mod-KeyH' });
def('findNext', '다음 찾기', () => findStep(1), { keys: M ? ['Mod-KeyG', 'F3'] : ['F3'] });
def('findPrev', '이전 찾기', () => findStep(-1), { keys: M ? ['Mod-Shift-KeyG', 'Shift-F3'] : ['Shift-F3'] });
def('findInFiles', '여러 파일에서 찾기…', () => { openPanel(); if (F.scope !== 'open' && F.scope !== 'folder') setFindScope(app.folder ? 'folder' : 'open'); }, { keys: 'Mod-Shift-KeyF' });
def('findAll', '모두 찾기(결과 목록)', () => findAllCmd());
def('results', '검색 결과 패널', () => showResults(!results.visible), { checked: () => results.visible });
def('gotoLine', '줄 번호로 이동…', () => gotoLine(), { keys: M ? 'Ctrl-KeyG' : 'Mod-KeyG', enabled: needView });
def('bmToggle', '책갈피 설정/해제', onView(v => { v.dispatch({ effects: bmToggle.of({ pos: v.state.selection.main.head }) }); emit('bookmarks'); persistSoon(); }), { keys: 'Mod-F2', scope: 'editor' });
def('bmNamed', '이름 붙여 책갈피…', () => { const v = V(); if (!v) return; const pos = v.state.doc.lineAt(v.state.selection.main.head).from; renameBookmark(v, pos); }, { keys: 'Mod-Shift-F2', enabled: needView });
def('bmNext', '다음 책갈피', onView(v => bmJump(v, 1)), { keys: 'F2', scope: 'editor' });
def('bmPrev', '이전 책갈피', onView(v => bmJump(v, -1)), { keys: 'Shift-F2', scope: 'editor' });
def('bmList', '책갈피 목록', () => { setSetting('sidebar', true); setSetting('sidebarTab', 'bookmarks'); });
def('bmClear', '이 문서의 책갈피 모두 지우기', onView(v => { v.dispatch({ effects: bmSetAll.of([]) }); emit('bookmarks'); persistSoon(); }), { enabled: needView });
def('undoBatch', '마지막 일괄 바꾸기 되돌리기(폴더)…', () => restoreBatch());

// 선택
def('selWord', '단어 선택', onView(v => selectRange(v, wordRange(v.state, v.state.selection.main.head))), { enabled: needView });
def('selSentence', '문장 선택', onView(v => selectRange(v, sentenceRange(v.state, v.state.selection.main.head))), { enabled: needView });
def('selLine', '줄 선택', onView(v => selectLine(v)), { keys: 'Mod-KeyL', scope: 'editor' });
def('selPara', '문단 선택', onView(v => selectRange(v, paragraphRange(v.state, v.state.selection.main.head))), { keys: 'Mod-Shift-KeyP', scope: 'editor' });
def('selAll', '전체 선택', onView(v => selectAll(v)), { display: 'Mod-KeyA', enabled: needView });
// 문서 전체 복사(선택은 그대로)
def('copyAll', '전체 복사', async () => {
  const v = V(); if (!v) return;
  const t = v.state.doc.toString();
  if (!t) { toast('복사할 내용이 없습니다'); return; }
  try { await writeClip(t); toast(`전체 복사했습니다 (${fmtNum([...t].length)}자)`, { ms: 1600 }); } catch { toast('복사하지 못했습니다', { kind: 'error' }); }
  v.focus();
}, { enabled: needView });
async function clipOrWarn() {
  let t;
  try { t = await readClip(); } catch { toast(`클립보드를 읽지 못했습니다. ${isMac ? '⌘' : 'Ctrl'}+V를 사용하세요.`, { kind: 'warn' }); return null; }
  t = (t || '').replace(/\r\n?/g, '\n');
  if (!t) { toast('클립보드가 비어 있습니다'); return null; }
  return t;
}
// 내용을 모두 지우고 클립보드 내용으로 바꾸기
def('pasteReplace', '전부 지우고 붙여넣기', async () => {
  const v = V(); if (!v) return;
  const t = await clipOrWarn(); if (t == null) return;
  v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: t }, selection: { anchor: 0 }, userEvent: 'input.paste', annotations: isolateHistory.of('full'), effects: EditorView.scrollIntoView(0) });
  v.focus();
  if (!afterPaste(v, 0, t.length)) toast('기존 내용을 지우고 붙여 넣었습니다 · Ctrl+Z로 되돌리기', { ms: 2200 });
}, { enabled: needView });
// 문서 맨 끝 줄 다음 줄에 이어 붙이기
def('pasteAppend', '끝에 이어 붙이기', async () => {
  const v = V(); if (!v) return;
  const t = await clipOrWarn(); if (t == null) return;
  const doc = v.state.doc, end = doc.length;
  const ins = (end === 0 || doc.sliceString(end - 1, end) === '\n') ? t : '\n' + t;
  v.dispatch({ changes: { from: end, insert: ins }, selection: { anchor: end + ins.length }, userEvent: 'input.paste', annotations: isolateHistory.of('full'), scrollIntoView: true });
  v.focus();
  if (!afterPaste(v, end + (ins.length - t.length), t.length)) toast('맨 끝 다음 줄에 붙여 넣었습니다', { ms: 1600 });
}, { enabled: needView });
def('joinAll', '한 문단으로 잇기', transform(T.joinLines, '한 문단으로 잇기'), { enabled: needView });
def('selExpand', '선택 영역 확장 (단어→문장→문단→전체)', onView(v => expandSelection(v)), { keys: 'Mod-Shift-KeyE', scope: 'editor' });
def('columnMode', '열(블록) 선택 모드', () => { setColumnMode(!getColumnMode()); emit('status'); toast(getColumnMode() ? '열 선택 모드: 마우스로 끌어 사각형 범위를 선택합니다' : '열 선택 모드를 껐습니다'); }, { keys: 'Alt-KeyC', checked: () => getColumnMode() });
def('nextOccur', '같은 글자 추가 선택(다중 커서)', onView(v => selectNextOccurrence(v)), { keys: 'Mod-KeyD', scope: 'editor' });
def('cursorAbove', '위 줄에 커서 추가', onView(v => addCursorAbove(v)), { display: 'Mod-Alt-ArrowUp', enabled: needView });
def('cursorBelow', '아래 줄에 커서 추가', onView(v => addCursorBelow(v)), { display: 'Mod-Alt-ArrowDown', enabled: needView });

// 도구
def('sortAsc', '줄 정렬 (오름차순)', transform(t => T.sortLines(t), '오름차순 정렬'), { enabled: needView });
def('sortDesc', '줄 정렬 (내림차순)', transform(t => T.sortLines(t, true), '내림차순 정렬'), { enabled: needView });
def('unique', '중복 줄 제거', transform(T.uniqueLines, '중복 줄 제거'), { enabled: needView });
def('removeEmpty', '빈 줄 지우기', transform(T.removeEmptyLines, '빈 줄 지우기'), { keys: 'Alt-Shift-KeyE', enabled: needView });
def('mdStrip', '마크다운 기호 지우기 (빈 줄까지)', transform(T.stripMarkdown, '마크다운 기호 지우기'), { keys: 'Alt-Shift-KeyX', enabled: needView });
def('quoteStraight', '따옴표를 모두 곧은 따옴표로 (“” → "")', transform(T.toStraightQuotes, '곧은 따옴표로'), { enabled: needView });
def('quoteCurly', '따옴표를 모두 굽은 따옴표로 ("" → “”)', transform((t) => T.toCurlyQuotes(t, { skipCode: !!(activeDoc() && activeDoc().lang === 'markdown') }), '굽은 따옴표로'), { enabled: needView });
def('collapseBlank', '연속된 빈 줄을 한 줄로', transform(T.collapseBlankLines, '빈 줄 정리'), { enabled: needView });
def('trimTrailing', '줄 끝 공백 제거', transform(T.trimTrailing, '줄 끝 공백 제거'), { enabled: needView });
def('trimBoth', '앞뒤 공백 제거', transform(T.trimBoth, '앞뒤 공백 제거'), { enabled: needView });
def('collapseSpaces', '중복 공백 제거', transform(T.collapseSpaces, '중복 공백 제거'), { enabled: needView });
def('tabsToSpaces', '탭을 공백으로', transform(t => T.tabsToSpaces(t, settings.tabSize), '탭→공백'), { enabled: needView });
def('spacesToTabs', '줄 앞 공백을 탭으로', transform(t => T.spacesToTabs(t, settings.tabSize), '공백→탭'), { enabled: needView });
def('joinLines', '선택한 줄을 한 줄로 연결', transform(T.joinLines, '줄 연결', 'paragraph'), { enabled: needView });
def('unwrap', 'PDF·웹 복사문 줄바꿈 정리', transform(T.unwrapCopiedText, '복사문 정리'), { enabled: needView });
def('stats', '텍스트 통계…', () => statsDialog(), { enabled: needView });
for (const e of ['LF', 'CRLF', 'CR']) def('eol' + e, `줄바꿈 ${e}${e === 'LF' ? ' (macOS·리눅스)' : e === 'CRLF' ? ' (Windows)' : ' (옛 Mac)'}`, () => setEol(e), { checked: () => activeDoc() && activeDoc().eol === e, enabled: () => !!activeDoc() });
for (const enc of ENCODINGS) {
  def('enc-' + enc.id, enc.label, () => setEncoding(enc.id, false), { checked: () => { const d = activeDoc(); return d && d.encoding === enc.id && !(enc.id === 'utf-8' && d.bom); }, enabled: () => !!activeDoc() });
  if (enc.id === 'utf-8') def('enc-utf-8-bom', 'UTF-8 BOM', () => setEncoding('utf-8', true), { checked: () => { const d = activeDoc(); return d && d.encoding === 'utf-8' && d.bom; }, enabled: () => !!activeDoc() });
}
for (const enc of ENCODINGS) def('reopen-' + enc.id, enc.label + '로 다시 읽기', () => reopenWithEncoding(activeDoc(), enc.id), { enabled: () => !!(activeDoc() && activeDoc().handle) });
for (const [lg, label] of [['text', '텍스트'], ['markdown', '마크다운'], ['html', 'HTML']]) def('lang-' + lg, label + '로 보기', () => setLang(lg), { checked: () => !!(activeDoc() && activeDoc().lang === lg), enabled: () => !!activeDoc() });
def('mdMode', '문서 형식 바꾸기 (텍스트 → 마크다운 → HTML)', () => { const d = activeDoc(); if (!d) return; const o = ['text', 'markdown', 'html']; setLang(o[(o.indexOf(d.lang) + 1) % 3]); }, { enabled: () => !!activeDoc() });

// 보기
def('sidebar', '사이드바', toggleSetting('sidebar'), { keys: 'Mod-KeyB', checked: () => settings.sidebar });
def('sideFiles', '파일 탐색기', () => { setSetting('sidebarTab', 'files'); setSetting('sidebar', true); });
def('sideToc', '문서 목차·분량', () => { setSetting('sidebarTab', 'toc'); setSetting('sidebar', true); });
def('statusBar', '상태 표시줄', toggleSetting('statusBar'), { checked: () => settings.statusBar });
def('splitH', '좌우로 나누기', () => setSplit('h'), { keys: 'Mod-Backslash', checked: () => app.split === 'h' });
def('splitV', '위아래로 나누기', () => setSplit('v'), { keys: 'Mod-Shift-Backslash', checked: () => app.split === 'v' });
def('unsplit', '나누기 해제', () => setSplit(null), { enabled: () => !!app.split });
def('focusMode', '집중 모드', () => toggleFocusMode(), { keys: 'F9', checked: () => document.body.classList.contains('focus-mode') });
const pvDoc = () => activeDoc();
const canPreview = () => !!(activeDoc() && canPreviewDoc(activeDoc()));
def('preview', '미리보기 (편집 창 옆에)', () => { const d = pvDoc(); if (!d) return; setPreview(d, d.preview ? null : 'side'); }, { keys: 'Alt-KeyP', checked: () => !!(pvDoc() && pvDoc().preview), enabled: () => !!activeDoc() });
def('previewOnly', '미리보기만 크게 보기', () => { const d = pvDoc(); if (!d) return; setPreview(d, d.preview === 'only' ? 'side' : 'only'); }, { keys: 'Alt-Shift-KeyP', checked: () => !!(pvDoc() && pvDoc().preview === 'only'), enabled: canPreview });
def('printDoc', '인쇄…', () => printDoc(activeDoc()), { keys: 'Mod-KeyP', enabled: () => !!activeDoc() });
def('pdfDoc', 'PDF로 저장…', () => printDoc(activeDoc(), { pdf: true }), { keys: 'Mod-Alt-KeyP', enabled: () => !!activeDoc() });
// ---------- 넣기: 날짜·시각·요일, 계산, 틀·글 조각 ----------
const anchorEl = () => document.querySelector('.cm-focused .cm-cursor-primary') || document.querySelector('.cm-cursor') || document.querySelector('.editor-wrap') || document.body;
def('insertToday', '오늘 날짜(요일)', () => DT.insertToday(), { keys: 'Alt-Shift-KeyD', enabled: needView });
def('insertNow', '현재 시각(30분 단위)', () => DT.insertNow(), { keys: 'Alt-Shift-KeyH', enabled: needView });
def('insertTodayNow', '오늘 날짜와 시각', () => DT.insertTodayNow(), { enabled: needView });
def('addWeekday', '날짜에 요일 붙이기·바로잡기', () => DT.addWeekday(), { keys: 'Alt-Shift-KeyY', enabled: needView });
def('weekdayAll', '문서 전체 날짜에 요일 붙이기…', () => DT.weekdayAll(), { enabled: needView });
def('dateDialog', '날짜·요일 찾기…', () => DT.dateDialog());
def('calcSel', '고른 식 계산 (= 결과 붙이기)', () => CALC.calcSelection(), { keys: 'Alt-Shift-Equal', enabled: needView });
def('calcDialog', '계산기…', () => CALC.calcDialog(), { keys: 'Alt-Shift-KeyK' });
def('mailMerge', '간이 메일머지…', () => import('./tools/mailmerge.js').then(m => m.mailMergeDialog()), { keys: 'Alt-Shift-KeyG', enabled: needView });
def('mergeField', '메일머지 필드 넣기 {{ }}…', () => import('./tools/mailmerge.js').then(m => m.insertField()), { enabled: needView });
def('newFromTemplate', '틀로 새 문서…', () => TPL.newFromTemplate());
def('saveTemplate', '지금 문서를 틀로 저장', () => TPL.saveAsTemplate(), { enabled: () => !!activeDoc() });
def('snippet', '글 조각 넣기…', () => TPL.snippetPicker(), { keys: 'Alt-Shift-KeyI', enabled: needView });
def('manageTemplates', '틀·글 조각 관리…', () => TPL.manageDialog('tp'));
// ---------- 도구: 붙여넣기 정리, 규칙 검사, AI, 비교, 바꾸기 목록 ----------
def('pasteRules', '붙여넣기 정리 규칙…', () => editPresets());
def('pasteRuleMenu', '붙여넣기 정리 고르기…', () => pasteMenu(document.querySelector('.st-paste') || anchorEl(), popMenu));
def('lintToggle', '글쓰기 규칙 검사 켜기·끄기', () => toggleLint(), { keys: 'Alt-Shift-KeyL', checked: () => !!settings.lintOn });
def('lintList', '검사 결과 목록', () => openList(V()), { enabled: needView });
def('lintRules', '글쓰기 규칙 관리…', () => manageRules());
def('aiPolish', 'AI 다듬기…', () => aiPolish(anchorEl(), popMenu), { keys: 'Alt-Shift-KeyA', enabled: needView });
def('aiPrompts', 'AI 지시문·서비스 관리…', () => managePrompts());
def('compare', '문서 비교…', () => compareDialog(), { keys: 'Alt-Shift-KeyB' });
def('replaceList', '바꾸기 목록…', () => replaceListDialog(), { keys: 'Alt-Shift-KeyR', enabled: needView });
// ---------- 글자 색·메일 복사 ----------
const MK = ['파랑', '빨강', '초록', '형광', '밑줄', '주황', '보라', '회색'];
MK.forEach((n, i) => def('mark-' + n, (n === '형광' ? '형광펜' : n === '밑줄' ? '밑줄' : n + ' 글자'), () => import('./tools/richmail.js').then(m => m.wrapMark(n)), { keys: i < 5 ? 'Mod-Alt-Digit' + (i + 1) : undefined, enabled: needView }));
def('markClear', '글자 색 지우기', () => import('./tools/richmail.js').then(m => m.clearMarks()), { keys: 'Mod-Alt-Digit0', enabled: needView });
def('markMenu', '글자 색…', () => import('./tools/richmail.js').then(m => m.markPopover(document.querySelector('.tool[data-tool=markColor]') || anchorEl(), popMenu)), { enabled: needView });
def('mailMode', '메일용 서식 복사…', () => import('./tools/richmail.js').then(m => m.mailDialog()), { keys: 'Mod-Alt-KeyM', enabled: needView });
// ---------- 보고서 번호·표기·작업 묶음·휴대폰 ----------
def('renumber', '보고서 번호 다시 매기기', () => import('./tools/numbering.js').then(m => m.cmdRenumber()), { keys: 'Alt-Shift-KeyN', enabled: needView });
def('toReport', '# 제목 → 보고서 번호(Ⅰ. 1. 가.)', () => import('./tools/numbering.js').then(m => m.cmdToReport()), { enabled: needView });
def('toHeadings', '보고서 번호 → # 제목', () => import('./tools/numbering.js').then(m => m.cmdToHeadings()), { enabled: needView });
def('numberingHelp', '보고서 번호 체계 도움말', () => import('./tools/numbering.js').then(m => m.numberingHelp()));
def('variants', '표기 흔들림 찾기…', () => import('./tools/variants.js').then(m => m.variantsDialog()), { enabled: needView });
def('worksets', '작업 묶음…', () => import('./tools/worksets.js').then(m => m.worksetDialog()), { keys: 'Mod-Alt-KeyW' });
def('saveWorkset', '지금 탭을 작업 묶음으로 저장…', () => import('./tools/worksets.js').then(m => m.saveWorkset()));
def('phone', '휴대폰으로 보내기·받기…', () => import('./tools/phone.js').then(m => m.phoneDialog()), { keys: 'Alt-Shift-KeyF' });
// ---------- 가져오기·참고문헌·표 계산 ----------
def('importDoc', '한글·워드 글 가져오기…', () => { const inp = document.createElement('input'); inp.type = 'file'; inp.multiple = true; inp.accept = '.hwpx,.docx'; inp.style.display = 'none'; inp.onchange = async () => { for (const f of inp.files || []) await importDocFile(f, f.name); inp.remove(); }; document.body.append(inp); inp.click(); });
def('refs', '참고문헌 번호 정리…', () => import('./tools/refs.js').then(m => m.refsDialog()), { enabled: needView });
def('tableCalc', '표 계산·검산…', () => import('./tools/tablecalc.js').then(m => m.tableCalcDialog()), { keys: 'Mod-Alt-KeyT', enabled: needView });
def('tableCheckAll', '문서의 표 모두 검산', () => import('./tools/tablecalc.js').then(m => m.checkAllTables()), { enabled: needView });
// ---------- 매크로 ----------
const macroApi = {
  runCommand: (id) => runCommand(id),
  cmdLabel: (id) => (commands[id] ? commands[id].label : id),
  findOnce: (view, st) => {
    const keep = { query: F.query, mode: F.mode, caseSensitive: F.caseSensitive, scope: F.scope, wrap: F.wrap };
    Object.assign(F, { query: st.q, mode: st.mode === 'regex' ? 'regex' : st.mode === 'extended' ? 'extended' : 'normal', caseSensitive: !!st.cs, scope: 'file', wrap: false });
    const before = view.state.selection.main;
    findStep(1, { keepFocus: true });
    const after = view.state.selection.main;
    Object.assign(F, keep);
    return !(after.from === before.from && after.to === before.to);
  },
  replaceAll: (view, st) => {
    const re = (() => { try { return new RegExp(st.mode === 'regex' ? st.q : st.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g' + (st.cs ? '' : 'i')); } catch { return null; } })();
    if (!re || !st.q) return;
    const text = view.state.doc.toString(), out = st.mode === 'regex' ? text.replace(re, st.r) : text.replace(re, () => st.r);
    if (out !== text) view.dispatch({ changes: { from: 0, to: text.length, insert: out }, userEvent: 'input.replace' });
  }
};
window.__luluKeyCmd = (name) => { const c = keyMap.get(name); return c ? c.id : null; };
def('macroRecord', '매크로 기록 시작·멈춤', () => MC.toggleRecord(), { keys: 'Mod-Shift-KeyR', checked: () => MC.M.rec });
def('macroPlay', '마지막 매크로 실행', () => MC.play(null, {}, macroApi), { keys: 'Mod-KeyM', enabled: needView });
def('macroPlayN', '매크로 여러 번·끝까지 실행…', () => MC.playNDialog(macroApi), { keys: 'Mod-Shift-KeyM', enabled: needView });
def('macroManage', '매크로 관리…', () => MC.manageDialog(null, macroApi));
for (let i = 1; i <= 9; i++) def('macroSlot' + i, `매크로 칸 ${i} 실행`, () => { const m = MC.slotMacro(i); if (!m) { toast(`Ctrl+Alt+Shift+${i}에 정한 매크로가 없습니다 — ‘매크로 관리’에서 정하세요`, { kind: 'warn' }); return; } MC.play(m, {}, macroApi); }, { keys: 'Mod-Alt-Shift-Digit' + i, enabled: needView });
// ---------- 표 편집·발표·워드 템플릿·인용 ----------
def('insertImage', '그림 넣기…', async () => {
  const v = activeView(), d = activeDoc(); if (!v || !d) return;
  if (d.lang !== 'markdown') { toast('그림은 마크다운 문서에 넣을 수 있습니다 — 문서 형식을 마크다운으로 바꾸거나 새 .md·.lulu 문서에서 쓰세요', { kind: 'warn', ms: 4000 }); return; }
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*,.svg'; inp.multiple = true; inp.style.display = 'none';
  inp.onchange = async () => { const fs = [...(inp.files || [])]; inp.remove(); if (fs.length) { const m = await import('./tools/assets.js'); await m.insertImages(v, d, fs); } };
  document.body.append(inp); inp.click();
}, { keys: 'Mod-Alt-KeyI', enabled: needView });
// ---------- 백업 폴더(구글 드라이브) ----------
def('syncSetup', '백업 폴더(구글 드라이브) 설정…', () => import('./tools/syncbox.js').then(m => m.setupDialog()));
def('syncNow', '지금 백업', () => import('./tools/syncbox.js').then(m => m.backupNow({ force: true })));
def('syncRestore', '다른 컴퓨터 작업 불러오기…', () => import('./tools/syncbox.js').then(m => m.restoreDialog()));
def('notionImport', '노션 페이지 가져오기…', () => import('./tools/notion.js').then(m => m.importDialog()));
def('notionPush', '노션에 올리기', () => import('./tools/notion.js').then(m => m.pushToNotion()));
def('notionPull', '노션에서 다시 가져오기', () => import('./tools/notion.js').then(m => m.refreshFromNotion()));
def('notionOpen', '노션에서 이 페이지 열기', () => { const d = activeDoc(); if (d && d.notion && d.notion.url) window.open(d.notion.url, '_blank'); else toast('노션에서 가져온 문서가 아닙니다', { kind: 'warn' }); });
def('notionSetup', '노션 연결 설정…', () => import('./tools/notion.js').then(m => m.setupDialog()));
// ---------- 문단기호·회의록 ----------
def('paraSym', '문단기호 넣기/빼기', () => import('./tools/parasym.js').then(m => m.toggleSymbols(activeView())), { keys: 'Alt-Shift-KeyO', enabled: needView });
def('paraSymSettings', '문단기호 설정…', () => import('./tools/parasymui.js').then(m => m.paraSymDialog()));
def('meetingNew', '새 회의록…', () => import('./tools/meeting.js').then(m => m.newMeetingDialog()), { keys: 'Mod-Alt-KeyN' });
def('meetingTag', '회의 표시 넣기 (질문·답변·메모·결정·할 일)…', () => import('./tools/meeting.js').then(m => m.tagPicker()), { keys: 'Alt-Shift-KeyQ', enabled: needView });
def('meetingSummary', '회의록 정리 칸에 반영', () => import('./tools/meeting.js').then(m => m.applySummary()), { enabled: needView });
def('meetingEnd', '회의 끝내기 (끝 시각 넣고 정리)', () => import('./tools/meeting.js').then(m => m.endMeeting()), { enabled: needView });
def('meetingPanel', '회의록 창', () => import('./tools/meetpanel.js').then(m => m.toggleMeetPanel()), { keys: 'Mod-Alt-KeyK', checked: () => !!settings.meetPanel });
def('meetingCapture', '회의록 창에 바로 적기', () => import('./tools/meetpanel.js').then(m => m.focusCapture()), { keys: 'Mod-Alt-KeyJ' });
def('meetingSide', '회의 정리 보기 (사이드바)', () => { settings.sidebar = true; setSetting('sidebarTab', 'meet'); });
def('tableEdit', '표 편집…', () => import('./tools/tableedit.js').then(m => m.tableEditDialog()), { keys: 'Mod-Alt-KeyE', enabled: needView });
def('present', '발표 모드 (처음부터)', () => import('./tools/present.js').then(m => m.startPresentation()), { keys: 'F5', enabled: () => !!activeDoc() });
def('presentHere', '발표 모드 (지금 슬라이드부터)', () => import('./tools/present.js').then(m => m.startPresentation({ fromCursor: true })), { keys: 'Shift-F5', enabled: () => !!activeDoc() });
def('docxSettings', '워드 템플릿…', () => import('./tools/docxset.js').then(m => m.docxSettingsDialog()));
def('citeInsert', '인용 넣기…', () => import('./tools/cite.js').then(m => m.insertCitation()), { keys: 'Mod-Alt-KeyC', enabled: needView });
def('citeLibrary', '인용·참고문헌 자료와 형식…', () => import('./tools/cite.js').then(m => m.libraryDialog()));
def('citeBake', '인용을 글로 바꾸고 참고문헌 넣기', () => import('./tools/cite.js').then(m => m.bakeCitations()), { enabled: needView });
def('mergePdf', '여러 문서를 PDF 하나로…', () => import('./mergepdf.js').then(m => m.mergePdfDialog()), { keys: 'Mod-Alt-Shift-KeyP' });
def('mergeTxt', '여러 문서를 TXT 하나로…', () => import('./mergepdf.js').then(m => m.mergePdfDialog('txt')), { keys: 'Mod-Alt-Shift-KeyT' });
def('previewPrint', '인쇄·PDF로 저장…', () => printDoc(activeDoc(), { pdf: true }), { enabled: () => !!activeDoc() });
def('symbolBar', '특수 기호 막대', () => { import('./symbols.js').then(m => m.toggleSymbolBar()); }, { keys: 'Alt-KeyS', checked: () => !!settings.symbolBar });
def('exportHwpx', '한글(HWPX)로 내보내기…', () => exportDoc(activeDoc(), 'hwpx'), { keys: 'Mod-Shift-KeyH', enabled: () => !!activeDoc() });
def('exportDocx', '워드(DOCX)로 내보내기…', () => exportDoc(activeDoc(), 'docx'), { enabled: () => !!activeDoc() });
def('exportPptx', '파워포인트(PPTX)로 내보내기…', () => exportDoc(activeDoc(), 'pptx'), { keys: 'Mod-Alt-KeyX', enabled: () => !!activeDoc() });
def('pptxSettings', 'PPTX 디자인·나누기…', () => import('./tools/pptxset.js').then(m => m.pptxSettingsDialog()));
def('hwpxStyles', 'HWPX 스타일 유형…', () => { import('./hwpxstyles.js').then(m => m.openHwpxStyles()); });
def('copyDocs', '구글독스용 복사', () => { const d = activeDoc(); if (d) copyDocForDocs(d, app.panes[app.focused]); }, { enabled: () => !!activeDoc() });
// 표 정리: 커서가 있는 마크다운 표의 칸 맞춤
function tableBlock(st) {
  const ln = st.doc.lineAt(st.selection.main.head).number;
  const has = (n) => n >= 1 && n <= st.doc.lines && /\|/.test(st.doc.line(n).text) && st.doc.line(n).text.trim();
  if (!has(ln)) return null;
  let a = ln, b = ln;
  while (has(a - 1)) a--;
  while (has(b + 1)) b++;
  return { from: st.doc.line(a).from, to: st.doc.line(b).to, lines: Array.from({ length: b - a + 1 }, (_, k) => st.doc.line(a + k).text) };
}
def('tableFormat', '표 칸 맞춤 정리', onView(v => {
  const t = tableBlock(v.state);
  const out = t && formatMarkdownTable(t.lines);
  if (!out) { toast('커서를 마크다운 표(| 칸 | 칸 |) 안에 두고 실행하세요', { kind: 'warn' }); return true; }
  if (out === t.lines.join('\n')) { toast('이미 정리된 표입니다'); return true; }
  v.dispatch({ changes: minimalChange(t.from, t.lines.join('\n'), out), userEvent: 'input.tool', annotations: isolateHistory.of('full') });
  toast('표 칸을 맞췄습니다 (고정폭 글꼴에서 줄이 맞아 보입니다)', { ms: 2500 });
  return true;
}), { keys: 'Alt-Shift-KeyT', enabled: needView });
def('tableFromTabs', '선택한 탭 구분 글을 마크다운 표로', onView(v => {
  const s = v.state.selection.main;
  const rows = !s.empty && parseTSV(v.state.sliceDoc(s.from, s.to));
  if (!rows) { toast('엑셀처럼 탭으로 칸이 나뉜 여러 줄을 선택하고 실행하세요', { kind: 'warn' }); return true; }
  const md = rowsToMarkdown(rows);
  v.dispatch({ changes: { from: s.from, to: s.to, insert: md }, selection: EditorSelection.range(s.from, s.from + md.length), userEvent: 'input.tool', annotations: isolateHistory.of('full') });
  return true;
}), { enabled: needView });
def('tablePaste', '엑셀 표를 붙여 넣으면 마크다운 표로 바꾸기', toggleSetting('tablePaste', true), { checked: () => settings.tablePaste !== false });
def('dictate', '받아쓰기 시작·멈추기 (Whisper)', () => { import('./dictation/index.js').then(m => m.toggleDictation()); }, { keys: 'Alt-KeyD', checked: () => window.__lulu_dictState === 'listening' });
def('synAll', '태그 강조 모두 켜기', () => setSetting('synOff', []));
def('looseHeading', '띄어쓰기 없는 #도 제목으로 보기', () => { setSetting('looseHeading', !settings.looseHeading, { reconfig: true }); emit('toc'); emit('settings'); }, { checked: () => !!settings.looseHeading });
def('focusTabs', '집중 모드에서 탭 보이기', toggleSetting('focusTabs'), { checked: () => !!settings.focusTabs });
def('themeLight', '라이트 모드 고정', () => setSetting('themeMode', 'light'), { checked: () => settings.themeMode === 'light' });
def('themeDark', '다크 모드 고정', () => setSetting('themeMode', 'dark'), { checked: () => settings.themeMode === 'dark' });
def('themeSystem', '시스템 설정에 따라 자동', () => setSetting('themeMode', 'system'), { checked: () => settings.themeMode === 'system' });
def('toolbar', '도구 막대', toggleSetting('toolbar'), { checked: () => settings.toolbar });
def('sideDocs', '열린 문서 목록', () => { setSetting('sidebarTab', 'docs'); setSetting('sidebar', true); });
def('eolMarks', '줄 끝 문자 표시', toggleSetting('showEol', true), { checked: () => settings.showEol });
def('indentGuides', '들여쓰기 안내선', toggleSetting('indentGuides', true), { checked: () => settings.indentGuides });
def('widthCycle', '편집 너비 바꾸기 (표준 → 편안한 읽기 → 창에 맞춤 → 전체)', () => { const order = ['standard', 'comfort', 'fit', 'full']; const n = order[(order.indexOf(settings.widthMode) + 1) % 4]; setSetting('widthMode', n); toast('편집 너비: ' + WIDTH_MODES[n].label, { ms: 1400 }); }, { keys: 'Alt-Shift-KeyW' });
def('fontMode', '고정폭 글꼴로 보기', () => { setSetting('fontMode', settings.fontMode === 'mono' ? 'doc' : 'mono'); toast(settings.fontMode === 'mono' ? '고정폭 글꼴로 바꿨습니다' : '문서용 글꼴로 바꿨습니다', { ms: 1400 }); }, { keys: 'Alt-Shift-KeyM', checked: () => settings.fontMode === 'mono' });
def('wrap', '자동 줄바꿈', toggleSetting('wrap', true), { keys: 'Alt-KeyZ', checked: () => settings.wrap });
def('lineNumbers', '줄 번호', toggleSetting('lineNumbers', true), { checked: () => settings.lineNumbers });
def('activeLine', '현재 줄 강조', toggleSetting('activeLine', true), { checked: () => settings.activeLine });
def('whitespace', '공백·탭 표시', toggleSetting('showWhitespace', true), { keys: 'Mod-Shift-Digit8', checked: () => settings.showWhitespace });
const ZOOMS = [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300];
def('zoomIn', '확대', () => setSetting('zoom', ZOOMS.find(z => z > settings.zoom) || 300), { keys: ['Mod-Equal', 'Mod-Shift-Equal'] });
def('zoomOut', '축소', () => setSetting('zoom', [...ZOOMS].reverse().find(z => z < settings.zoom) || 50), { keys: 'Mod-Minus' });
def('pvZoomIn', '미리보기 확대', () => import('./preview.js').then(m => m.previewZoomStep(1)), { keys: 'Mod-Alt-Equal' });
def('pvZoomOut', '미리보기 축소', () => import('./preview.js').then(m => m.previewZoomStep(-1)), { keys: 'Mod-Alt-Minus' });
def('pvZoomReset', '미리보기 100%', () => import('./preview.js').then(m => m.setPreviewZoom(100)));
def('zoomReset', '확대 비율 100%', () => setSetting('zoom', 100), { keys: 'Mod-Digit0' });

export { keyMap, transform, paragraphRange, sentenceRange };
// 설치판에서는 브라우저가 막던 익숙한 키도 쓸 수 있음
if (window.luluNative) {
  commands.new.defaultKeys.push('Mod-KeyN');
  commands.close.defaultKeys.push('Mod-KeyW');
  commands.nextTab.defaultKeys.push(isMac ? 'Ctrl-Tab' : 'Mod-Tab');
  commands.prevTab.defaultKeys.push(isMac ? 'Ctrl-Shift-Tab' : 'Mod-Shift-Tab');
}
rebuildKeyMap();

// ---------- 전역 단축키 ----------
export function installKeys() {
  document.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return; // 한글 조합 중에는 손대지 않음
    if (document.querySelector('.modal-back')) return;
    const name = keyName(e);
    const inEditor = !!(e.target.closest && e.target.closest('.cm-editor'));
    if (e.key === 'Escape') {
      if (document.querySelector('.menu-drop, .pop-menu')) return;
      if (e.target.closest && e.target.closest('.find-panel')) return; // 찾기 패널이 직접 닫음
      if (inEditor && activeView() && activeView().state.selection.ranges.length > 1) return;
      if (F.quickOpen || F.panelOpen) { if (inEditor) { e.preventDefault(); closeQuick(); } return; }
      if (document.body.classList.contains('focus-mode')) { e.preventDefault(); toggleFocusMode(false); return; }
      return;
    }
    const cmd = keyMap.get(name);
    if (!cmd) return;
    const inField = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
    if (cmd.scope === 'editor' && !inEditor) return;
    if (inField && /^Alt-(ArrowUp|ArrowDown)$|^Mod-Key[ACVXZYL]$/.test(name)) return;
    e.preventDefault();
    e.stopPropagation();
    runCommand(cmd.id);
  }, true);
}
