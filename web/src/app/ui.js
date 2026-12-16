import { textStats } from '../engine/texttools.js';
import { encodingLabel, ENCODINGS } from '../engine/encoding.js';
import { getColumnMode } from './cmext.js';
import {
  app, on, emit, activeDoc, activeView, focusedPane, otherPane, docById, getText,
  newUntitled, openFilesDialog, openFolderDialog, closeDoc, closeOthers, activateDoc, moveDoc, setSplit, showDoc,
  openHandle, openFileObject, getRecent, clearRecent, openRecent, saveDoc,
  reloadFromDisk, openDiskCopyBeside, keepMine, grantDoc, persistSoon, persistNow
} from './core.js';
import { commands, runCommand, setSetting, setEol, keyMap, keysOf, registerCommand, rebuildKeyMap, setLang } from './commands.js';
import { buildFindUI, popup } from './find.js';
import { settings, saveSettings, PRIORITY_TOOLS } from './store.js';
import { imageFilesOf, insertImages } from './tools/assets.js';
import { WIDTH_MODES, LINE_CHARS, fitPanesSoon, allThemes, chooseTheme, currentTheme, watchSystemTheme } from './appearance.js';
import { side, renderSidebar, renderToc, renderBookmarks, resetTree } from './sidebar.js';
import { openSettings } from './settings.js';
import { h, debounce, toast, fmtNum, keyLabel, isMac, hasFSA } from './util.js';
import { icon } from './icons.js';
import { native, NativeHandle } from './native.js';
import { LANGS, TOKEN_KINDS, kindsFor, LANG_INFO } from './syntax.js';
import { installPreview } from './preview.js';
import { decideKind, KIND_LABEL } from './export/pipeline.js';
import { hwpxStyleSummary } from './hwpxstyles.js';
import { renameDoc, tabColorOf, setTabColor, TAB_COLORS } from './core.js';
import { pasteLabel } from './tools/pasterules.js';
import { M as MCstate, recLabel } from './tools/macro.js';
const MC_rec = () => MCstate.rec, MC_label = () => recLabel();
import { printColorPicker, captionPicker } from './preview.js';
const pptxSummaryText = () => `${settings.pptxUseCustom ? '내 템플릿' : '루루 기본'} · ${settings.pptxSplit === 'h1' ? '# 마다' : '## 마다'}`;
import { lintLabel } from './tools/lint.js';
import { isCapApp } from './capapp.js';
import { buildSymbolBar, toggleSymbolBar } from './symbols.js';

const VERSION = '0.19.0';
const el = {};
const cmdKey = (c) => (c.display) || keysOf(c)[0] || '';

// ================= 메뉴 =================
const MENUS = [
  ['파일', ['new', 'meetingNew', 'open', 'openFolder', 'importDoc', { recent: true }, '-', 'save', 'saveAs', 'saveAll', '-', 'reload', 'backups', '-', { heading: '백업 폴더(구글 드라이브)' }, 'syncSetup', 'syncNow', 'syncRestore', '-', { heading: '노션' }, 'notionImport', 'notionPush', 'notionPull', 'notionSetup', '-', 'copyDocs', 'mailMode', 'exportHwpx', 'hwpxStyles', 'exportDocx', 'docxSettings', 'exportPptx', 'pptxSettings', 'present', 'pdfDoc', 'mergePdf', 'mergeTxt', 'printDoc', '-', 'worksets', 'saveWorkset', 'phone', '-', 'close', 'closeOthers']],
  ['편집', ['undo', 'redo', '-', 'cut', 'copy', 'paste', 'deleteSel', 'selToNew', '-', { heading: '글자 색 (미리보기·PDF·HWPX·메일에 반영)' }, 'mark-파랑', 'mark-빨강', 'mark-초록', 'mark-형광', 'mark-밑줄', 'mark-주황', 'mark-보라', 'mark-회색', 'markClear', '-', { heading: '줄' }, 'dupLine', 'delLine', 'lineUp', 'lineDown', 'indent', 'outdent', '-', { heading: '문단 (빈 줄로 구분)' }, 'paraUp', 'paraDown', 'paraDup', 'paraJoin']],
  ['검색', ['find', 'replace', 'findNext', 'findPrev', '-', 'findInFiles', 'findAll', 'results', '-', 'gotoLine', '-', { heading: '책갈피' }, 'bmToggle', 'bmNamed', 'bmNext', 'bmPrev', 'bmList', 'bmClear', '-', 'undoBatch']],
  ['넣기', [{ heading: '날짜·시각' }, 'insertToday', 'insertNow', 'insertTodayNow', 'addWeekday', 'weekdayAll', 'dateDialog', '-', { heading: '계산' }, 'calcSel', 'calcDialog', '-', { heading: '문단기호·회의록' }, 'paraSym', 'paraSymSettings', 'meetingPanel', 'meetingCapture', 'meetingTag', 'meetingSummary', 'meetingEnd', 'meetingSide', '-', { heading: '그림·표·인용' }, 'insertImage', 'tableEdit', 'citeInsert', 'citeLibrary', 'citeBake', '-', { heading: '메일머지' }, 'mailMerge', 'mergeField', '-', { heading: '틀·글 조각' }, 'newFromTemplate', 'snippet', 'saveTemplate', 'manageTemplates']],
  ['선택', ['selWord', 'selSentence', 'selLine', 'selPara', 'selAll', 'selExpand', '-', 'columnMode', 'nextOccur', 'cursorAbove', 'cursorBelow']],
  ['도구', [{ heading: '매크로' }, 'macroRecord', 'macroPlay', 'macroPlayN', 'macroManage', '-', { heading: '다듬기·검사' }, 'aiPolish', 'lintToggle', 'lintList', 'replaceList', 'variants', 'compare', '-', { heading: '보고서 번호·참고문헌·표' }, 'renumber', 'toReport', 'toHeadings', 'refs', 'tableCalc', 'tableCheckAll', 'numberingHelp', '-', { heading: '규칙·지시문 관리' }, 'pasteRules', 'lintRules', 'aiPrompts', '-', { heading: '글 정리 (선택한 줄, 선택이 없으면 문서 전체)' }, 'mdStrip', 'removeEmpty', 'joinAll', 'quoteStraight', 'quoteCurly', '-', { heading: '클립보드' }, 'copyAll', 'pasteReplace', 'pasteAppend', '-', { heading: '줄 (선택한 줄, 선택이 없으면 문서 전체)' }, 'sortAsc', 'sortDesc', 'unique', 'collapseBlank', '-', { heading: '공백·줄바꿈' }, 'trimTrailing', 'trimBoth', 'collapseSpaces', 'tabsToSpaces', 'spacesToTabs', 'joinLines', 'unwrap', '-', 'stats', '-', { heading: '표' }, 'tableFormat', 'tableFromTabs', 'tablePaste', '-', { heading: '줄바꿈 형식' }, 'eolLF', 'eolCRLF', 'eolCR', '-', { heading: '저장 인코딩' }, 'enc-utf-8', 'enc-utf-8-bom', 'enc-utf-16le', 'enc-utf-16be', 'enc-euc-kr', { heading: '인코딩 지정해 다시 읽기' }, 'reopen-utf-8', 'reopen-euc-kr', 'reopen-utf-16le', 'reopen-utf-16be']],
  ['보기', ['present', 'presentHere', '-', 'toolbar', 'sidebar', 'sideDocs', 'sideFiles', 'sideToc', 'bmList', 'statusBar', 'results', '-', 'splitH', 'splitV', 'unsplit', '-', 'focusMode', 'focusTabs', 'widthCycle', 'fontMode', 'symbolBar', 'dictate', '-', { heading: '미리보기·문서 형식' }, 'preview', 'previewOnly', 'lang-text', 'lang-markdown', 'lang-html', 'synAll', 'looseHeading', '-', 'wrap', 'lineNumbers', 'activeLine', 'whitespace', 'eolMarks', 'indentGuides', 'mdMode', '-', 'zoomIn', 'zoomOut', 'zoomReset', 'pvZoomIn', 'pvZoomOut', 'pvZoomReset', '-', { heading: '테마' }, 'themeLight', 'themeDark', 'themeSystem', 'themePicker']],
  ['설정', ['prefs', 'themePicker', 'favorites', 'clearHistory', '-', 'shortcuts', 'help']]
];

let recentCache = [];
async function loadRecent() { recentCache = await getRecent(); side.recent = recentCache; renderWelcome(); if (settings.sidebarTab === 'files') renderSidebar(); }

