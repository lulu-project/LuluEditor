import { EditorState, EditorSelection, StateEffect, Transaction } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { isolateHistory } from '@codemirror/commands';
import { buildExtensions, syncAnno, bmSetAll, listBookmarks, searchField, setSearchHL } from './cmext.js';
import { idb, settings, saveSettings } from './store.js';
import { decodeBytes, detectEol, toInternal, encodeText, looksBinary, unencodableChars, encodingLabel } from '../engine/encoding.js';
import { h, debounce, uid, hasFSA, dialog, confirmBox, alertBox, toast, fmtNum } from './util.js';
import { native, NativeHandle, toStorable, fromStorable } from './native.js';
import { langOfName, CODE_EXTS, LANG_INFO } from './syntax.js';
import { isLuluName, unpackLulu, packLulu, hasAssets, persistAssets, restoreAssets } from './tools/assets.js';
import { persistNotion, restoreNotion } from './tools/notionstore.js';
import { isCapApp, capSave } from './capapp.js';

export const app = {
  docs: [], panes: [], focused: 0, split: null, ratio: 0.5,
  folder: null, folderPerm: 'prompt', untitledCounter: 1, restoring: false
};

// ---------- 이벤트 ----------
const listeners = {};
export function on(ev, fn) { (listeners[ev] = listeners[ev] || new Set()).add(fn); }
export function emit(ev, arg) { (listeners[ev] || []).forEach(fn => { try { fn(arg); } catch (e) { console.error(e); } }); }

// ---------- 조회 ----------
export const docById = (id) => app.docs.find(d => d.id === id) || null;
export const focusedPane = () => app.panes[app.focused] || app.panes[0];
export const activeDoc = () => { const p = focusedPane(); return p ? docById(p.docId) : null; };
export const activeView = () => { const p = focusedPane(); return p && p.docId ? p.view : null; };
export const panesOf = (doc) => app.panes.filter(p => p.docId === doc.id);
export const otherPane = (pane) => app.panes.find(p => p !== pane) || null;
export function stateOf(doc) { const p = panesOf(doc)[0]; return p ? p.view.state : doc.state; }
export const getText = (doc) => stateOf(doc).doc.toString();
export const isMdName = (name) => /\.(md|markdown|mdown|mkd)$/i.test(name || '');

// 보이는 창이 있으면 그 창으로, 없으면 보관 상태에 적용
export function dispatchToDoc(doc, spec) {
  const p = panesOf(doc)[0];
  if (p) { p.view.dispatch(spec); return; }
  const tr = doc.state.update(spec);
  doc.state = tr.state;
  if (tr.docChanged) docChanged(doc);
}

// ---------- 문서 ----------
export function createDoc(o) {
  const doc = {
    id: o.id || uid(), name: o.name, handle: o.handle || null, path: o.path || null,
    encoding: o.encoding || 'utf-8', bom: !!o.bom, eol: o.eol || settings.newFileEol, eolMixed: !!o.eolMixed,
    lastModified: o.lastModified || 0, untitled: !!o.untitled, lossy: !!o.lossy,
    dirty: !!o.dirty, version: 1, persistedVersion: 0, scrollTop: o.scrollTop || 0,
    perm: o.handle ? 'unknown' : null, external: null, missing: false, dismissed: {},
  };
  doc.lang = o.lang || langOfName(doc.name);
  doc.preview = o.preview || null;
  doc.customName = !!o.customName; doc.baseName = o.baseName || null;
  if (o.tabColor !== undefined) doc.tabColor = o.tabColor;
  if (o.assets) doc.assets = o.assets;
  if (o.notion) doc.notion = o.notion;
  const text = o.text || '';
  doc.savedText = o.savedText !== undefined ? o.savedText : (o.dirty ? null : text);
  doc.saved = o.saved || { encoding: doc.encoding, bom: doc.bom, eol: doc.eol };
  const cursor = Math.min(o.cursor || 0, text.length);
  let st = EditorState.create({ doc: text, selection: EditorSelection.cursor(cursor), extensions: buildExtensions(doc) });
  if (o.bookmarks && o.bookmarks.length) st = st.update({ effects: bmSetAll.of(o.bookmarks) }).state;
  doc.state = st;
  return doc;
}

export function docChanged(doc) {
  doc.version++;
  doc.lastEdit = Date.now();
  if (doc.saveError) { doc.saveError = null; }
  if (!doc.dirty) { doc.dirty = true; emit('tabs'); emit('status'); }
  dirtyCheck(doc);
  persistSoon();
  if (doc.untitled && !doc.customName) autoTitleSoon(doc);
  emit('docchange', doc);
}

