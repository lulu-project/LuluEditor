import { setIconStyle } from './icons.js';
import { DESIGN_TOKENS, TAB_MARKERS } from './designtokens.js';
import { BUILTIN, buildTokens, deriveVars, isDarkTheme } from './themes.js';
import { settings, saveSettings, ls, FONT_PRESETS, FALLBACK } from './store.js';

// ---------- 테마 목록 ----------
export let customThemes = ls.get('customThemes', []);
export function saveCustomThemes() { ls.set('customThemes', customThemes); }
export const allThemes = () => [...BUILTIN, ...customThemes.map(c => ({ ...c, cat: 'custom' }))];
export const themeById = (id) => allThemes().find(t => t.id === id) || null;

const sysDark = () => matchMedia('(prefers-color-scheme: dark)').matches;
export function effectiveThemeId() {
  const mode = settings.themeMode === 'system' ? (sysDark() ? 'dark' : 'light') : settings.themeMode;
  return mode === 'dark' ? settings.darkTheme : settings.lightTheme;
}
export function currentTheme() { return themeById(effectiveThemeId()) || BUILTIN[0]; }

let previewTokens = null; // 사용자 테마 편집 중 실시간 미리보기
export function setPreviewTokens(t) { previewTokens = t; applyTheme(); }

let lastThemeKey = null;
export function applyTheme() {
  const th = currentTheme();
  const key = th.id + (previewTokens ? '*' : '');
  if (lastThemeKey && lastThemeKey !== key && !previewTokens) {
    document.documentElement.classList.add('theme-anim');
    setTimeout(() => document.documentElement.classList.remove('theme-anim'), 260);
  }
  lastThemeKey = key;
  const tokens = previewTokens || th.tokens;
  const { vars, dark } = deriveVars(tokens);
  const r = document.documentElement;
  for (const [k, v] of Object.entries(vars)) r.style.setProperty(k, v);
  // 디자인 1차 반영: 기본 두 테마는 디자이너가 정한 값 그대로, 탭 표시 색은 밝기에 맞춰
  if (!previewTokens && DESIGN_TOKENS[th.id]) for (const [k, v] of Object.entries(DESIGN_TOKENS[th.id])) r.style.setProperty(k, v);
  for (const [k, v] of Object.entries(TAB_MARKERS[dark ? 'dark' : 'light'])) r.style.setProperty(k, v);
  r.dataset.theme = dark ? 'dark' : 'light';
  r.dataset.themeId = th.id;
  r.style.colorScheme = dark ? 'dark' : 'light';
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', tokens.toolbarBg);
}

// 테마 카드를 고르면 그 밝기에 맞는 자리(라이트/다크)에 넣고 바로 보여 준다
export function chooseTheme(id) {
  const th = themeById(id);
  if (!th) return;
  const dark = isDarkTheme(th);
  if (dark) settings.darkTheme = id; else settings.lightTheme = id;
  if (settings.themeMode !== 'system') settings.themeMode = dark ? 'dark' : 'light';
  saveSettings();
  applyTheme();
}

// ---------- 글꼴 ----------
const fontCache = new Map();
// 캔버스 폭 비교로 설치 여부 추정
export function fontInstalled(family) {
  if (fontCache.has(family)) return fontCache.get(family);
  const c = document.createElement('canvas').getContext('2d');
  const sample = '가나다라마바사 Aa0 ll';
  let ok = false;
  for (const base of ['monospace', 'serif', 'sans-serif']) {
    c.font = `40px ${base}`; const w0 = c.measureText(sample).width;
    c.font = `40px "${family}", ${base}`; const w1 = c.measureText(sample).width;
    if (Math.abs(w0 - w1) > 0.5) { ok = true; break; }
  }
  fontCache.set(family, ok);
  return ok;
}
export function presetInstalled(key) {
  const p = FONT_PRESETS[key];
  if (!p) return false;
  if (key === 'system' || key === 'sysmono') return true;
  return p.css.split(',').map(s => s.trim().replace(/^"|"$/g, '')).some(f => fontInstalled(f));
}
function fontStack() {
  const mode = settings.fontMode === 'mono' ? 'mono' : 'doc';
  const key = mode === 'mono' ? settings.monoFont : settings.docFont;
  if (key === 'custom' && settings.customFont) return `"${settings.customFont.replace(/"/g, '')}", ${FALLBACK[mode]}`;
  const p = FONT_PRESETS[key] || FONT_PRESETS[mode === 'mono' ? 'd2coding' : 'pretendard'];
  return `${p.css}, ${FALLBACK[mode]}`;
}