let openMenu = null;
function closeMenus() {
  document.querySelectorAll('.menu-drop').forEach(m => m.remove());
  document.querySelectorAll('.menu-btn[aria-expanded="true"]').forEach(b => b.setAttribute('aria-expanded', 'false'));
  openMenu = null;
}
function menuItems(list) {
  const out = [];
  for (const it of list) {
    if (it === '-') { out.push(h('div.menu-sep', { role: 'separator' })); continue; }
    if (it.heading) { out.push(h('div.menu-heading', it.heading)); continue; }
    if (it.recent) {
      out.push(h('div.menu-heading', '최근 파일'));
      if (!recentCache.length) out.push(h('div.menu-empty', '최근 연 파일이 없습니다'));
      for (const r of recentCache.slice(0, 10)) out.push(h('button.menu-item', { type: 'button', role: 'menuitem', title: r.path || r.name, onclick: () => { closeMenus(); openRecent(r); } }, h('span.check'), h('span.label', r.path || r.name), h('span.key')));
      if (recentCache.length) out.push(h('button.menu-item.subtle', { type: 'button', role: 'menuitem', onclick: () => { closeMenus(); clearRecent(); } }, h('span.check'), h('span.label', '최근 파일 목록 지우기'), h('span.key')));
      continue;
    }
    const c = commands[it];
    if (!c) continue;
    const disabled = c.enabled && !c.enabled();
    const checked = c.checked ? !!c.checked() : null;
    out.push(h('button.menu-item', {
      type: 'button', role: checked === null ? 'menuitem' : 'menuitemcheckbox', 'aria-checked': checked === null ? null : String(checked), disabled,
      onclick: () => { closeMenus(); runCommand(it); }
    }, h('span.check', checked ? icon('check', 14) : ''), h('span.label', c.label), h('span.key', keyLabel(cmdKey(c)))));
  }
  return out;
}
function showMenu(i, btn, focusFirst = false) {
  closeMenus();
  openMenu = i;
  btn.setAttribute('aria-expanded', 'true');
  const drop = h('div.menu-drop', { role: 'menu', 'aria-label': MENUS[i][0] }, menuItems(MENUS[i][1]));
  drop.addEventListener('mousedown', (e) => e.preventDefault());
  const r = btn.getBoundingClientRect();
  drop.style.left = Math.min(r.left, innerWidth - 340) + 'px';
  drop.style.top = (r.bottom + 2) + 'px';
  document.body.append(drop);
  drop.addEventListener('keydown', (e) => {
    const items = [...drop.querySelectorAll('.menu-item:not([disabled])')];
    const idx = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); (items[idx + 1] || items[0]).focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); (items[idx - 1] || items[items.length - 1]).focus(); }
    else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); const n = (i + (e.key === 'ArrowRight' ? 1 : -1) + MENUS.length) % MENUS.length; showMenu(n, el.menuBtns[n], true); }
    else if (e.key === 'Escape') { e.preventDefault(); closeMenus(); btn.focus(); }
  });
  if (focusFirst) { const f = drop.querySelector('.menu-item:not([disabled])'); if (f) f.focus(); }
}
function themeQuickMenu(anchor) {
  const cur = currentTheme().id;
  const list = allThemes();
  const fav = list.filter(t => settings.favThemes.includes(t.id));
  const item = (t) => h('button.pop-item.theme-item', { type: 'button', onclick: () => { m.remove(); chooseTheme(t.id); renderMenubarTheme(); } },
    h('span.swatch', { style: { background: t.tokens.editorBg, color: t.tokens.text, borderColor: t.tokens.border } }, h('i', { style: { background: t.tokens.accent } })),
    h('span', t.name), t.id === cur ? icon('check', 14) : null);
  const m = h('div.pop-menu.theme-menu', { role: 'menu' },
    fav.length ? [h('div.pop-head', '즐겨찾는 테마'), fav.map(item), h('div.menu-sep')] : null,
    h('div.pop-head', '라이트'), list.filter(t => t.cat === 'light').map(item),
    h('div.pop-head', '다크'), list.filter(t => t.cat === 'dark').map(item),
    h('div.pop-head', '특수'), list.filter(t => t.cat === 'special').map(item),
    list.some(t => t.cat === 'custom') ? [h('div.pop-head', '사용자 정의'), list.filter(t => t.cat === 'custom').map(item)] : null,
    h('div.menu-sep'),
    h('button.pop-item', { type: 'button', onclick: () => { m.remove(); openSettings('appearance'); } }, '모든 테마와 사용자 정의…'));
  popup(m, anchor);
}
function renderMenubarTheme() {
  if (!el.themeBtn) return;
  const t = currentTheme();
  el.themeBtn.replaceChildren(h('span.swatch', { style: { background: t.tokens.editorBg, borderColor: t.tokens.border } }, h('i', { style: { background: t.tokens.accent } })), h('span', t.name), icon('chevronDown', 12));
  el.themeBtn.title = '컬러 테마: ' + t.name + (settings.themeMode === 'system' ? ' (시스템 설정에 따라 자동)' : '');
}
function buildMenubar() {
  el.menuBtns = MENUS.map(([name], i) => {
    const b = h('button.menu-btn', { type: 'button', 'aria-haspopup': 'true', 'aria-expanded': 'false' }, name);
    b.addEventListener('mousedown', (e) => { e.preventDefault(); if (openMenu === i) closeMenus(); else showMenu(i, b); });
    b.addEventListener('mouseenter', () => { if (openMenu !== null && openMenu !== i) showMenu(i, b); });
    b.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') { e.preventDefault(); showMenu(i, b, true); } });
    return b;
  });
  document.addEventListener('mousedown', (e) => { if (openMenu !== null && !e.target.closest('.menu-drop') && !e.target.closest('.menu-btn')) closeMenus(); });
  window.addEventListener('blur', closeMenus);
  el.themeBtn = h('button.theme-btn', { type: 'button', onclick: (e) => themeQuickMenu(e.currentTarget) });
  renderMenubarTheme();
  return h('header.menubar', h('div.brand', { title: '루루에디터 v' + VERSION }, '루루'), h('nav.menus', { 'aria-label': '메뉴' }, el.menuBtns), h('span.spacer'), el.themeBtn);
}

// ================= 탭 =================
let dragId = null;
// 탭 이름·색 바꾸기 작은 창
function tabEditPopover(d, anchor) {
  document.querySelectorAll('.tab-edit').forEach(x => x.remove());
  const stemOf = (n) => d.untitled ? n : n.replace(/\.[^.]+$/, '');
  const inp = h('input.field', { type: 'text', value: d.untitled && !d.customName ? '' : stemOf(d.name), placeholder: d.untitled ? stemOf(d.name) + ' (첫 줄로 자동)' : '파일 이름', 'aria-label': '탭 이름', maxlength: 80 });
  let color = tabColorOf(d);
  const dots = h('div.tab-colors', { role: 'radiogroup', 'aria-label': '탭 색' }, [null, ...Object.keys(TAB_COLORS)].map(c => h('button.tab-dot' + (c === color ? '.on' : ''), {
    type: 'button', role: 'radio', 'aria-checked': String(c === color), title: c ? { red: '빨강', orange: '주황', yellow: '노랑', green: '초록', teal: '청록', blue: '파랑', purple: '보라', gray: '회색' }[c] : '색 없음',
    style: c ? { background: TAB_COLORS[c] } : null, onclick: () => { color = c; dots.querySelectorAll('.tab-dot').forEach(b => { const on = b === dots.children[[null, ...Object.keys(TAB_COLORS)].indexOf(c)]; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); }); }
  }, c ? null : '∅')));
  const apply = async () => { m.remove(); if (color !== tabColorOf(d)) setTabColor(d, color); const v = inp.value.trim(); if (d.untitled ? (v || d.customName) && v !== d.name : v && v !== stemOf(d.name)) await renameDoc(d, v); };
  const m = h('div.pop-menu.popover.tab-edit', { role: 'dialog', 'aria-label': '탭 이름과 색' },
    h('div.pop-head', '탭 이름'),
    inp,
    d.untitled ? h('p.pop-note', '비워 두면 첫 줄(20자까지)이 이름이 됩니다.') : h('p.pop-note', '저장된 파일의 이름도 함께 바뀝니다.'),
    h('div.pop-head', '탭 색'), dots,
    h('div.tab-edit-btns', h('button.btn.small', { type: 'button', onclick: () => m.remove() }, '취소'), h('button.btn.small.primary', { type: 'button', onclick: apply }, '확인')));
  inp.addEventListener('keydown', (e) => { if (e.isComposing) return; if (e.key === 'Enter') { e.preventDefault(); apply(); } if (e.key === 'Escape') { e.preventDefault(); m.remove(); } });
  popup(m, anchor);
  setTimeout(() => { inp.focus(); inp.select(); }, 30);
}