// 방금 저장한 파일을 그 파일 종류의 프로그램(한글·PDF 보기·워드)으로 열기(설치판)
export async function openSaved(p) {
  if (!native || !native.openPath || !p) return false;
  const err = await native.openPath(p);
  if (err) { toast('파일은 저장했지만 열지 못했습니다: ' + err, { kind: 'warn', ms: 5000 }); return false; }
  return true;
}
// ---------- 제목: 이름을 따로 정하지 않은 새 문서는 첫 줄(20자까지)을 제목으로 ----------
export function titleFromText(text) {
  const line = (text.split('\n').find(l => l.trim()) || '').trim();
  let t = line.replace(/^(#{1,6}\s*|[-*+]\s+|>\s*|\d+[.)]\s+)+/, '').replace(/[*_`~]|\[|\]\([^)]*\)/g, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
  const chars = Array.from(t);
  if (chars.length > 20) t = chars.slice(0, 20).join('').trim();
  return t.replace(/[.\s]+$/, '');
}
function autoTitle(doc) {
  if (!doc.untitled || doc.customName) return;
  const t = titleFromText(getText(doc)) || doc.baseName || doc.name;
  if (t && t !== doc.name) { doc.name = t; emit('tabs'); emit('status'); persistSoon(); }
}
const titleTimers = new Map();
function autoTitleSoon(doc) { clearTimeout(titleTimers.get(doc.id)); titleTimers.set(doc.id, setTimeout(() => autoTitle(doc), 400)); }

// 탭 이름 바꾸기: 새 문서는 이름만, 저장된 파일은 실제 파일 이름도 바꿈
export async function renameDoc(doc, newName) {
  newName = String(newName || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
  if (doc.untitled) {
    if (!newName) { doc.customName = false; autoTitle(doc); }
    else { doc.name = newName; doc.customName = true; }
    emit('tabs'); emit('status'); persistSoon();
    return true;
  }
  if (!newName) return false;
  const ext = (/\.[^.]+$/.exec(doc.name) || [''])[0];
  const full = /\.[A-Za-z0-9]{1,10}$/.test(newName) ? newName : newName + ext;
  if (full === doc.name) return true;
  try {
    const curPath = doc.path || (doc.handle && doc.handle.native && doc.handle.path);
    if (native && native.rename && curPath) {
      const to = await native.rename(curPath, full);
      if (doc.path) doc.path = to;
      doc.handle = new NativeHandle(to); doc.name = full;
    } else if (doc.handle && typeof doc.handle.move === 'function') {
      await doc.handle.move(full); doc.name = full;
    } else { toast('웹판에서는 저장된 파일의 이름을 바꿀 수 없습니다. ‘다른 이름으로 저장’을 쓰세요.', { kind: 'warn', ms: 4500 }); return false; }
    doc.lang = langOfName(full) === 'text' && doc.lang !== 'text' ? doc.lang : langOfName(full);
    emit('tabs'); emit('status'); persistSoon();
    toast(`파일 이름을 ‘${full}’(으)로 바꿨습니다`, { ms: 2200 });
    return true;
  } catch (e) { toast('이름을 바꾸지 못했습니다: ' + (e.message || e), { kind: 'error' }); return false; }
}
// 탭 색: 문서에 붙이고, 저장된 파일은 경로별로 기억(다시 열어도 같은 색)
export const TAB_COLORS = { red: '#e5534b', orange: '#e8833a', yellow: '#d4a72c', green: '#3fa356', teal: '#1f9d9a', blue: '#3b82f6', purple: '#8b5cf6', gray: '#8a8f98' };
const colorMap = () => { try { return JSON.parse(localStorage.getItem('lulu.tabColors') || '{}'); } catch { return {}; } };
export function tabColorOf(doc) { return doc.tabColor !== undefined ? doc.tabColor : (doc.path ? colorMap()[doc.path] || null : null); }
export function setTabColor(doc, c) {
  doc.tabColor = c || null;
  if (doc.path) { const m = colorMap(); if (c) m[doc.path] = c; else delete m[doc.path]; try { localStorage.setItem('lulu.tabColors', JSON.stringify(m)); } catch {} }
  emit('tabs'); persistSoon();
}

const dirtyTimers = new Map();
function dirtyCheck(doc) {
  clearTimeout(dirtyTimers.get(doc.id));
  dirtyTimers.set(doc.id, setTimeout(() => recomputeDirty(doc), 250));
}
export function recomputeDirty(doc) {
  const metaSame = doc.saved.encoding === doc.encoding && doc.saved.bom === doc.bom && doc.saved.eol === doc.eol;
  const d = doc.savedText == null || !metaSame || getText(doc) !== doc.savedText;
  if (d !== doc.dirty) { doc.dirty = d; emit('tabs'); emit('status'); }
}

export function newUntitled(text = '', name) {
  const enc = settings.newFileEncoding || 'utf-8';
  const base = '새 문서 ' + app.untitledCounter++;
  const doc = createDoc({ name: name || base, baseName: base, customName: !!name, text, untitled: true, savedText: '', encoding: enc === 'utf-8-bom' ? 'utf-8' : enc, bom: enc === 'utf-8-bom' });
  addDoc(doc);
  if (!name && text) autoTitle(doc);
  if (text) { doc.dirty = true; doc.version++; }
  activateDoc(doc);
  persistSoon();
  return doc;
}

function addDoc(doc) {
  const cur = activeDoc();
  // 손대지 않은 빈 새 문서는 새로 연 파일로 대체
  if (cur && cur.untitled && !cur.dirty && getText(cur) === '' && !doc.untitled) {
    const i = app.docs.indexOf(cur);
    app.docs.splice(i, 1, doc);
    for (const p of panesOf(cur)) { p.docId = null; if (p !== focusedPane()) showDoc(p, null); }
    idb.del('doc:' + cur.id).catch(() => {});
  } else {
    const i = cur ? app.docs.indexOf(cur) + 1 : app.docs.length;
    app.docs.splice(i, 0, doc);
  }
  emit('tabs');
}

export function moveDoc(id, toIndex) {
  const i = app.docs.findIndex(d => d.id === id);
  if (i < 0) return;
  const [d] = app.docs.splice(i, 1);
  app.docs.splice(Math.max(0, Math.min(toIndex, app.docs.length)), 0, d);
  emit('tabs'); persistSoon();
}

// ---------- 창(pane) ----------
export function createPane() {
  const pane = { docId: null };
  pane.el = h('section.pane');
  pane.head = h('div.pane-head');
  pane.notices = h('div.pane-notices');
  pane.host = h('div.pane-editor');
  pane.body = h('div.pane-body', pane.host);
  pane.empty = h('div.pane-empty');
  pane.el.append(pane.head, pane.notices, pane.body, pane.empty);
  pane.view = new EditorView({
    state: EditorState.create({ doc: '' }),
    parent: pane.host,
    dispatchTransactions: (trs, view) => onDispatch(pane, trs, view)
  });
  pane.el.addEventListener('focusin', () => setFocusedPane(pane));
  pane.el.addEventListener('mousedown', () => setFocusedPane(pane));
  emit('panecreated', pane);
  return pane;
}

export function setFocusedPane(pane) {
  const i = app.panes.indexOf(pane);
  if (i >= 0 && i !== app.focused) { app.focused = i; emit('active'); emit('tabs'); emit('status'); }
}

function onDispatch(pane, trs, view) {
  view.update(trs);
  const doc = docById(pane.docId);
  if (!doc) return;
  let changed = false, local = false, sel = false;
  for (const tr of trs) {
    if (tr.docChanged) {
      changed = true;
      if (!tr.annotation(syncAnno)) {
        local = true;
        const o = otherPane(pane);
        if (o && o.docId === doc.id) o.view.dispatch({ changes: tr.changes, annotations: [syncAnno.of(true), Transaction.addToHistory.of(false)] });
      }
    }
    if (tr.selection) sel = true;
  }
  if (changed && local) docChanged(doc);
  if (changed || sel) { emit('cursor', pane); persistSoon(); }
}

function leaveDoc(pane) {
  const doc = docById(pane.docId);
  if (!doc) return;
  doc.scrollTop = pane.view.scrollDOM.scrollTop;
  const o = otherPane(pane);
  if (!(o && o.docId === doc.id)) doc.state = pane.view.state;
}

export function showDoc(pane, doc) {
  if (!pane) return;
  if (doc && pane.docId === doc.id) return;
  leaveDoc(pane);
  if (!doc) {
    pane.docId = null;
    pane.view.setState(EditorState.create({ doc: '' }));
    pane.el.classList.add('is-empty');
    emit('pane', pane);
    return;
  }
  const o = otherPane(pane);
  let st;
  if (o && o.docId === doc.id) {
    const src = o.view.state;
    st = EditorState.create({ doc: src.doc, selection: src.selection, extensions: buildExtensions(doc) });
    st = st.update({ effects: [bmSetAll.of(listBookmarks(src).map(b => ({ line: b.line, name: b.name }))), setSearchHL.of(src.field(searchField))] }).state;
  } else {
    st = doc.state.update({ effects: StateEffect.reconfigure.of(buildExtensions(doc)) }).state;
  }
  pane.docId = doc.id;
  pane.view.setState(st);
  pane.el.classList.remove('is-empty');
  const top = doc.scrollTop;
  requestAnimationFrame(() => { pane.view.scrollDOM.scrollTop = top; });
  emit('pane', pane);
}

// 설정 변경 후 모든 창 다시 구성
export function reconfigureAll() {
  for (const p of app.panes) {
    const d = docById(p.docId);
    if (d) p.view.dispatch({ effects: StateEffect.reconfigure.of(buildExtensions(d)) });
  }
}
export function reconfigureDoc(doc) {
  for (const p of panesOf(doc)) p.view.dispatch({ effects: StateEffect.reconfigure.of(buildExtensions(doc)) });
}

export function activateDoc(doc, { focus = true } = {}) {
  const pane = focusedPane();
  showDoc(pane, doc);
  emit('active'); emit('tabs'); emit('status');
  if (focus && doc) { pane.view.focus(); setTimeout(() => pane.view.focus(), 0); }
  persistSoon();
}

export function revealRange(doc, from, to, { focus = true } = {}) {
  if (activeDoc() !== doc) activateDoc(doc, { focus: false });
  const view = focusedPane().view;
  const len = view.state.doc.length;
  from = Math.min(from, len); to = Math.min(to, len);
  view.dispatch({ selection: EditorSelection.range(from, to), effects: EditorView.scrollIntoView(EditorSelection.range(from, to), { y: 'center' }) });
  if (focus) view.focus();
}

export function setSplit(dir) {
  if (!dir) {
    if (app.panes.length > 1) {
      const keep = focusedPane();
      const drop = otherPane(keep);
      leaveDoc(drop);
      drop.docId = null;
      drop.view.destroy();
      drop.el.remove();
      app.panes = [keep];
      app.focused = 0;
    }
    app.split = null;
  } else {
    if (app.panes.length === 1) {
      const p = createPane();
      app.panes.push(p);
      const d = activeDoc();
      showDoc(p, d || null);
      if (!d) p.el.classList.add('is-empty');
    }
    app.split = dir;
  }
  emit('layout'); emit('tabs'); persistSoon();
}

// ---------- 권한 ----------
export async function ensurePerm(handle, mode = 'read', request = true) {
  if (!handle || !handle.queryPermission) return false;
  try {
    if ((await handle.queryPermission({ mode })) === 'granted') return true;
    if (!request) return false;
    return (await handle.requestPermission({ mode })) === 'granted';
  } catch { return false; }
}

// ---------- 열기 ----------
const MAX_SIZE = 300 * 1024 * 1024, WARN_SIZE = 30 * 1024 * 1024;

export async function readDocData(file, forcedEnc) {
  if (file.size > MAX_SIZE) { await alertBox('파일이 너무 큽니다', `‘${file.name}’(${fmtNum(Math.round(file.size / 1048576))}MB)은 300MB를 넘어 열 수 없습니다.`); return null; }
  if (file.size > WARN_SIZE && !(await confirmBox('큰 파일 열기', `‘${file.name}’은 ${fmtNum(Math.round(file.size / 1048576))}MB입니다. 여는 데 시간이 걸릴 수 있습니다. 계속할까요?`, '열기'))) return null;
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (isLuluName(file.name)) {
    try { const u = unpackLulu(bytes); const ei = detectEol(u.text); return { text: u.text, assets: u.assets, notion: u.notion, encoding: 'utf-8', bom: false, lossy: false, eol: ei.eol, eolMixed: false, eolCounts: ei.counts, lastModified: file.lastModified }; }
    catch (e) { await alertBox('루루 문서를 열 수 없습니다', `‘${file.name}’: ${e.message || e}`); return null; }
  }
  if (!forcedEnc && looksBinary(bytes) && !(await confirmBox('텍스트 파일이 아닌 것 같습니다', `‘${file.name}’에 텍스트가 아닌 데이터가 들어 있습니다. 그래도 열까요? 저장하면 원래 내용이 손상될 수 있습니다.`, '열기'))) return null;
  const dec = decodeBytes(bytes, forcedEnc);
  const eolInfo = detectEol(dec.text);
  return { text: toInternal(dec.text), encoding: dec.encoding, bom: dec.bom, lossy: !!dec.lossy, eol: eolInfo.eol, eolMixed: eolInfo.mixed, eolCounts: eolInfo.counts, lastModified: file.lastModified };
}

export async function openHandle(handle, { path = null, activate = true } = {}) {
  for (const d of app.docs) {
    if (d.handle) { try { if (await d.handle.isSameEntry(handle)) { if (activate) activateDoc(d); return d; } } catch {} }
  }
  let file;
  try {
    if (!(await ensurePerm(handle, 'read'))) { toast('파일 접근이 허용되지 않았습니다', { kind: 'warn' }); return null; }
    file = await handle.getFile();
    // 키 파일은 문서로 열지 않고 키 가져오기로
    if (/\.lulukey$/i.test(handle.name || '')) { const t = await file.text(); import('./keyfile-ui.js').then(m => m.importKeysDialog(t, handle.name)); return null; }
    if (/\.(hwpx|docx|hwp|doc)$/i.test(handle.name || '')) { await importDocFile(file, handle.name); return null; }
  } catch (e) {
    toast(`‘${handle.name}’을 열 수 없습니다: ${e.message}`, { kind: 'error' });
    return null;
  }
  const data = await readDocData(file);
  if (!data) return null;
  const doc = createDoc({ ...data, eol: data.eol || settings.newFileEol, name: file.name, handle, path });
  doc.perm = 'granted';
  doc.eolCounts = data.eolCounts;
  addDoc(doc);
  if (activate) activateDoc(doc);
  addRecent(handle, path);
  if (hasAssets(doc)) persistAssets(doc);
  if (doc.notion) persistNotion(doc);
  persistSoon();
  return doc;
}

// 한글(HWPX)·워드(DOCX) 글 가져오기: 마크다운 새 문서로 엶(원본 파일은 그대로)
export async function importDocFile(file, name) {
  if (/\.(hwp|doc)$/i.test(name)) { toast(`‘${name}’은 옛 형식이라 읽을 수 없습니다. 한글에서는 ‘다른 이름으로 저장 > HWPX’, 워드에서는 DOCX로 저장한 뒤 여세요.`, { kind: 'warn', ms: 6000 }); return null; }
  try {
    const { convertDoc } = await import('./tools/docimport.js');
    const { md, stats } = convertDoc(name, new Uint8Array(await file.arrayBuffer()));
    const stemName = name.replace(/\.[^.]+$/, '');
    const doc = newUntitled(md, stemName + '.md');
    doc.importedFrom = name;
    toast(`‘${name}’을 마크다운으로 가져왔습니다${stats.tables ? ` · 표 ${stats.tables}개` : ''}${stats.pics ? ` · 그림 ${stats.pics}개는 [그림 n] 자리 표시` : ''} — 원본은 그대로이고, 다시 HWPX로 내보낼 수 있습니다`, { kind: 'ok', ms: 5000 });
    return doc;
  } catch (e) { toast(`‘${name}’을 가져오지 못했습니다: ` + (e.message || e), { kind: 'error', ms: 5000 }); return null; }
}

// 파일 핸들이 없는 브라우저용: File 객체로 열기
export async function openFileObject(file) {
  if (/\.(hwpx|docx|hwp|doc)$/i.test(file.name || '')) { await importDocFile(file, file.name); return null; }
  const data = await readDocData(file);
  if (!data) return null;
  const doc = createDoc({ ...data, eol: data.eol || settings.newFileEol, name: file.name });
  doc.noHandle = true;
  if (hasAssets(doc)) persistAssets(doc);
  if (doc.notion) persistNotion(doc);
  addDoc(doc); activateDoc(doc); persistSoon();
  return doc;
}

export async function openFilesDialog() {
  if (native) {
    const paths = await native.openDialog();
    for (const p of paths || []) await openHandle(new NativeHandle(p));
    return;
  }
  if (!hasFSA) {
    // 안드로이드 앱은 .md의 파일 종류를 몰라 흐리게 막는 경우가 있어 모든 파일을 보여 줌
    const input = h('input', { type: 'file', multiple: true, accept: isCapApp ? '' : '.txt,.md,.markdown,.text,text/plain,.hwpx,.docx' });
    input.onchange = async () => { for (const f of input.files) await openFileObject(f); };
    input.click();
    return;
  }
  let hs;
  try {
    hs = await window.showOpenFilePicker({
      id: 'lulu-open', multiple: true, excludeAcceptAllOption: false,
      types: [{ description: '텍스트·마크다운·HTML 문서', accept: { 'text/plain': ['.txt', '.text'], 'text/markdown': ['.md', '.markdown'], 'text/html': ['.html', '.htm'] } }, { description: '한글·워드 문서(마크다운으로 가져오기)', accept: { 'application/octet-stream': ['.hwpx', '.docx'] } }, { description: '코드·설정 파일', accept: { 'text/plain': CODE_EXTS.filter(e => !/^(txt|text|md|markdown|mdown|mkd|html|htm|xhtml|log)$/.test(e)).map(e => '.' + e) } }]
    });
  } catch { return; }
  for (const hd of hs) await openHandle(hd);
}

// 다른 인코딩으로 다시 읽기
export async function reopenWithEncoding(doc, enc) {
  if (!doc.handle) { toast('디스크 파일이 연결되지 않은 문서입니다', { kind: 'warn' }); return; }
  if (doc.dirty && !(await confirmBox('다른 인코딩으로 다시 열기', '저장하지 않은 변경 내용이 사라집니다. 계속할까요? (실행 취소로 되돌릴 수 있습니다)', '다시 열기', true))) return;
  if (!(await ensurePerm(doc.handle, 'read'))) return;
  const file = await doc.handle.getFile();
  const data = await readDocData(file, enc);
  if (!data) return;
  applyDiskData(doc, data);
  doc.forcedEnc = enc;
  toast(`${encodingLabel(enc)}로 다시 읽었습니다`);
}

function applyDiskData(doc, data) {
  const cur = stateOf(doc).doc.toString();
  if (cur !== data.text) {
    const pos = Math.min(stateOf(doc).selection.main.head, data.text.length);
    dispatchToDoc(doc, { changes: { from: 0, to: cur.length, insert: data.text }, selection: EditorSelection.cursor(pos), userEvent: 'reload', annotations: isolateHistory.of('full') });
  }
  Object.assign(doc, { encoding: data.encoding, bom: data.bom, lossy: data.lossy, eol: data.eol || doc.eol, eolMixed: data.eolMixed, lastModified: data.lastModified, external: null, missing: false });
  if (data.assets) { doc.assets = data.assets; persistAssets(doc); }
  doc.saved = { encoding: doc.encoding, bom: doc.bom, eol: doc.eol };
  doc.savedText = data.text;
  doc.dirty = false;
  emit('tabs'); emit('status'); emit('notices'); persistSoon();
}

export async function reloadFromDisk(doc) {
  if (!doc.handle || !(await ensurePerm(doc.handle, 'read'))) return false;
  try {
    const file = await doc.handle.getFile();
    const data = await readDocData(file, doc.forcedEnc);
    if (!data) return false;
    applyDiskData(doc, data);
    return true;
  } catch (e) { toast('다시 불러오지 못했습니다: ' + e.message, { kind: 'error' }); return false; }
}

// 디스크 내용을 별도 탭으로 열어 옆 창에 표시(비교용)
export async function openDiskCopyBeside(doc) {
  try {
    const file = await doc.handle.getFile();
    const data = await readDocData(file, doc.forcedEnc);
    if (!data) return;
    const copy = createDoc({ ...data, name: doc.name + ' (디스크)', untitled: true, savedText: data.text });
    app.docs.splice(app.docs.indexOf(doc) + 1, 0, copy);
    if (!app.split) setSplit('h');
    const other = otherPane(focusedPane());
    showDoc(other, copy);
    emit('tabs');
  } catch (e) { toast('디스크 내용을 읽지 못했습니다: ' + e.message, { kind: 'error' }); }
}

// ---------- 내보내기(미리보기 HTML·PNG 등) ----------
export async function exportFile(suggested, data, mime = 'application/octet-stream', { openAfter = false } = {}) {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(await data.arrayBuffer());
  if (isCapApp) return capSave(suggested, bytes, mime);
  try {
    if (native) {
      const p = await native.saveDialog(suggested, 'export');
      if (!p) return false;
      const r = await native.write(p, bytes);
      if (r !== true) throw new Error(r);
      toast(`‘${p.split(/[\\/]/).pop()}’ 파일로 저장했습니다${openAfter ? ' — 여는 중…' : ''}`, { kind: 'ok' });
      if (openAfter) await openSaved(p);
      return p;
    } else if (window.showSaveFilePicker) {
      let hd;
      try { hd = await window.showSaveFilePicker({ id: 'lulu-export', suggestedName: suggested }); } catch { return false; }
      const w = await hd.createWritable(); await w.write(bytes); await w.close();
    } else { downloadText(suggested, bytes); }
    toast(`‘${suggested}’ 파일로 저장했습니다`, { kind: 'ok' });
    return true;
  } catch (e) { toast('저장하지 못했습니다: ' + (e.message || e), { kind: 'error' }); return false; }
}

// ---------- 저장 ----------
function downloadText(name, bytes) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'text/plain' }));
  const a = h('a', { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

// 저장할 때 제안하는 파일 이름: 새 문서는 문서 형식에 맞는 확장자를 한 번만 붙임
export function suggestedName(doc) {
  const base = doc.name.replace(/ \(디스크\)$/, '').replace(/ \(백업 [^)]*\)$/, '');
  if (hasAssets(doc) && !isLuluName(base) && (doc.untitled || doc.wantLulu)) return base.replace(/\.(md|markdown|txt|text)$/i, '') + '.lulu';
  if (!doc.untitled) return base;
  if (/\.[A-Za-z0-9]{1,10}$/.test(base)) return base;
  const ext = (LANG_INFO[doc.lang] || LANG_INFO.text)[1][0];
  return base + '.' + ext;
}
async function pickSaveHandle(doc) {
  const suggested = suggestedName(doc);
  if (native) { const p = await native.saveDialog(suggested, 'doc'); return p ? new NativeHandle(p) : null; }
  const ext = (/\.([A-Za-z0-9]+)$/.exec(suggested) || [])[1] || 'txt';
  const types = [ext.toLowerCase() === 'lulu' ? { description: '루루 문서(그림 포함)', accept: { 'application/zip': ['.lulu'] } } : { description: ext.toUpperCase() + ' 파일', accept: { 'text/plain': ['.' + ext] } }];
  if (hasAssets(doc) && ext.toLowerCase() !== 'lulu') types.unshift({ description: '루루 문서(그림 포함)', accept: { 'application/zip': ['.lulu'] } });
  for (const e of ['txt', 'md']) if (e !== ext.toLowerCase()) types.push({ description: e === 'md' ? '마크다운 문서' : '텍스트 문서', accept: { 'text/plain': ['.' + e] } });
  try {
    return await window.showSaveFilePicker({ id: 'lulu-save', suggestedName: suggested, types });
  } catch { return null; }
}

export async function saveDoc(doc, { saveAs = false, auto = false } = {}) {
  if (!doc) return false;
  if (doc.saving) return false;
  let handle = doc.handle;
  const text = getText(doc);
  let enc = { encoding: doc.encoding, bom: doc.bom, eol: doc.eol };

  // EUC-KR로 쓸 수 없는 글자 확인
  const bad = unencodableChars(text, enc.encoding);
  if (bad.length && auto) return false;
  if (bad.length) {
    const r = await dialog({
      title: 'EUC-KR로 저장할 수 없는 글자가 있습니다',
      body: `다음 글자는 EUC-KR에 없습니다: ${bad.join(' ')}\nUTF-8로 바꿔 저장하면 모든 글자가 그대로 보존됩니다.`,
      buttons: [{ label: '취소', value: null }, { label: 'UTF-8로 저장', value: 'utf8', primary: true }]
    });
    if (!r) return false;
    enc = { ...enc, encoding: 'utf-8', bom: false };
  }

  // 그림이 들어 있는 문서를 글 파일(.md·.txt)로 저장하려 하면 그림이 빠지므로 묻기
  if (hasAssets(doc) && !auto && !isLuluName(saveAs ? suggestedName(doc) : (handle ? handle.name : suggestedName(doc)))) {
    const r = await dialog({ title: '그림이 들어 있는 문서입니다', body: `이 문서에는 그림 ${Object.keys(doc.assets).length}개가 들어 있습니다. ‘${handle ? handle.name : suggestedName(doc)}’ 같은 글 파일에는 그림이 함께 저장되지 않습니다(그림 자리 표시만 남음).\n‘루루 문서(.lulu)’로 저장하면 글과 그림이 한 파일에 같이 들어가고, 나중에 HWPX·워드·PPTX로도 그대로 내보낼 수 있습니다.`,
      buttons: [{ label: '취소', value: null }, { label: '그림 빼고 글만 저장', value: 'text' }, { label: '루루 문서(.lulu)로 저장', value: 'lulu', primary: true }] });
    if (!r) return false;
    if (r === 'lulu') { doc.wantLulu = true; saveAs = true; handle = null; }
  }
  const luluOut = (h) => isLuluName(h ? h.name : suggestedName(doc));
  if (!hasFSA) {
    const { bytes } = luluOut(null) ? { bytes: packLulu(text, doc) } : encodeText(text, enc);
    if (isCapApp) { if (!(await capSave(suggestedName(doc), bytes, 'text/plain'))) return false; }
    else downloadText(suggestedName(doc), bytes);
    Object.assign(doc, enc);
    doc.saved = { ...enc }; doc.savedText = text; doc.dirty = false;
    emit('tabs'); emit('status'); persistSoon();
    if (!isCapApp) toast('이 브라우저는 파일 직접 저장을 지원하지 않아 다운로드 폴더에 저장했습니다', { kind: 'warn', ms: 5000 });
    return true;
  }

  if (!handle || saveAs) {
    const picked = await pickSaveHandle(doc);
    if (!picked) return false;
    handle = picked;
  } else {
    if (!(await ensurePerm(handle, 'readwrite'))) { await alertBox('저장하지 못했습니다', `‘${doc.name}’에 쓰기 권한이 허용되지 않았습니다. 다시 저장하면 권한을 요청합니다. 내용은 편집기와 복구 저장소에 그대로 있습니다.`); return false; }
    // 다른 프로그램이 바꿨는지 확인
    try {
      const f = await handle.getFile();
      if (doc.lastModified && f.lastModified !== doc.lastModified) {
        if (auto) return false;
        const r = await dialog({
          title: '디스크의 파일이 바뀌었습니다',
          body: `‘${doc.name}’을 이 편집기에서 연 뒤 다른 프로그램이 수정했습니다. 지금 저장하면 그 수정 내용을 덮어씁니다.`,
          buttons: [{ label: '취소', value: null }, { label: '디스크 내용 옆에 열기', value: 'compare' }, { label: '덮어쓰기', value: 'overwrite', primary: true, danger: true }]
        });
        if (r === 'compare') { openDiskCopyBeside(doc); return false; }
        if (r !== 'overwrite') return false;
      }
    } catch (e) {
      if (e.name !== 'NotFoundError') { /* 읽기 실패는 저장 시도로 진행 */ }
    }
  }

  const { bytes } = luluOut(handle) ? { bytes: packLulu(text, doc) } : encodeText(text, enc);
  if (settings.backupOnSave && !saveAs && doc.savedText != null && doc.savedText !== text && doc.handle) storeBackup(doc, doc.savedText).catch(() => {});
  doc.saving = true; doc.saveError = null; emit('status');
  try {
    const w = await handle.createWritable();
    await w.write(bytes);
    await w.close();
    const f = await handle.getFile();
    if (f.size !== bytes.length) throw new Error(`저장된 크기(${f.size})가 예상(${bytes.length})과 다릅니다`);
    doc.lastModified = f.lastModified;
  } catch (e) {
    doc.saving = false; doc.saveError = e.message || String(e); emit('status');
    if (auto) { toast(`‘${doc.name}’ 자동 저장 실패: ${doc.saveError}`, { kind: 'error' }); return false; }
    await alertBox('저장하지 못했습니다', `‘${doc.name}’ 저장 중 오류가 났습니다.\n${e.message || e}\n편집 중인 내용은 그대로 있고 복구 저장소에도 보관되어 있습니다. ‘다른 이름으로 저장’으로 다른 위치에 저장해 보세요.`);
    return false;
  }
  doc.saving = false;
  doc.savedAt = Date.now();
  const renamed = handle !== doc.handle;
  if (renamed) {
    doc.handle = handle; doc.name = handle.name; doc.untitled = false; doc.path = null;
    const lg = langOfName(doc.name);
    if (lg !== doc.lang) { doc.lang = lg; reconfigureDoc(doc); emit('preview'); }
    doc.wantLulu = false;
    addRecent(handle, null);
  }
  Object.assign(doc, enc);
  doc.perm = 'granted';
  doc.saved = { ...enc };
  doc.savedText = text;
  doc.dirty = false; doc.external = null; doc.missing = false; doc.lossy = false;
  emit('tabs'); emit('status'); emit('notices'); persistSoon();
  return true;
}

export async function saveAll() {
  let n = 0;
  for (const d of app.docs) if (d.dirty && !d.untitled) { if (await saveDoc(d)) n++; }
  const left = app.docs.filter(d => d.dirty && d.untitled);
  for (const d of left) { activateDoc(d); if (await saveDoc(d)) n++; }
  toast(n ? `${n}개 파일을 저장했습니다` : '저장할 변경 내용이 없습니다');
}

// ---------- 저장 전 백업(복구 저장소, 파일별 최근 5개) ----------
const bakKey = (doc) => 'bak:' + (doc.path || '') + '|' + doc.name;
async function storeBackup(doc, text) {
  const k = bakKey(doc);
  const list = (await idb.get(k).catch(() => null)) || [];
  list.unshift({ t: Date.now(), text });
  await idb.set(k, list.slice(0, 5));
}
export async function getBackups(doc) { return doc ? ((await idb.get(bakKey(doc)).catch(() => null)) || []) : []; }

// ---------- 자동 저장 ----------
export function startAutoSave() {
  setInterval(() => {
    const sec = settings.autoSave;
    if (!sec) return;
    for (const d of app.docs) {
      if (d.dirty && d.handle && !d.untitled && !d.external && !d.missing && !d.saving && d.perm === 'granted' && Date.now() - (d.lastEdit || 0) >= sec * 1000) saveDoc(d, { auto: true });
    }
  }, 3000);
}

// ---------- 닫기 ----------
export async function closeDoc(doc, { force = false } = {}) {
  if (!doc) return false;
  if (doc.dirty && !force) {
    activateDoc(doc, { focus: false });
    const r = await dialog({
      title: '변경 내용을 저장할까요?',
      body: `‘${doc.name}’에 저장하지 않은 변경 내용이 있습니다.`,
      buttons: [{ label: '취소', value: 'cancel' }, { label: '저장 안 함', value: 'discard', danger: true }, { label: '저장', value: 'save', primary: true }],
      cancelValue: 'cancel'
    });
    if (r === 'cancel') return false;
    if (r === 'save' && !(await saveDoc(doc))) return false;
  }
  const idx = app.docs.indexOf(doc);
  if (idx < 0) return true;
  for (const p of panesOf(doc)) p.docId = null; // 상태 보존 불필요
  app.docs.splice(idx, 1);
  const next = app.docs[Math.min(idx, app.docs.length - 1)] || null;
  for (const p of app.panes) {
    if (p.docId === null) {
      const o = otherPane(p);
      const cand = next && !(o && o.docId === next.id) ? next : (app.docs.find(d => !(o && o.docId === d.id)) || next);
      p.docId = '__closing';
      showDoc(p, cand || null);
    }
  }
  idb.del('doc:' + doc.id).catch(() => {});
  emit('tabs'); emit('active'); emit('status'); emit('notices'); persistSoon();
  return true;
}

export async function closeOthers(keep) {
  for (const d of [...app.docs]) if (d !== keep) { if (!(await closeDoc(d))) return; }
}

// ---------- 최근 파일 ----------
export async function addRecent(handle, path) {
  if (!handle) return;
  let list = ((await idb.get('recent').catch(() => null)) || []).map(r => ({ ...r, handle: fromStorable(r.handle) }));
  const keep = [];
  for (const r of list) {
    let same = false;
    if (r.handle && r.handle.name === handle.name) { try { same = await r.handle.isSameEntry(handle); } catch {} }
    if (!same) keep.push(r);
  }
  keep.unshift({ name: handle.name, path: path || (handle.native ? handle.path : null), handle, t: Date.now() });
  await idb.set('recent', keep.slice(0, 20).map(r => ({ ...r, handle: toStorable(r.handle) }))).catch(() => {});
  emit('recent');
}
export async function getRecent() { return ((await idb.get('recent').catch(() => null)) || []).map(r => ({ ...r, handle: fromStorable(r.handle) })); }
export async function clearRecent() { await idb.set('recent', []); emit('recent'); }
export async function openRecent(r) {
  if (!(await ensurePerm(r.handle, 'read'))) { toast('파일 접근이 허용되지 않았습니다', { kind: 'warn' }); return; }
  try { await r.handle.getFile(); } catch {
    toast(`‘${r.name}’을 찾을 수 없습니다. 최근 목록에서 지웁니다.`, { kind: 'warn' });
    const list = (await getRecent()).filter(x => !(x.name === r.name && x.t === r.t));
    await idb.set('recent', list.map(x => ({ ...x, handle: toStorable(x.handle) }))); emit('recent');
    return;
  }
  await openHandle(r.handle, { path: r.path });
}

// ---------- 폴더 ----------
export async function openFolderDialog() {
  if (!window.showDirectoryPicker) { await alertBox('폴더 열기를 지원하지 않는 브라우저', '폴더 열기와 폴더 검색은 Chrome·Edge·Whale 같은 크로미움 계열 브라우저에서 사용할 수 있습니다.'); return; }
  let dir;
  try { dir = await window.showDirectoryPicker({ id: 'lulu-folder', mode: 'read' }); } catch { return; }
  app.folder = dir; app.folderPerm = 'granted';
  settings.sidebar = true; settings.sidebarTab = 'files'; saveSettings();
  emit('folder'); emit('layout'); persistSoon();
}
export async function regrantFolder() {
  if (!app.folder) return false;
  const ok = await ensurePerm(app.folder, 'read');
  app.folderPerm = ok ? 'granted' : 'prompt';
  emit('folder');
  return ok;
}
export function closeFolder() { app.folder = null; emit('folder'); persistSoon(); }

export const TEXT_EXT = new RegExp('\\.(' + CODE_EXTS.join('|') + ')$', 'i');
export const isTextName = (n) => TEXT_EXT.test(n) || (!n.includes('.') && !n.startsWith('.'));
const SKIP_DIRS = new Set(['node_modules', '.git', '.svn', '__pycache__', '.Trash', '$RECYCLE.BIN', 'System Volume Information']);

export async function listDir(dir, { all = false } = {}) {
  const dirs = [], files = [];
  for await (const [name, hd] of dir.entries()) {
    if (name.startsWith('.')) continue;
    if (hd.kind === 'directory') { if (!SKIP_DIRS.has(name)) dirs.push(hd); }
    else if (all || isTextName(name)) files.push(hd);
  }
  const cmp = (a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true });
  return { dirs: dirs.sort(cmp), files: files.sort(cmp) };
}

