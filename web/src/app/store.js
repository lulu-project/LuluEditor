// IndexedDB 키-값 저장소(복구 데이터·파일 핸들) + localStorage(설정·기록)
const DB = 'lulu-editor', STORE = 'kv';
let dbp = null;
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
function tx(mode, fn) {
  return db().then(d => new Promise((res, rej) => {
    const t = d.transaction(STORE, mode);
    const s = t.objectStore(STORE);
    const out = fn(s);
    t.oncomplete = () => res(out && 'result' in out ? out.result : undefined);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  }));
}
export const idb = {
  get: (k) => tx('readonly', s => s.get(k)),
  set: (k, v) => tx('readwrite', s => s.put(v, k)),
  del: (k) => tx('readwrite', s => s.delete(k)),
  keys: () => tx('readonly', s => s.getAllKeys()),
  setMany: (entries) => tx('readwrite', s => { for (const [k, v] of entries) s.put(v, k); }),
};

export const ls = {
  get(k, def) { try { const v = localStorage.getItem('lulu.' + k); return v == null ? def : JSON.parse(v); } catch { return def; } },
  set(k, v) { try { localStorage.setItem('lulu.' + k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem('lulu.' + k); } catch {} }
};

import { isWin } from './util.js';

export const FONT_PRESETS = {
  pretendard: { label: 'Pretendard', group: 'doc', css: '"Pretendard", "Pretendard Variable", "Pretendard JP"' },
  suit: { label: 'SUIT', group: 'doc', css: '"SUIT", "SUIT Variable"' },
  notosans: { label: 'Noto Sans KR', group: 'doc', css: '"Noto Sans KR", "Noto Sans CJK KR", "Source Han Sans K"' },
  system: { label: '시스템 기본 글꼴', group: 'doc', css: 'system-ui, "Apple SD Gothic Neo", "Malgun Gothic"' },
  serif: { label: '명조 (시스템)', group: 'doc', css: '"AppleMyungjo", "Nanum Myeongjo", "Noto Serif KR", "Batang", "바탕"' },
  d2coding: { label: 'D2Coding', group: 'mono', css: '"D2Coding", "D2Coding ligature"' },
  nanumcoding: { label: '나눔고딕코딩', group: 'mono', css: '"NanumGothicCoding", "Nanum Gothic Coding", "나눔고딕코딩"' },
  sarasa: { label: 'Sarasa Mono K', group: 'mono', css: '"Sarasa Mono K", "Sarasa Term K"' },
  sysmono: { label: '시스템 고정폭 글꼴', group: 'mono', css: '"SF Mono", Menlo, Consolas, "Cascadia Mono", "DejaVu Sans Mono"' }
};
export const FALLBACK = { doc: '"Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", "NanumGothic", system-ui, sans-serif', mono: '"D2Coding", "NanumGothicCoding", Menlo, Consolas, "Noto Sans Mono CJK KR", monospace' };

export const TOOL_ORDER = ['new', 'open', 'save', 'saveAll', 'undo', 'redo', 'selAllT', 'copyAll', 'pasteReplace', 'pasteAppend', 'mdStrip', 'blankDel', 'joinAll', 'quoteStraight', 'quoteCurly', 'eolMenu', 'symbols', 'markColor', 'synMenu', 'preview', 'mailCopy', 'export', 'dictate', 'find', 'replace', 'stats', 'viewMenu', 'wrap', 'whitespace', 'gotoLine', 'sidebar', 'splitH', 'focusMode'];
export const PRIORITY_TOOLS = ['pasteReplace', 'pasteAppend', 'mdStrip', 'preview', 'export', 'find'];

export const DEFAULTS = {
  v: 2,
  // 외관
  themeMode: 'light',       // light | dark | system
  lightTheme: 'pure-white',
  darkTheme: 'slate-dark',
  favThemes: [],
  density: 'comfortable',   // compact | comfortable | spacious
  toolbar: true,
  toolbarOrder: TOOL_ORDER,
  toolbarHidden: ['saveAll', 'wrap', 'whitespace', 'gotoLine', 'stats', 'sidebar', 'splitH'],
  toolbarLabels: 'auto',    // auto | icon | both
  statusBar: true,
  // 편집
  fontMode: 'doc',          // doc | mono
  docFont: 'pretendard',
  monoFont: 'd2coding',
  customFont: '',
  fontSize: 16,
  zoom: 100,
  lineHeight: 1.6,
  widthMode: 'standard',    // comfort | standard | full | fit
  lineChars: 50,            // 편안한 읽기·창에 맞춤의 한 줄 글자 수(한글 기준)
  wrap: true,
  lineNumbers: true,
  activeLine: true,
  showWhitespace: false,
  showEol: false,
  indentGuides: false,
  guideColumn: 0,
  mdHighlight: true,
  synOff: [],
  symbolBar: false,
  symbolOpen: 'brackets',
  recentSymbols: [],
  mySymbols: [],
  looseHeading: true,
  previewRatio: 0.5,
  previewSync: true,
  previewBreaks: false,
  previewStyle: 'docs',
  exportWidthMm: 155,
  exportParse: 'auto',
  hwpxStyleMap: {},
  hwpxProfiles: null,
  hwpxActive: null,
  hwpxUseStyleShape: false,
  hwpxNoOutlineNum: true,
  tableBorder: 'all',
  captions: true,
  dictationLang: 'korean',
  dictationSilenceMs: 700,
  dictationGPU: true,
  dictationModel: 'base',
  dictationSource: 'local',
  sttProvider: 'openai',
  sttModels: {},
  sttBase: '',
  sttPrompt: '',
  sttConsent: {},
  rtProvider: 'openai',
  rtModels: {},
  rtDelay: 'low',
  rtMode: 'SMART',
  dictationModelsOk: {},
  dictationModelOk: false,
  tablePaste: true,
  tocCount: 'space',
  captionTablePos: 'above',
  captionFigurePos: 'below',
  spellcheck: false,
  tabSize: 4,
  // 찾기·바꾸기
  findRemember: true,
  findDefaultMode: 'normal',
  findDefaultCase: false,
  findDefaultWord: false,
  matchStyle: 'fill',       // fill | outline | underline
  resultsAutoOpen: true,
  previewBeforeReplaceAll: false,
  // 파일
  newFileEncoding: 'utf-8',
  newFileEol: isWin ? 'CRLF' : 'LF',
  autoSave: 0,              // 초, 0 = 끔
  backupOnSave: true,
  restoreLast: true,
  autoReloadClean: true,
  warnOnClose: true,
  // 단축키
  keyOverrides: {},
  // 배치
  sidebar: false,
  sidebarTab: 'files',
  sidebarWidth: 240,
  showOtherFiles: false
};

const stored = ls.get('settings', {});
// v0.1 설정에서 넘어올 때는 화면 관련 값만 새 기본값으로
if (stored && stored.v !== 2) {
  for (const k of ['theme', 'font', 'measure', 'lineHeight', 'sidebar', 'sidebarWidth']) delete stored[k];
  stored.v = 2;
}
export const settings = Object.assign({}, DEFAULTS, stored);
// 새로 생긴 도구 단추는 기본 순서에서 바로 앞에 있는 단추 뒤에 끼워 넣음
for (const [i, id] of TOOL_ORDER.entries()) {
  if (settings.toolbarOrder.includes(id)) continue;
  let at = settings.toolbarOrder.length;
  for (let j = i - 1; j >= 0; j--) { const k = settings.toolbarOrder.indexOf(TOOL_ORDER[j]); if (k >= 0) { at = k + 1; break; } }
  settings.toolbarOrder = [...settings.toolbarOrder.slice(0, at), id, ...settings.toolbarOrder.slice(at)];
}
settings.toolbarOrder = settings.toolbarOrder.filter(id => TOOL_ORDER.includes(id));
if (!settings.uiDesignV1) { settings.toolbarOrder = [...TOOL_ORDER]; settings.uiDesignV1 = true; try { localStorage.setItem('lulu.settings', JSON.stringify(settings)); } catch {} }
export function saveSettings() { ls.set('settings', settings); }