function renderTabs() {
  const act = activeDoc();
  const other = app.panes.length > 1 ? docById(otherPane(focusedPane()).docId) : null;
  const tabs = app.docs.map((d, i) => {
    const col = tabColorOf(d);
    const t = h('div.tab' + (d === act ? '.active' : '') + (d === other && d !== act ? '.other' : '') + (d.dirty ? '.dirty' : ''), {
      role: 'tab', 'aria-selected': String(d === act), draggable: true, tabindex: d === act ? 0 : -1,
      'data-color': col || null, style: col ? { '--tab-tint': TAB_COLORS[col] } : null,
      title: (d.path || d.name) + (d.dirty ? ' — 저장하지 않음' : '') + (d.untitled ? ' (아직 파일로 저장하지 않음)' : '')
    },
      h('span.tab-name', d.name),
      h('button.tab-x', { type: 'button', title: d.dirty ? '저장하지 않음 — 닫기' : '닫기 (' + keyLabel('Alt-KeyW') + ')', 'aria-label': d.name + (d.dirty ? ' (수정됨)' : '') + ' 닫기', onclick: (e) => { e.stopPropagation(); closeDoc(d); } }, icon('x', 13)));
    let wasActive = false;
    t.addEventListener('mousedown', (e) => { wasActive = d === activeDoc(); if (e.button === 0 && !e.target.closest('.tab-x')) activateDoc(d); });
    // 이름·색 바꾸기: 두 번 누르기, 또는 터치 화면에서 이미 고른 탭을 한 번 더 누르기
    t.addEventListener('dblclick', (e) => { if (!e.target.closest('.tab-x')) { e.preventDefault(); tabEditPopover(d, t); } });
    t.addEventListener('click', (e) => { if (wasActive && !e.target.closest('.tab-x') && matchMedia('(pointer: coarse)').matches) tabEditPopover(d, t); });
    t.addEventListener('auxclick', (e) => { if (e.button === 1) { e.preventDefault(); closeDoc(d); } });
    t.addEventListener('contextmenu', (e) => { e.preventDefault(); tabMenu(d, t); });
    t.addEventListener('keydown', (e) => { if (e.key === 'Enter') activateDoc(d); if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { const n = app.docs[i + (e.key === 'ArrowRight' ? 1 : -1)]; if (n) { activateDoc(n, { focus: false }); setTimeout(() => el.tabs.querySelector('.tab.active')?.focus(), 30); } } });
    t.addEventListener('dragstart', (e) => { dragId = d.id; e.dataTransfer.setData('text/plain', d.name); e.dataTransfer.effectAllowed = 'move'; t.classList.add('dragging'); });
    t.addEventListener('dragend', () => { dragId = null; t.classList.remove('dragging'); document.querySelectorAll('.tab.drop-before,.tab.drop-after').forEach(x => x.classList.remove('drop-before', 'drop-after')); });
    t.addEventListener('dragover', (e) => { if (!dragId) return; e.preventDefault(); const r = t.getBoundingClientRect(); const after = e.clientX > r.left + r.width / 2; t.classList.toggle('drop-after', after); t.classList.toggle('drop-before', !after); });
    t.addEventListener('dragleave', () => t.classList.remove('drop-before', 'drop-after'));
    t.addEventListener('drop', (e) => { if (!dragId) return; e.preventDefault(); e.stopPropagation(); const r = t.getBoundingClientRect(); const after = e.clientX > r.left + r.width / 2; const from = app.docs.findIndex(x => x.id === dragId); let to = i + (after ? 1 : 0); if (from < to) to--; moveDoc(dragId, to); });
    return t;
  });
  el.tabs.replaceChildren(...tabs);
  el.welcome.hidden = app.docs.length > 0;
  const a = el.tabs.querySelector('.tab.active');
  if (a) { const tb = el.tabs; const l = a.offsetLeft, r = l + a.offsetWidth; if (l < tb.scrollLeft) tb.scrollLeft = l - 8; else if (r > tb.scrollLeft + tb.clientWidth) tb.scrollLeft = r - tb.clientWidth + 8; }
  el.tabList.hidden = app.docs.length < 2;
  updateTitle();
}
function tabMenu(d, anchor) {
  const item = (label, fn) => h('button.pop-item', { type: 'button', onclick: () => { m.remove(); fn(); } }, label);
  const m = h('div.pop-menu', { role: 'menu' },
    item('이름·색 바꾸기…', () => tabEditPopover(d, anchor)),
    h('div.menu-sep'),
    item('닫기', () => closeDoc(d)),
    item('다른 탭 모두 닫기', () => closeOthers(d)),
    item('오른쪽 탭 모두 닫기', async () => { const i = app.docs.indexOf(d); for (const x of app.docs.slice(i + 1)) if (!(await closeDoc(x))) break; }),
    h('div.menu-sep'),
    item('반대쪽 창에 열기', () => { if (!app.split) setSplit('h'); showDoc(otherPane(focusedPane()), d); emit('tabs'); }),
    d.handle ? item('디스크에서 다시 불러오기', () => { activateDoc(d); runCommand('reload'); }) : null,
    item('이름 복사', async () => { try { await navigator.clipboard.writeText(d.path || d.name); toast('파일 이름을 복사했습니다'); } catch {} }));
  popup(m, anchor);
}
function tabListMenu(anchor) {
  const act = activeDoc();
  const m = h('div.pop-menu', { role: 'menu' }, h('div.pop-head', `열린 문서 ${app.docs.length}개`),
    app.docs.map(d => h('button.pop-item' + (d === act ? '.on' : ''), { type: 'button', title: d.path || d.name, onclick: () => { m.remove(); activateDoc(d); } }, (d.dirty ? '● ' : '') + d.name)));
  popup(m, anchor);
}
function updateTitle() {
  const d = activeDoc();
  document.title = d ? `${d.dirty ? '● ' : ''}${d.name} — 루루에디터` : '루루에디터 — 한국어 문서용 텍스트·마크다운 편집기';
}