// 문서 파일(찾기·일괄 바꾸기 기본 대상)
export const DOC_EXT = /\.(txt|text|md|markdown|mdown|mkd|html?|xhtml)$/i;
export const isDocName = (n) => DOC_EXT.test(n) || (!n.includes('.') && !n.startsWith('.'));
export async function* walkTextFiles(dir, { recursive = true, prefix = '', includeCode = true } = {}) {
  const { dirs, files } = await listDir(dir);
  for (const f of files) if (includeCode || isDocName(f.name)) yield { handle: f, path: prefix + f.name, dir };
  if (recursive) for (const d of dirs) yield* walkTextFiles(d, { recursive, prefix: prefix + d.name + '/', includeCode });
}

// ---------- 복구 저장(세션) ----------
let removedIds = new Set();
export function sessionMeta() {
  return {
    v: 1,
    tabs: app.docs.map(d => {
      const st = stateOf(d);
      const p = panesOf(d)[0];
      return {
        id: d.id, name: d.name, handle: toStorable(d.handle), path: d.path, encoding: d.encoding, bom: d.bom, eol: d.eol,
        saved: d.saved, lastModified: d.lastModified, dirty: d.dirty, untitled: d.untitled, lang: d.lang, preview: d.preview,
        customName: !!d.customName, baseName: d.baseName || null, tabColor: d.tabColor === undefined ? undefined : d.tabColor,
        cursor: st.selection.main.head, scrollTop: p ? p.view.scrollDOM.scrollTop : d.scrollTop,
        bookmarks: listBookmarks(st).map(b => ({ line: b.line, name: b.name })), forcedEnc: d.forcedEnc || null
      };
    }),
    panes: app.panes.map(p => p.docId),
    focused: app.focused, split: app.split, ratio: app.ratio,
    folder: app.folder, untitledCounter: app.untitledCounter, t: Date.now()
  };
}