export const WIDTH_MODES = {
  comfort: { label: '편안한 읽기', measure: 'calc(var(--line-chars) * var(--ed-size) + 56px)', l: '28px', r: '28px' },
  standard: { label: '표준 편집', measure: 'none', l: '22px', r: '44px' },
  full: { label: '전체 너비', measure: 'none', l: '10px', r: '14px' },
  fit: { label: '창에 맞춤', measure: 'none', l: '24px', r: '28px' }
};
export const LINE_CHARS = [30, 40, 50, 60, 70, 80];
// ‘창에 맞춤’: 창 너비에 한 줄 글자 수(한글 기준)가 꼭 들어가도록 창마다 글자 크기를 정함
const fitObs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => fitPanesSoon()) : null;
const observed = new WeakSet();
let fitTimer = 0;
export function fitPanesSoon() { clearTimeout(fitTimer); fitTimer = setTimeout(fitPanes, 60); }
export function fitPanes() {
  const app = window.lulu && window.lulu.core && window.lulu.core.app; if (!app) return;
  for (const p of app.panes || []) {
    if (!p || !p.el || !p.view) continue;
    if (fitObs && p.body && !observed.has(p.body)) { fitObs.observe(p.body); observed.add(p.body); }
    if (settings.widthMode !== 'fit') { if (p.el.style.getPropertyValue('--ed-size')) { p.el.style.removeProperty('--ed-size'); p.view.requestMeasure(); } continue; }
    const sc = p.view.scrollDOM, g = sc.querySelector('.cm-gutters');
    const avail = sc.clientWidth - (g ? g.offsetWidth : 0) - 24 - 28 - 16;
    const n = settings.lineChars || 50;
    const px = Math.max(12, Math.min(48, Math.floor(avail / n * 10) / 10));
    const cur = p.el.style.getPropertyValue('--ed-size');
    if (cur !== px + 'px') { p.el.style.setProperty('--ed-size', px + 'px'); p.view.requestMeasure(); }
  }
}
export const DENSITIES = { compact: '촘촘하게', comfortable: '보통', spacious: '넉넉하게' };

export function applySettings() {
  const r = document.documentElement;
  applyTheme();
  r.style.setProperty('--ed-font', fontStack());
  const size = Math.round(settings.fontSize * settings.zoom / 10) / 10;
  r.style.setProperty('--ed-size', size + 'px');
  r.style.setProperty('--ed-lh', String(settings.lineHeight));
  const w = WIDTH_MODES[settings.widthMode] || WIDTH_MODES.standard;
  r.style.setProperty('--ed-measure', w.measure);
  r.style.setProperty('--line-chars', String(settings.lineChars || 50));
  r.dataset.width = settings.widthMode in WIDTH_MODES ? settings.widthMode : 'standard';
  fitPanesSoon();
  r.style.setProperty('--line-pad-l', w.l);
  r.style.setProperty('--line-pad-r', w.r);
  r.style.setProperty('--guide-col', settings.guideColumn ? `calc(${w.l} + ${settings.guideColumn}ch)` : '-10px');
  r.style.setProperty('--tab-ch', String(settings.tabSize));
  r.dataset.density = settings.density;
  r.dataset.match = settings.matchStyle;
  r.dataset.synoff = (settings.synOff || []).join(' ');
  r.dataset.labels = settings.toolbarLabels;
  setIconStyle(settings.iconStyle || 'duo');
  document.body.classList.toggle('no-status', !settings.statusBar);
  document.body.classList.toggle('no-sidebar', !settings.sidebar);
  document.body.classList.toggle('no-toolbar', !settings.toolbar);
  document.body.classList.toggle('focus-tabs', !!settings.focusTabs);
}

export function watchSystemTheme() {
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (settings.themeMode === 'system') applyTheme(); });
}
export { buildTokens };