// ================= 도구 막대 =================
const TOOLS = {
  new: { icon: 'filePlus', label: '새 문서', cmd: 'new' },
  open: { icon: 'folderOpen', label: '열기', cmd: 'open' },
  save: { icon: 'save', label: '저장', cmd: 'save' },
  saveAll: { icon: 'saveAll', label: '모두 저장', cmd: 'saveAll' },
  undo: { icon: 'undo', label: '실행 취소', cmd: 'undo' },
  redo: { icon: 'redo', label: '다시 실행', cmd: 'redo' },
  eolMenu: { icon: 'newline', label: '줄바꿈', pop: (a) => eolPopover(a), text: true, tip: '줄바꿈 형식·자동 줄바꿈·줄바꿈 정리' },
  viewMenu: { icon: 'sliders', label: '보기', pop: (a) => viewPopover(a), text: true, tip: '편집 너비·글꼴·행간·표시 설정' },
  preview: { icon: 'eye', label: '미리보기', cmd: 'preview', text: true, toggle: () => !!(activeDoc() && activeDoc().preview), tip: '마크다운·HTML 미리보기' },
  synMenu: { icon: 'palette', label: '태그 강조', pop: (a) => synPopover(a), text: true, tip: '태그 종류별 강조 켜기·끄기' },
  dictate: { icon: 'mic', label: '받아쓰기', cmd: 'dictate', text: true, toggle: () => window.__lulu_dictState === 'listening' || window.__lulu_dictState === 'loading', tip: '말하면 글자로 받아 적기 (Alt+D) — 말을 멈출 때마다 한 문장씩' },
  markColor: { icon: 'textColor', label: '글자 색', cmd: 'markMenu', text: true, tip: '고른 글에 색·형광펜·밑줄 (Ctrl+Alt+1~5)' },
  mailCopy: { icon: 'mail', label: '메일 복사', cmd: 'mailMode', text: true, tip: '메일 쓰기 창에 서식 그대로 붙여 넣을 수 있게 복사 (Ctrl+Alt+M)' },
  export: { icon: 'files', label: '내보내기', pop: (a) => exportPopover(a), text: true, tip: '구글독스용 복사·한글(HWPX)·워드(DOCX)' },
  selAllT: { icon: 'textSelect', label: '전체 선택', cmd: 'selAll', text: true, tip: '문서 전체 선택' },
  copyAll: { icon: 'copy', label: '전체 복사', cmd: 'copyAll', text: true, tip: '문서 전체를 복사(선택은 그대로)' },
  pasteReplace: { icon: 'clipboardPaste', label: '바꿔 붙이기', cmd: 'pasteReplace', text: true, tip: '지금 내용을 모두 지우고 클립보드 내용으로 바꾸기 — Ctrl+Z로 되돌릴 수 있음' },
  pasteAppend: { icon: 'arrowDownLine', label: '끝에 붙이기', cmd: 'pasteAppend', text: true, tip: '문서 맨 끝 다음 줄에 클립보드 내용 붙이기' },
  joinAll: { icon: 'paragraph', label: '한 문단', cmd: 'joinAll', text: true, tip: '줄바꿈·빈 줄을 모두 없애고 한 문단으로 잇기 — 선택한 줄, 없으면 문서 전체' },
  mdStrip: { icon: 'eraser', label: 'MD 지우기', cmd: 'mdStrip', text: true, tip: '마크다운 기호(# ** ` > | 링크 등)를 지우고 빈 줄까지 없애기 (Alt+Shift+X) — 선택한 줄, 없으면 문서 전체' },
  blankDel: { icon: 'foldV', label: '빈 줄', cmd: 'removeEmpty', text: true, tip: '빈 줄 지우기 (Alt+Shift+E) — 선택한 줄, 없으면 문서 전체' },
  quoteStraight: { icon: 'quoteStraight', label: '곧은 따옴표', cmd: 'quoteStraight', text: true, tip: '굽은 따옴표(“ ” ‘ ’)를 모두 곧은 따옴표(" \')로 — 선택한 줄, 없으면 문서 전체' },
  quoteCurly: { icon: 'quoteCurly', label: '굽은 따옴표', cmd: 'quoteCurly', text: true, tip: '곧은 따옴표(" \')를 모두 굽은 따옴표(“ ” ‘ ’)로 — 마크다운의 코드 부분은 그대로' },
  symbols: { icon: 'omega', label: '기호', cmd: 'symbolBar', text: true, toggle: () => !!settings.symbolBar, tip: '자주 쓰는 특수 기호 펼치기·접기' },
  wrap: { icon: 'wrap', label: '자동 줄바꿈', cmd: 'wrap', toggle: () => settings.wrap },
  whitespace: { icon: 'pilcrow', label: '공백 표시', cmd: 'whitespace', toggle: () => settings.showWhitespace },
  gotoLine: { icon: 'hash', label: '줄 이동', cmd: 'gotoLine' },
  stats: { icon: 'info', label: '통계', cmd: 'stats' },
  sidebar: { icon: 'sidebar', label: '사이드바', cmd: 'sidebar', toggle: () => settings.sidebar },
  splitH: { icon: 'split', label: '화면 나누기', cmd: 'splitToggle', toggle: () => !!app.split },
  find: { icon: 'search', label: '찾기', cmd: 'find', text: true, right: true },
  replace: { icon: 'replace', label: '바꾸기', cmd: 'replace', text: true, right: true },
  focusMode: { icon: 'focus', label: '집중 모드', cmd: 'focusMode', text: true, right: true, toggle: () => document.body.classList.contains('focus-mode') }
};
export { TOOLS };
const GROUP = { new: 1, open: 1, save: 1, saveAll: 1, undo: 2, redo: 2, selAllT: 2, copyAll: 2, pasteReplace: 2, pasteAppend: 2, mdStrip: 3, blankDel: 3, joinAll: 3, quoteStraight: 3, quoteCurly: 3, eolMenu: 3, symbols: 3, markColor: 3, synMenu: 3, preview: 4, mailCopy: 4, export: 4, dictate: 4, find: 5, replace: 5, stats: 5, viewMenu: 6, wrap: 6, whitespace: 6, gotoLine: 6, sidebar: 6, splitH: 6, focusMode: 6 };
registerCommand('splitToggle', '화면 나누기 켜기/끄기', () => setSplit(app.split ? null : 'h'));
export function renderToolbar() {
  if (!el.toolbar) return;
  const left = [], right = [];
  let lastGroupL = null, lastGroupR = null;
  for (const id of settings.toolbarOrder) {
    if (isCapApp && id === 'dictate') continue; // 앱에서는 받아쓰기 대신 키보드 음성 입력
    const t = TOOLS[id];
    if (!t || settings.toolbarHidden.includes(id)) continue;
    const c = t.cmd && commands[t.cmd];
    const key = c ? cmdKey(c) : '';
    const tipText = (t.tip || t.label) + (key ? ` (${keyLabel(key)})` : '');
    const prio = PRIORITY_TOOLS.includes(id);
    const showText = settings.toolbarLabels === 'both' || (settings.toolbarLabels === 'auto' && prio);
    const pressed = t.toggle ? String(!!t.toggle()) : null;
    const b = h('button.tool' + (showText ? '.with-text' : '') + (prio ? '.prio' : ''), {
      type: 'button', title: tipText, 'aria-label': t.label, 'aria-pressed': pressed, 'data-tool': id,
      disabled: c && c.enabled ? !c.enabled() : false,
      onclick: (e) => { if (t.pop) t.pop(e.currentTarget); else runCommand(t.cmd); setTimeout(renderToolbar, 0); }
    }, icon(t.icon, 16), h('span', t.label), t.pop ? icon('chevronDown', 11, 'caret') : null);
    b.addEventListener('mousedown', (e) => { if (!t.pop) e.preventDefault(); });
    const target = left;
    const g = GROUP[id];
    if (lastGroupL !== null && lastGroupL !== g) target.push(h('span.tool-sep')); lastGroupL = g;
    target.push(b);
  }
  el.toolbar.replaceChildren(h('div.tool-group', left), h('span.spacer'), h('div.tool-group', right));
  fitToolbar();
}
// 화면이 좁아 도구 막대가 넘치면 덜 쓰는 단추부터 글자를 숨기고 아이콘만 남김(마우스를 올리면 이름이 보임)
const COMPACT_TIERS = [['synMenu', 'symbols', 'eolMenu', 'viewMenu', 'focusMode'], ['preview', 'export', 'dictate', 'find', 'replace'], ['selAllT', 'copyAll'], ['quoteStraight', 'quoteCurly', 'joinAll', 'blankDel', 'mdStrip', 'pasteAppend', 'pasteReplace']];
function fitToolbar() {
  const tb = el.toolbar;
  if (!tb || !tb.isConnected) return;
  tb.querySelectorAll('.tool.compact').forEach(b => b.classList.remove('compact'));
  if (matchMedia('(max-width: 760px)').matches) return; // 휴대폰: 이름은 그대로 두고 옆으로 밀어서 봄
  const over = () => tb.scrollWidth > tb.clientWidth + 1;
  // 우선순위대로 한 단추씩 글자를 숨기다가 넘치지 않으면 멈춤
  for (const id of COMPACT_TIERS.flat()) {
    if (!over()) break;
    const b = tb.querySelector(`.tool[data-tool="${id}"]`); if (b) b.classList.add('compact');
  }
}
window.addEventListener('resize', debounce(fitToolbar, 120));

// 팝오버 공용 조각
const seg = (options, value, onPick, label) => h('div.seg', { role: 'radiogroup', 'aria-label': label },
  options.map(([v, l]) => h('button.seg-btn', { type: 'button', role: 'radio', 'aria-checked': String(String(value) === String(v)), onclick: () => onPick(v) }, l)));
const sw = (labelText, checked, onChange, key) => h('label.switch-row', h('span', labelText, key ? h('kbd', keyLabel(key)) : null), h('input.switch', { type: 'checkbox', role: 'switch', checked: !!checked, onchange: (e) => onChange(e.target.checked) }));

function eolPopover(anchor) {
  const d = activeDoc();
  const build = () => {
    const doc = activeDoc();
    return [
      h('div.pop-head', '줄바꿈 형식 (저장할 때 적용)'),
      doc ? seg([['LF', 'LF'], ['CRLF', 'CRLF'], ['CR', 'CR']], doc.eol, (v) => { setEol(v); refill(); }, '줄바꿈 형식') : h('div.pop-empty', '열린 문서가 없습니다'),
      h('p.pop-note', 'LF는 macOS·리눅스, CRLF는 Windows 방식입니다. 파일을 열 때의 형식이 그대로 유지됩니다.'),
      h('div.menu-sep'),
      sw('자동 줄바꿈', settings.wrap, () => { runCommand('wrap'); refill(); }, keysOf(commands.wrap)[0]),
      sw('줄 끝 문자 표시', settings.showEol, () => { runCommand('eolMarks'); refill(); }),
      h('div.menu-sep'),
      h('div.pop-head', '줄바꿈 정리'),
      ['unwrap', 'collapseBlank', 'joinLines', 'paraJoin'].map(id => h('button.pop-item', { type: 'button', onclick: () => { m.remove(); runCommand(id); } }, commands[id].label))
    ];
  };
  const m = h('div.pop-menu.popover', { role: 'dialog', 'aria-label': '줄바꿈 설정' });
  const refill = () => { m.replaceChildren(...build().flat()); renderToolbar(); };
  refill();
  popup(m, anchor);
}

function viewPopover(anchor) {
  const m = h('div.pop-menu.popover.view-pop', { role: 'dialog', 'aria-label': '보기 설정' });
  const set = (k, v, reconfig) => { setSetting(k, v, { reconfig }); refill(); };
  const build = () => [
    h('div.pop-head', '편집 너비'),
    seg(Object.entries(WIDTH_MODES).map(([k, v]) => [k, v.label]), settings.widthMode, (v) => set('widthMode', v), '편집 너비'),
    (settings.widthMode === 'comfort' || settings.widthMode === 'fit') ? h('div.pop-row', h('span', '한 줄 글자 수'), seg(LINE_CHARS.map(n => [n, String(n)]), settings.lineChars || 50, (v) => set('lineChars', +v), '한 줄 글자 수')) : null,
    h('div.pop-head', '글꼴'),
    seg([['doc', '문서용'], ['mono', '고정폭']], settings.fontMode, (v) => set('fontMode', v), '글꼴 종류'),
    h('div.pop-row', h('span', '글자 크기'), h('div.stepper',
      h('button.icon.small', { type: 'button', 'aria-label': '작게', onclick: () => set('fontSize', Math.max(11, settings.fontSize - 1)) }, '−'),
      h('output', settings.fontSize + 'px'),
      h('button.icon.small', { type: 'button', 'aria-label': '크게', onclick: () => set('fontSize', Math.min(36, settings.fontSize + 1)) }, '+'))),
    h('div.pop-head', '행간'),
    seg([[1.35, '촘촘'], [1.5, '표준'], [1.65, '편안'], [1.8, '넉넉']], settings.lineHeight, (v) => set('lineHeight', +v), '행간'),
    h('div.menu-sep'),
    sw('줄 번호', settings.lineNumbers, (v) => set('lineNumbers', v, true)),
    sw('현재 줄 강조', settings.activeLine, (v) => set('activeLine', v, true)),
    sw('공백·탭 표시', settings.showWhitespace, (v) => set('showWhitespace', v, true)),
    sw('줄 끝 문자 표시', settings.showEol, (v) => set('showEol', v, true)),
    sw('들여쓰기 안내선', settings.indentGuides, (v) => set('indentGuides', v, true)),
    h('div.pop-row', h('span', '긴 줄 안내선'), seg([[0, '끔'], [80, '80'], [100, '100'], [120, '120']], settings.guideColumn, (v) => set('guideColumn', +v), '긴 줄 안내선')),
    h('div.menu-sep'),
    h('button.pop-item', { type: 'button', onclick: () => { m.remove(); openSettings('edit'); } }, '모든 편집 설정…')
  ];
  const refill = () => m.replaceChildren(...build());
  refill();
  popup(m, anchor);
}