let persisting = false, persistAgain = false;
export async function persistNow() {
  if (app.restoring) return;
  if (persisting) { persistAgain = true; return; }
  persisting = true;
  try {
    const entries = [];
    for (const d of app.docs) {
      if (d.persistedVersion !== d.version) { entries.push(['doc:' + d.id, getText(d)]); d.persistedVersion = d.version; }
    }
    entries.push(['session', sessionMeta()]);
    await idb.setMany(entries);
    app.lastPersistOk = true;
  } catch (e) {
    if (app.lastPersistOk !== false) toast('복구 데이터를 저장하지 못했습니다: ' + e.message, { kind: 'error' });
    app.lastPersistOk = false;
    for (const d of app.docs) d.persistedVersion = 0;
  } finally {
    persisting = false;
    if (persistAgain) { persistAgain = false; persistSoon(); }
  }
}
export const persistSoon = debounce(persistNow, 600);

export async function restoreSession() {
  let s;
  try { s = await idb.get('session'); } catch { return false; }
  if (!s || !s.tabs || !s.tabs.length) {
    if (s && s.folder) { app.folder = s.folder; app.folderPerm = 'unknown'; }
    return false;
  }
  app.restoring = true;
  let recovered = 0;
  for (const t of s.tabs) {
    if (!settings.restoreLast && !t.dirty) continue;
    let text = null;
    try { text = await idb.get('doc:' + t.id); } catch {}
    if (text == null) continue;
    const doc = createDoc({ ...t, handle: fromStorable(t.handle), text, savedText: t.dirty ? null : text, scrollTop: t.scrollTop });
    doc.persistedVersion = doc.version;
    doc.forcedEnc = t.forcedEnc || null;
    await restoreAssets(doc);
    await restoreNotion(doc);
    if (t.dirty) recovered++;
    app.docs.push(doc);
  }
  app.untitledCounter = s.untitledCounter || app.docs.length + 1;
  app.ratio = s.ratio || 0.5;
  if (s.folder) { app.folder = s.folder; app.folderPerm = 'unknown'; }
  app.restoring = false;
  if (!app.docs.length) return false;
  if (s.split) setSplit(s.split);
  (s.panes || []).forEach((id, i) => { const d = docById(id); if (app.panes[i] && d) showDoc(app.panes[i], d); });
  for (const p of app.panes) if (!p.docId) showDoc(p, app.docs[0]);
  app.focused = Math.min(s.focused || 0, app.panes.length - 1);
  emit('tabs'); emit('active'); emit('status');
  if (recovered) toast(`저장하지 않았던 ${recovered}개 문서의 내용을 복구했습니다`, { kind: 'ok', ms: 4000 });
  // 기존 문서 키 정리
  idb.keys().then(keys => { const live = new Set(app.docs.map(d => 'doc:' + d.id)); keys.filter(k => String(k).startsWith('doc:') && !live.has(k)).forEach(k => idb.del(k)); const liveA = new Set(app.docs.map(d => 'assets:' + d.id)); keys.filter(k => String(k).startsWith('assets:') && !liveA.has(k)).forEach(k => idb.del(k)); const liveN = new Set(app.docs.map(d => 'notion:' + d.id)); keys.filter(k => String(k).startsWith('notion:') && !liveN.has(k)).forEach(k => idb.del(k)); }).catch(() => {});
  setTimeout(checkPermissionsAfterRestore, 50);
  return true;
}