// 내보내기: 내용을 보고 해석 방식 자동 인식
function exportPopover(anchor) {
  const m = h('div.pop-menu.popover.export-pop', { role: 'dialog', 'aria-label': '내보내기' });
  const refill = () => {
    const d = activeDoc();
    if (!d) { m.replaceChildren(h('div.pop-empty', '열린 문서가 없습니다')); return; }
    const mode = settings.exportParse || 'auto';
    const kind = decideKind(d.lang, getText(d), mode);
    const canChoose = d.lang === 'text' || d.lang === 'markdown';
    const act = (ic, label, cmd) => h('button.pop-item', { type: 'button', onclick: () => { m.remove(); runCommand(cmd); } }, icon(ic, 15), h('span', label));
    m.replaceChildren(
      h('div.pop-head', '읽는 방식'),
      h('div.export-kind', icon('check', 14), h('span', KIND_LABEL[kind]), mode === 'auto' && canChoose ? h('span.muted', '(내용을 보고 자동 인식)') : null),
      canChoose ? h('div.seg', { role: 'radiogroup', 'aria-label': '읽는 방식' }, [['auto', '자동'], ['markdown', '마크다운으로'], ['plain', '일반 문서로']].map(([v, l]) => h('button.seg-btn', { type: 'button', role: 'radio', 'aria-checked': String(mode === v), onclick: () => { setSetting('exportParse', v); refill(); } }, l))) : null,
      canChoose ? h('p.pop-note', '일반 문서는 Ⅰ.·1.·가. 같은 번호를 제목으로, ○·-·※ 기호를 목록으로, 탭·세로줄·상자 문자로 그린 표를 표로 읽습니다.') : null,
      h('div.menu-sep'),
      h('div.pop-head', '복사·저장'),
      act('files', '구글독스용 복사', 'copyDocs'),
      h('button.pop-item', { type: 'button', onclick: () => { m.remove(); runCommand('exportHwpx'); } }, icon('file', 15), h('span', '한글(HWPX)로 저장…'), h('kbd.pop-kbd', keyLabel('Mod-Shift-KeyH'))),
      h('button.pop-item.sub', { type: 'button', onclick: () => { m.remove(); runCommand('hwpxStyles'); } }, icon('palette', 14), h('span', 'HWPX 스타일 유형…', h('small', hwpxStyleSummary()))),
      act('mail', '메일용 서식 복사…', 'mailMode'),
      act('file', '워드(DOCX)로 저장…', 'exportDocx'),
      h('button.pop-item.pop-sub-item', { type: 'button', onclick: () => { m.remove(); runCommand('docxSettings'); } }, h('span', '  워드 템플릿…'), h('small', settings.docxUseCustom ? '내 템플릿' : '기본 모양')),
      h('button.pop-item', { type: 'button', onclick: () => { m.remove(); runCommand('exportPptx'); } }, icon('file', 15), h('span', '파워포인트(PPTX)로 저장…'), h('kbd.pop-kbd', keyLabel('Mod-Alt-KeyX'))),
      h('button.pop-item.pop-sub-item', { type: 'button', onclick: () => { m.remove(); runCommand('pptxSettings'); } }, h('span', '  PPTX 디자인·나누기…'), h('small', pptxSummaryText())),
      h('button.pop-item', { type: 'button', onclick: () => { m.remove(); runCommand('pdfDoc'); } }, icon('file', 15), h('span', 'PDF로 저장…'), h('kbd.pop-kbd', keyLabel('Mod-Alt-KeyP'))),
      h('div.pop-sub', h('div.pop-head', 'PDF·인쇄 색'), printColorPicker()),
      h('div.pop-sub', h('div.pop-head', '표·그림 캡션 (PDF·HWPX·워드·PPTX 공통)'), captionPicker()),
      h('div.menu-sep'),
      native ? h('label.check.pop-open', h('input', { type: 'checkbox', checked: !!settings.openAfterExport, onchange: (e) => { settings.openAfterExport = e.target.checked; saveSettings(); } }), h('span', '저장한 뒤 바로 열기', h('small', ' — 한글·PDF 보기·워드 등 그 파일의 프로그램으로'))) : null,
      h('div.pop-head', '여러 문서 및 인쇄'),
      h('button.pop-item', { type: 'button', onclick: () => { m.remove(); runCommand('mergePdf'); } }, icon('files', 15), h('span', '여러 문서를 PDF 하나로…')),
      h('button.pop-item', { type: 'button', onclick: () => { m.remove(); runCommand('mergeTxt'); } }, icon('files', 15), h('span', '여러 문서를 TXT 하나로…'), h('kbd.pop-kbd', keyLabel('Mod-Alt-Shift-KeyT'))),
      h('button.pop-item', { type: 'button', onclick: () => { m.remove(); runCommand('printDoc'); } }, icon('file', 15), h('span', '인쇄…'), h('kbd.pop-kbd', keyLabel('Mod-KeyP'))),
      h('p.pop-note', `표·그림 너비 ${settings.exportWidthMm || 155}mm — 설정 > 파일에서 바꿀 수 있습니다.`));
  };
  refill();
  popup(m, anchor);
}

// 태그 종류별 강조 켜기·끄기
function synPopover(anchor) {
  const m = h('div.pop-menu.popover.syn-pop', { role: 'dialog', 'aria-label': '태그별 강조' });
  const refill = () => {
    const d = activeDoc();
    const lang = d ? d.lang : 'text';
    const off = new Set(settings.synOff || []);
    const set = (arr) => { setSetting('synOff', arr); refill(); renderToolbar(); };
    m.replaceChildren(
      h('div.pop-head', '태그별 강조'),
      h('p.pop-note', lang === 'text' ? '지금 문서는 텍스트 형식이라 강조가 없습니다. 상태 표시줄에서 마크다운·HTML로 바꾸면 보입니다.' : `${LANGS[lang]} 문서에서 종류마다 강조를 켜고 끕니다. 끈 종류는 본문 글자색으로 보입니다.`),
      h('div.syn-chips', kindsFor(lang).map(([k, label]) =>
        h('button.syn-chip', { type: 'button', 'aria-pressed': String(!off.has(k)), title: label + (off.has(k) ? ' 강조 켜기' : ' 강조 끄기'), onclick: () => set(off.has(k) ? [...off].filter(x => x !== k) : [...off, k]) },
          h('span.syn-sample.tok.tok-' + (k === 'strong' ? 'strong' : k), label)))),
      lang !== 'html' ? h('label.switch-row', h('span', '띄어쓰기 없는 #도 제목으로', h('small', '#제목 처럼 붙여 써도 제목으로 봅니다(표준은 # 뒤에 한 칸)')), h('input.switch', { type: 'checkbox', role: 'switch', checked: !!settings.looseHeading, onchange: () => { runCommand('looseHeading'); refill(); } })) : null,
      h('div.syn-actions',
        h('button.btn.small', { type: 'button', onclick: () => set([]) }, '모두 켜기'),
        h('button.btn.small', { type: 'button', onclick: () => set(TOKEN_KINDS.map(x => x[0])) }, '모두 끄기')));
  };
  refill();
  popup(m, anchor);
}

// ================= 상태 표시줄 =================
const statsCache = new Map();
const recomputeStats = debounce(() => {
  const d = activeDoc(); if (!d) return;
  statsCache.set(d.id, { v: d.version, s: textStats(getText(d)) });
  renderStatus();
}, 350);
let notionBarKey = '';
function renderNotionBar() {
  const d = activeDoc(), n = d && d.notion;
  if (!el.notionBar) return;
  if (!n) { if (!el.notionBar.hidden) { el.notionBar.hidden = true; notionBarKey = ''; } return; }
  const dirty = getText(d) !== n.text;
  const key = [d.id, n.id, n.title, n.from, n.parentId, dirty, n.pulledAt, n.pushedAt].join('|');
  if (key === notionBarKey) return;
  notionBarKey = key;
  const run = (fn) => () => import('./tools/notion.js').then(fn);
  const nb = (label, title, fn, cls = '', disabled = false) => h('button.nb-btn' + cls, { type: 'button', title, 'aria-label': title, disabled, onclick: fn }, label);
  el.notionBar.hidden = false;
  el.notionBar.replaceChildren(
    nb('←', n.from ? '뒤로 — 이 페이지로 들어오기 전 페이지' : '뒤로 갈 페이지가 없습니다', run(m => m.notionBack(d)), '.nb-nav', !n.from),
    nb('↑', n.parentId ? '상위 페이지로' : '상위 페이지가 없거나 연결 권한 밖입니다', run(m => m.notionUp(d)), '.nb-nav', !n.parentId),
    nb('↻', '노션에서 다시 가져오기', () => runCommand('notionPull'), '.nb-nav'),
    h('div.nb-addr', { title: n.url || '' }, h('span.nb-site', '노션'), h('span.nb-sep', '›'), h('span.nb-title', n.title)),
    nb('이 페이지의 링크 ▾', '이 문서에 든 노션 페이지(하위 페이지·언급)로 가기', (e) => { const b = e.currentTarget; import('./tools/notion.js').then(m => {
      const links = m.notionLinksIn(d);
      const menu = h('div.pop-menu', { role: 'menu' }, links.length ? links.map(l => h('button.pop-item', { type: 'button', onclick: () => { menu.remove(); m.openNotionPage(l.id, { from: n.id }); } }, '📄 ' + l.title)) : h('div.pop-note', '이 문서에는 노션 페이지 링크가 없습니다'));
      popup(menu, b); }); }),
    nb(dirty ? '노션에 올리기 ●' : '노션에 올리기', dirty ? '고친 내용을 노션에 올립니다' : '올릴 고친 내용이 없습니다', () => runCommand('notionPush'), dirty ? '.nb-push.dirty' : '.nb-push'),
    nb('노션에서 열기', '기본 브라우저의 노션에서 이 페이지 열기', () => runCommand('notionOpen')));
}
function renderStatus() {
  renderNotionBar();
  const d = activeDoc(), v = activeView();
  if (!d || !v) { el.status.replaceChildren(h('span.st-item.muted', '문서 없음'), h('span.spacer'), zoomBtn()); return; }
  const st = v.state;
  const head = st.selection.main.head;
  const line = st.doc.lineAt(head);
  const sel = st.selection.ranges.filter(r => !r.empty);
  let selInfo = null;
  if (sel.length) {
    let chars = 0, lines = 0;
    let ns = 0;
    for (const r of sel) { const t = st.sliceDoc(r.from, r.to); chars += t.replace(/\n/g, '').length; ns += t.replace(/\s/g, '').length; lines += st.doc.lineAt(r.to).number - st.doc.lineAt(r.from).number + 1; }
    selInfo = `선택 ${fmtNum(chars)}자(공백 제외 ${fmtNum(ns)})${lines > 1 ? ` · ${fmtNum(lines)}줄` : ''}${sel.length > 1 ? ` · ${sel.length}곳` : ''}`;
  }
  const c = statsCache.get(d.id);
  if (!c || c.v !== d.version) recomputeStats();
  const s = c ? c.s : null;
  const btn = (label, title, fn, cls = '') => h('button.st-item.st-btn' + cls, { type: 'button', title, onclick: (e) => fn(e.currentTarget) }, label);
  const sep = () => h('span.st-sep', { 'aria-hidden': 'true' });
  let save;
  if (d.saving) save = h('span.st-item.st-save.saving', icon('save', 13), '저장 중…');
  else if (d.saveError) save = btn([icon('alert', 13), '저장 실패'], '저장하지 못했습니다: ' + d.saveError + ' — 클릭하면 다시 저장', () => saveDoc(d), '.st-save.failed');
  else if (d.dirty) save = h('span.st-item.st-save.dirty', h('span.dot', { 'aria-hidden': 'true' }), d.untitled ? '저장 안 된 새 문서' : '수정됨');
  else save = h('span.st-item.st-save', icon('check', 13), d.untitled ? '새 문서' : '저장됨');
  el.status.replaceChildren(...[
    save, sep(),
    btn(`${fmtNum(line.number)}행 ${fmtNum(head - line.from + 1)}열`, '줄 번호로 이동 (' + keyLabel(cmdKey(commands.gotoLine)) + ')', () => runCommand('gotoLine')),
    sep(), h('span.st-item', `전체 ${fmtNum(st.doc.lines)}행`),
    sep(), s ? btn(`${fmtNum(s.chars)}자`, `공백 포함 ${fmtNum(s.chars)}자 · 공백 제외 ${fmtNum(s.nonSpace)}자 · 단어 ${fmtNum(s.words)} · 문단 ${fmtNum(s.paragraphs)} — 클릭하면 분량 자세히`, () => runCommand('stats'), '.st-count') : h('span.st-item', '…'),
    selInfo ? [sep(), h('span.st-item.st-sel', selInfo)] : null,
    getColumnMode() ? [sep(), h('span.st-item.badge', '열 선택')] : null,
    h('span.spacer'),
    d.notion ? [btn(getText(d) === d.notion.text ? '노션' : '노션 ●', getText(d) === d.notion.text ? `노션 ‘${d.notion.title}’과 같음 — 클릭해서 올리기·다시 가져오기` : `노션 ‘${d.notion.title}’에 아직 안 올린 고친 내용이 있습니다 — 클릭해서 올리기`, (b) => notionMenu(b), '.st-notion' + (getText(d) === d.notion.text ? '' : '.dirty')), sep()] : null,
    MC_rec() ? [btn(MC_label(), '매크로 기록 중 — 눌러서 멈춤 (Ctrl+Shift+R)', () => runCommand('macroRecord'), '.st-rec'), sep()] : null,
    btn(pasteLabel(), '붙여 넣을 때 자동 정리 — 클릭해서 고르기 (끔·정리 묶음)', (b) => runCommand('pasteRuleMenu'), '.st-paste' + (settings.pasteActive ? '.on' : '')), sep(),
    (d.lang === 'text' || d.lang === 'markdown') ? [btn(lintLabel(), '글쓰기 규칙 검사 — 클릭해서 켜기·끄기 (' + keyLabel(cmdKey(commands.lintToggle)) + ')', () => runCommand('lintToggle'), '.st-lint' + (settings.lintOn ? '.on' : '')), sep()] : null,
    btn(LANGS[d.lang] || '텍스트', '문서 형식(구문 강조 언어) — 클릭해서 바꾸기', (b) => langMenu(b)), sep(),
    btn(encodingLabel(d.encoding, d.bom), '저장 인코딩 — 클릭해서 변경', (b) => encMenu(b)), sep(),
    btn(d.eolMixed ? `${d.eol} (섞임)` : d.eol, '줄바꿈 형식 — 클릭해서 변경', (b) => eolMenu(b)), sep(),
    btn(settings.wrap ? '자동 줄바꿈' : '줄바꿈 안 함', '자동 줄바꿈 켜기/끄기 (' + keyLabel(cmdKey(commands.wrap)) + ')', () => runCommand('wrap')), sep(),
    btn((WIDTH_MODES[settings.widthMode] || WIDTH_MODES.standard).label, '편집 너비 — 클릭할 때마다 편안한 읽기·표준 편집·전체 너비로 전환', () => runCommand('widthCycle')), sep(),
    zoomBtn()].flat().filter(Boolean));
}
function notionMenu(anchor) {
  const d = activeDoc(); if (!d || !d.notion) return;
  const it = (label, cmd) => h('button.pop-item', { type: 'button', onclick: () => { m.remove(); runCommand(cmd); } }, label);
  const m = h('div.pop-menu', { role: 'menu' }, h('div.pop-head', '노션 ‘' + d.notion.title + '’'),
    it('노션에 올리기', 'notionPush'), it('노션에서 다시 가져오기', 'notionPull'), it('노션에서 이 페이지 열기', 'notionOpen'),
    h('div.pop-note', d.notion.pushedAt ? '마지막으로 올림: ' + new Date(d.notion.pushedAt).toLocaleString('ko-KR') : '가져온 때: ' + new Date(d.notion.pulledAt).toLocaleString('ko-KR')));
  popup(m, anchor);
}
function langMenu(anchor) {
  const d = activeDoc();
  const item = (k) => h('button.pop-item' + (d.lang === k ? '.on' : ''), { type: 'button', onclick: () => { m.remove(); setLang(k); } }, (d.lang === k ? '✓ ' : '') + LANG_INFO[k][0], h('span.pop-ext', LANG_INFO[k][1].slice(0, 4).map(e => '.' + e).join(' ')));
  const keys = Object.keys(LANG_INFO);
  const m = h('div.pop-menu.lang-menu', { role: 'menu' }, h('div.pop-head', '문서'), ['text', 'markdown', 'html'].map(item), h('div.pop-head', '코드·설정 파일'), keys.filter(k => !['text', 'markdown', 'html'].includes(k)).map(item),
    h('p.pop-note', '파일 확장자로 자동으로 정해지며, 여기서 바꾸면 이 문서의 강조만 바뀝니다. 파일 내용은 그대로입니다.'));
  popup(m, anchor);
}
function zoomBtn() {
  return h('button.st-item.st-btn', { type: 'button', title: '확대 비율 — 클릭해서 변경', onclick: (e) => zoomMenu(e.currentTarget) }, settings.zoom + '%');
}
function zoomMenu(anchor) {
  const m = h('div.pop-menu', { role: 'menu' }, h('div.pop-head', '확대 비율'),
    [75, 90, 100, 110, 125, 150, 200].map(z => h('button.pop-item' + (settings.zoom === z ? '.on' : ''), { type: 'button', onclick: () => { m.remove(); setSetting('zoom', z); } }, (settings.zoom === z ? '✓ ' : '') + z + '%')),
    h('div.menu-sep'), h('div.pop-note', `${keyLabel('Mod-Equal')} 확대 · ${keyLabel('Mod-Minus')} 축소 · ${keyLabel('Mod-Digit0')} 100%`));
  popup(m, anchor);
}
function eolMenu(anchor) {
  const d = activeDoc();
  const m = h('div.pop-menu', { role: 'menu' }, h('div.pop-head', '줄바꿈 형식 (저장할 때 적용)'),
    ['LF', 'CRLF', 'CR'].map(e => h('button.pop-item' + (d.eol === e ? '.on' : ''), { type: 'button', onclick: () => { m.remove(); setEol(e); } }, (d.eol === e ? '✓ ' : '') + e + (e === 'LF' ? ' — macOS·리눅스' : e === 'CRLF' ? ' — Windows' : ' — 옛 Mac'))));
  popup(m, anchor);
}
function encMenu(anchor) {
  const m = h('div.pop-menu', { role: 'menu' }, h('div.pop-head', '저장 인코딩'),
    ['enc-utf-8', 'enc-utf-8-bom', 'enc-utf-16le', 'enc-utf-16be', 'enc-euc-kr'].map(id => h('button.pop-item', { type: 'button', onclick: () => { m.remove(); runCommand(id); } }, (commands[id].checked() ? '✓ ' : '') + commands[id].label)),
    h('div.pop-head', '인코딩 지정해 다시 읽기'),
    ENCODINGS.map(e => h('button.pop-item', { type: 'button', disabled: !activeDoc().handle, onclick: () => { m.remove(); runCommand('reopen-' + e.id); } }, e.label)),
    h('p.pop-note', 'EUC-KR에 없는 글자가 있으면 저장할 때 알려 드립니다.'));
  popup(m, anchor);
}