async function checkPermissionsAfterRestore() {
  for (const d of app.docs) {
    if (!d.handle) continue;
    try { d.perm = await d.handle.queryPermission({ mode: 'read' }); } catch { d.perm = 'denied'; }
    if (d.perm === 'granted') await checkExternal(d);
  }
  if (app.folder && app.folderPerm === 'unknown') {
    try { app.folderPerm = await app.folder.queryPermission({ mode: 'read' }); } catch { app.folderPerm = 'prompt'; }
    emit('folder');
  }
  emit('notices');
}

export async function grantDoc(doc) {
  const ok = await ensurePerm(doc.handle, 'readwrite');
  doc.perm = ok ? 'granted' : 'prompt';
  if (ok) await checkExternal(doc, true);
  emit('notices');
  return ok;
}

// ---------- 외부 변경 감지 ----------
export async function checkExternal(doc, force = false) {
  if (!doc.handle || doc.checking || doc.perm !== 'granted') return;
  doc.checking = true;
  try {
    const f = await doc.handle.getFile();
    if (doc.missing) { doc.missing = false; emit('notices'); }
    if (f.lastModified !== doc.lastModified && (force || doc.externalSeen !== f.lastModified)) {
      doc.externalSeen = f.lastModified;
      if (!doc.dirty && settings.autoReloadClean) {
        const data = await readDocData(f, doc.forcedEnc);
        if (data && data.text === getText(doc)) { doc.lastModified = data.lastModified; persistSoon(); }
        else if (data) { applyDiskData(doc, data); toast(`‘${doc.name}’이 다른 프로그램에서 바뀌어 다시 불러왔습니다. 실행 취소로 되돌릴 수 있습니다.`, { ms: 5000 }); }
      } else { doc.external = { lastModified: f.lastModified }; emit('notices'); }
    }
  } catch (e) {
    if (e && e.name === 'NotFoundError' && !doc.missing) { doc.missing = true; emit('notices'); }
  } finally { doc.checking = false; }
}
export function keepMine(doc) { if (doc.external) doc.lastModified = doc.external.lastModified; doc.external = null; emit('notices'); persistSoon(); }

export function startWatching() {
  const tick = () => { for (const d of app.docs) checkExternal(d); };
  setInterval(() => { if (!document.hidden) tick(); }, 2500);
  window.addEventListener('focus', tick);
}