// ================= 창 알림 막대 =================
function renderNotices() {
  for (const p of app.panes) {
    const d = docById(p.docId);
    const items = [];
    if (d) {
      const bar = (kind, text, actions, dismissKey) => h('div.notice.' + kind, { role: 'status' }, icon(kind === 'warn' ? 'alert' : 'info', 15), h('span.notice-text', text),
        h('span.notice-actions', actions.map(([label, fn, primary]) => h('button.btn.small' + (primary ? '.primary' : ''), { type: 'button', onclick: fn }, label))),
        dismissKey ? h('button.icon.small', { type: 'button', title: '닫기', 'aria-label': '알림 닫기', onclick: () => { d.dismissed[dismissKey] = true; renderNotices(); } }, icon('x', 13)) : null);
      if (d.external) items.push(bar('warn', '다른 프로그램에서 이 파일이 바뀌었습니다. 저장하지 않은 변경 내용이 있어 자동으로 불러오지 않았습니다.', [['디스크 내용 불러오기', () => reloadFromDisk(d), true], ['디스크 내용 옆에 열기', () => openDiskCopyBeside(d)], ['내 내용 유지', () => keepMine(d)]]));
      if (d.missing && !d.dismissed.missing) items.push(bar('warn', '디스크에서 이 파일을 찾을 수 없습니다(삭제되었거나 옮겨짐). 내용은 편집기에 남아 있습니다.', [['다른 이름으로 저장', () => saveDoc(d, { saveAs: true }), true]], 'missing'));
      if (d.handle && (d.perm === 'prompt' || d.perm === 'denied') && !d.dismissed.perm) items.push(bar('info', '이전에 열었던 파일입니다. 디스크의 변경 여부를 확인하고 바로 저장하려면 접근을 허용하세요.', [['접근 허용', () => grantDoc(d), true]], 'perm'));
      if (d.eolMixed && !d.dismissed.eol) {
        const c = d.eolCounts;
        items.push(bar('info', `이 파일은 줄바꿈 형식이 섞여 있습니다${c ? ` (LF ${c.lf}, CRLF ${c.crlf}, CR ${c.cr})` : ''}. 저장하면 모두 ${d.eol}로 기록됩니다.`, [['LF로', () => setEol('LF')], ['CRLF로', () => setEol('CRLF')]], 'eol'));
      }
      if (d.lossy && !d.dismissed.lossy) items.push(bar('warn', '일부 글자를 읽지 못해 �로 표시했습니다. 이대로 저장하면 그 글자는 바뀝니다.', [['EUC-KR로 다시 읽기', () => runCommand('reopen-euc-kr')], ['UTF-16으로 다시 읽기', () => runCommand('reopen-utf-16le')]], 'lossy'));
    }
    p.notices.replaceChildren(...items);
    p.head.replaceChildren(d ? h('span', (d.dirty ? '● ' : '') + d.name) : h('span.muted', '빈 창 — 위 탭을 눌러 문서를 여세요'));
  }
}

// ================= 레이아웃 =================
function layout() {
  const ed = el.editors;
  ed.className = 'editors' + (app.split ? ' split-' + app.split : '');
  const kids = [];
  app.panes.forEach((p, i) => {
    if (i > 0) kids.push(el.splitter);
    p.el.style.flex = app.split ? `${i === 0 ? app.ratio : 1 - app.ratio} 1 0` : '1 1 0';
    p.el.classList.toggle('focused', !!app.split && i === app.focused);
    kids.push(p.el);
  });
  kids.push(el.welcome);
  // 같은 구성이면 다시 붙이지 않음(다시 붙이면 편집기 포커스가 풀림)
  const same = ed.children.length === kids.length && kids.every((k, i) => ed.children[i] === k);
  if (!same) {
    const had = document.activeElement && ed.contains(document.activeElement) ? document.activeElement : null;
    ed.replaceChildren(...kids);
    if (had && had.isConnected) had.focus();
  }
  el.welcome.hidden = app.docs.length > 0;
  el.sidebar.hidden = !settings.sidebar;
  el.sideResizer.hidden = !settings.sidebar;
  if (el.meetPanel) { el.meetPanel.hidden = !settings.meetPanel; el.meetResizer.hidden = !settings.meetPanel; el.meetPanel.style.width = (settings.meetPanelW || 400) + 'px'; }
  el.sidebar.style.width = settings.sidebarWidth + 'px';
  el.toolbar.hidden = !settings.toolbar;
  el.statusWrap.hidden = !settings.statusBar;
  renderNotices();
  renderToolbar();
  renderMenubarTheme();
  for (const p of app.panes) p.view.requestMeasure();
}

function dragResize(handle, onMove, cursor) {
  handle.addEventListener('mousedown', (e) => {
    e.preventDefault();
    document.body.classList.add('resizing'); document.body.style.cursor = cursor;
    const move = (ev) => onMove(ev);
    const up = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); document.body.classList.remove('resizing'); document.body.style.cursor = ''; persistSoon(); saveSettings(); for (const p of app.panes) p.view.requestMeasure(); };
    document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
  });
}

// ================= 시작 화면 =================
function renderWelcome() {
  if (!el.welcome) return;
  const k = (id) => keyLabel(cmdKey(commands[id]));
  const rows = [['찾기', 'find'], ['찾기·바꾸기', 'replace'], ['여러 파일에서 찾기', 'findInFiles'], ['줄 번호로 이동', 'gotoLine'], ['책갈피 설정·해제', 'bmToggle'], ['집중 모드', 'focusMode']];
  el.welcome.replaceChildren(h('div.welcome-inner',
    h('h1.welcome-title', '루루에디터'),
    h('p.welcome-lead', '기술평가서, 연구보고서, 회의록처럼 긴 한국어 문서를 TXT·마크다운으로 쓰고 다듬는 편집기입니다.'),
    h('div.welcome-actions',
      h('button.btn.primary', { type: 'button', onclick: () => newUntitled() }, icon('filePlus', 16), h('span', '새 문서'), h('kbd', k('new'))),
      h('button.btn', { type: 'button', onclick: async () => { newUntitled(); setTimeout(() => runCommand('pasteReplace'), 60); } }, icon('clipboardPaste', 16), h('span', '붙여넣고 시작')),
      h('button.btn', { type: 'button', onclick: openFilesDialog }, icon('folderOpen', 16), h('span', '파일 열기'), h('kbd', k('open'))),
      hasFSA || native ? h('button.btn', { type: 'button', onclick: openFolderDialog }, icon('files', 16), h('span', '폴더 열기')) : null),
    !hasFSA ? h('p.welcome-warn', '이 브라우저는 파일 직접 저장을 지원하지 않아 저장할 때마다 다운로드 폴더로 내려받습니다. Chrome·Edge·Whale에서 열면 원래 파일에 바로 저장됩니다.') : null,
    recentCache.length ? h('section.welcome-sec', h('h2', '최근 파일'), h('div.welcome-recent', recentCache.slice(0, 8).map(r => h('button.recent-item', { type: 'button', title: r.path || r.name, onclick: () => openRecent(r) }, icon('file', 15), h('span', r.path || r.name))))) : null,
    h('section.welcome-sec', h('h2', '자주 쓰는 단축키'), h('table.keys', rows.map(([l, id]) => h('tr', h('td', l), h('td', h('kbd', k(id))))))),
    h('section.welcome-sec.guide',
      h('h2', '사용 안내'),
      h('p', '파일을 창에 끌어다 놓아도 열립니다. 찾기·바꾸기에서 줄바꿈(\\n)과 탭(\\t)을 찾아 바꾸고, 정규표현식과 여러 줄 검색도 쓸 수 있습니다. 폴더를 열면 그 안의 모든 TXT·MD 파일을 한 번에 검색하고 바꿀 수 있습니다.'),
      h('p', '저장하지 않은 내용은 입력하는 즉시 ' + (native ? '프로그램' : '이 브라우저') + '의 복구 저장소에 보관되어, 창을 닫거나 프로그램이 멈춰도 다시 열면 그대로 돌아옵니다. 원래 파일의 인코딩(UTF-8, EUC-KR 등)과 줄바꿈 형식(LF, CRLF)은 저장할 때 그대로 유지됩니다.'),
      h('p', '오른쪽 위 테마 단추에서 10가지 컬러 테마를 고르고, 설정에서 글꼴·행간·화면 밀도·도구 막대를 취향대로 바꿀 수 있습니다.'))));
}

// ================= 구성 =================
export function buildUI(root) {
  el.tabs = h('div.tabs', { role: 'tablist', 'aria-label': '열린 문서' });
  el.tabs.addEventListener('dblclick', (e) => { if (e.target === el.tabs) newUntitled(); });
  el.tabs.addEventListener('wheel', (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) el.tabs.scrollLeft += e.deltaY; }, { passive: true });
  el.tabList = h('button.tab-tool', { type: 'button', title: '열린 문서 목록', 'aria-label': '열린 문서 목록', onclick: (e) => tabListMenu(e.currentTarget) }, icon('chevronDown', 15));
  const tabbar = h('div.tabbar', el.tabs, el.tabList, h('button.tab-tool', { type: 'button', title: '새 문서 (' + keyLabel('Alt-KeyN') + ')', 'aria-label': '새 문서', onclick: () => newUntitled() }, '+'));
  el.toolbar = h('div.toolbar', { role: 'toolbar', 'aria-label': '주요 편집 도구' });
  side.tabs = h('div.side-tabs', { role: 'tablist' });
  side.body = h('div.side-body');
  el.sidebar = h('aside.sidebar', { 'aria-label': '사이드바' }, side.tabs, side.body);
  el.sideResizer = h('div.resizer.v', { role: 'separator', 'aria-orientation': 'vertical', title: '끌어서 너비 조절' });
  el.editors = h('div.editors');
  el.welcome = h('div.welcome');
  el.splitter = h('div.splitter', { role: 'separator', title: '끌어서 비율 조절' });
  const resultsHost = h('div.results-host');
  const editorsWrap = h('div.editors-wrap', el.editors);
  el.notionBar = h('div.notion-bar', { hidden: true, role: 'toolbar', 'aria-label': '노션 페이지' });
  el.center = h('div.center', el.notionBar, editorsWrap, resultsHost);
  el.meetResizer = h('div.resizer.v', { role: 'separator', 'aria-orientation': 'vertical', title: '끌어서 너비 조절', hidden: true });
  el.meetPanel = h('aside.meet-panel', { 'aria-label': '회의록 창', hidden: true });
  el.status = h('div.status-inner');
  el.statusWrap = h('footer.statusbar', el.status);
  root.append(buildMenubar(), el.toolbar, buildSymbolBar(), tabbar, h('main.workspace', el.sidebar, el.sideResizer, el.center, el.meetResizer, el.meetPanel), el.statusWrap);
  dragResize(el.meetResizer, (e) => { settings.meetPanelW = Math.max(300, Math.min(Math.min(640, window.innerWidth - 420), window.innerWidth - e.clientX)); el.meetPanel.style.width = settings.meetPanelW + 'px'; fitPanesSoon(); }, 'col-resize');
  import('./tools/meetpanel.js').then(m => m.mountMeetPanel(el.meetPanel));

  installPreview();
  buildFindUI(null, editorsWrap, resultsHost);

  dragResize(el.sideResizer, (e) => { settings.sidebarWidth = Math.max(180, Math.min(480, e.clientX)); el.sidebar.style.width = settings.sidebarWidth + 'px'; }, 'col-resize');
  dragResize(el.splitter, (e) => {
    const r = el.editors.getBoundingClientRect();
    app.ratio = app.split === 'v' ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
    app.ratio = Math.max(0.15, Math.min(0.85, app.ratio));
    layout();
  }, 'col-resize');

  const rafs = {};
  const soon = (k, fn) => { if (rafs[k]) return; rafs[k] = requestAnimationFrame(() => { rafs[k] = 0; fn(); }); };
  on('tabs', () => soon('tabs', () => { fitPanesSoon(); renderTabs(); renderNotices(); renderToolbar(); if (settings.sidebarTab === 'docs') renderSidebar(); }));
  on('preview', () => soon('tb', renderToolbar));
  on('status', () => soon('status', renderStatus));
  on('cursor', () => soon('status', renderStatus));
  on('active', () => soon('active', () => { renderStatus(); renderNotices(); renderToolbar(); renderSidebar(); }));
  on('pane', () => soon('notices', renderNotices));
  on('notices', () => soon('notices', renderNotices));
  on('layout', () => soon('layout', () => { layout(); renderSidebar(); renderStatus(); fitPanesSoon(); }));
  on('folder', () => { resetTree(); renderSidebar(); });
  on('recent', loadRecent);
  on('settings', () => soon('settings', () => { renderStatus(); renderToolbar(); renderMenubarTheme(); }));
  on('dictation', () => renderToolbar());
  on('keys', () => { renderWelcome(); renderToolbar(); });
  on('bookmarks', () => { if (settings.sidebarTab === 'bookmarks') soon('side', renderSidebar); });
  const tocSoon = debounce(() => { if (settings.sidebarTab === 'toc') renderToc(); else if (settings.sidebarTab === 'bookmarks') renderBookmarks(); else if (settings.sidebarTab === 'meet' && settings.sidebar) renderSidebar(); }, 300);
  on('docchange', tocSoon);
  on('cursor', debounce(() => { if (settings.sidebar && settings.sidebarTab === 'toc') renderToc(); }, 250));
  on('toc', tocSoon);
  on('docchange', () => soon('status', renderStatus));
  watchSystemTheme();
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', renderMenubarTheme);

  // 파일 끌어 놓기
  window.addEventListener('dragover', (e) => { if (dragId) return; if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); document.body.classList.add('drop-target'); } });
  window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('drop-target'); });
  window.addEventListener('drop', async (e) => {
    document.body.classList.remove('drop-target');
    if (dragId || !e.dataTransfer || ![...e.dataTransfer.types].includes('Files')) return;
    e.preventDefault();
    // 편집 화면에 그림 파일만 놓으면 문서 안에 그림으로 넣음
    const imgs = imageFilesOf(e.dataTransfer);
    if (imgs.length && imgs.length === e.dataTransfer.files.length && e.target.closest && e.target.closest('.cm-editor')) {
      const v = activeView(), d = activeDoc(); if (v && d && d.lang === 'markdown') { const pos = v.posAtCoords({ x: e.clientX, y: e.clientY }); await insertImages(v, d, imgs, pos ?? null); return; }
    }
    const items = [...e.dataTransfer.items].filter(i => i.kind === 'file');
    const handles = await Promise.all(items.map(i => i.getAsFileSystemHandle ? i.getAsFileSystemHandle() : Promise.resolve(null)));
    const files = [...e.dataTransfer.files];
    for (let i = 0; i < items.length; i++) {
      const hd = handles[i];
      if (native && files[i] && !(hd && hd.kind === 'directory')) { const p = native.pathForFile(files[i]); if (p) { await openHandle(new NativeHandle(p)); continue; } }
      if (hd && hd.kind === 'directory') { app.folder = hd; app.folderPerm = 'granted'; setSetting('sidebar', true); setSetting('sidebarTab', 'files'); emit('folder'); persistSoon(); }
      else if (hd && hd.kind === 'file') await openHandle(hd);
      else if (files[i]) await openFileObject(files[i]);
    }
  });
  // 그림만 복사해 온 것을 붙여 넣으면(캡처·그림 복사) 문서 안에 그림으로 넣음
  document.addEventListener('paste', async (e) => {
    const t = e.target; if (!t || !t.closest || !t.closest('.cm-editor')) return;
    const cd = e.clipboardData; if (!cd) return;
    const files = [...cd.files].filter(f => /^image\//.test(f.type));
    if (!files.length || (cd.getData('text/plain') || '').trim()) return;
    const v = activeView(), d = activeDoc(); if (!v || !d || d.lang !== 'markdown') return;
    e.preventDefault(); e.stopPropagation();
    await insertImages(v, d, files);
  }, true);
  window.addEventListener('beforeunload', (e) => {
    persistNow();
    if (settings.warnOnClose && app.docs.some(d => d.dirty)) { e.preventDefault(); e.returnValue = ''; }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) persistNow(); });

  loadRecent();
  import("./tools/syncbox.js").then(m => m.startAutoSync()).catch(() => {});
  renderWelcome();
}

export function initialRender() {
  layout(); renderTabs(); renderStatus(); renderSidebar(); renderNotices(); renderToolbar();
}
