// 루루에디터 테마 시스템 — 테마마다 22개 색상 토큰 + 자동 파생 토큰, WCAG 대비 보정
// ---------- 색 계산 ----------
export function hexToRgb(h) {
  h = String(h).trim().replace('#', '');
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function rgbToHex([r, g, b]) {
  return '#' + [r, g, b].map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('').toUpperCase();
}
export const isHex = (s) => /^#?[0-9a-f]{6}$/i.test(String(s).trim()) || /^#?[0-9a-f]{3}$/i.test(String(s).trim());
export function mix(a, b, t) { const x = hexToRgb(a), y = hexToRgb(b); return rgbToHex(x.map((v, i) => v + (y[i] - v) * t)); }
export function luminance(hex) {
  return hexToRgb(hex).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); })
    .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
}
export function contrast(a, b) { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
const isDarkBg = (hex) => luminance(hex) < 0.2;

// 글자색 fg를 배경 bgs(여러 개 가능) 모두에서 ratio 이상이 되도록 밝게/어둡게 조정
export function ensureFg(fg, bgs, ratio) {
  bgs = [].concat(bgs);
  const ok = (c) => bgs.every(b => contrast(c, b) >= ratio);
  if (ok(fg)) return fg;
  const target = isDarkBg(bgs[0]) ? '#FFFFFF' : '#000000';
  for (let t = 0.04; t <= 1.0001; t += 0.04) { const c = mix(fg, target, t); if (ok(c)) return c; }
  return target;
}
// 배경색 bg를 기준 배경(toward) 쪽으로 옅게 해서 글자 fg와 ratio 이상이 되도록
export function ensureBg(bg, fg, ratio, toward) {
  if (contrast(fg, bg) >= ratio) return bg;
  for (let t = 0.06; t <= 1.0001; t += 0.06) { const c = mix(bg, toward, t); if (contrast(fg, c) >= ratio) return c; }
  return toward;
}
const bestInk = (bg) => contrast('#FFFFFF', bg) >= contrast('#111418', bg) ? '#FFFFFF' : '#111418';

// ---------- 토큰 ----------
export const TOKENS = [
  ['appBg', '앱 전체 배경'], ['editorBg', '편집 영역 배경'], ['text', '편집 영역 기본 텍스트'], ['text2', '보조 텍스트'],
  ['toolbarBg', '상단 툴바 배경'], ['sidebarBg', '사이드바 배경'], ['statusBg', '상태 표시줄 배경'],
  ['tabActiveBg', '활성 탭 배경'], ['tabInactiveBg', '비활성 탭 배경'],
  ['accent', '주요 강조색'], ['accent2', '보조 강조색'], ['activeLine', '현재 줄 강조색'],
  ['selBg', '선택 영역 배경'], ['selText', '선택 영역 텍스트'],
  ['match', '검색 결과 강조색'], ['matchCur', '현재 검색 결과 강조색'], ['replacePreview', '바꾸기 미리보기 강조색'],
  ['warn', '경고 색상'], ['error', '오류 색상'], ['success', '성공 색상'], ['border', '테두리 색상'], ['focus', '포커스 표시색']
];

// 기본 색 3개(배경·글자·강조)에서 22개 토큰을 만든다
export function buildTokens(base) {
  const bg = base.bg, text = base.text, accentIn = base.accent;
  const dark = isDarkBg(bg);
  const chrome = (t) => dark ? mix(bg, '#000000', t) : mix(bg, text, t);
  const t = {};
  t.editorBg = bg;
  t.appBg = base.appBg || (dark ? chrome(0.30) : chrome(0.045));
  t.toolbarBg = base.toolbarBg || (dark ? chrome(0.18) : chrome(0.025));
  t.sidebarBg = base.sidebarBg || (dark ? chrome(0.22) : chrome(0.035));
  t.statusBg = base.statusBg || t.appBg;
  t.tabInactiveBg = base.tabInactiveBg || t.appBg;
  t.tabActiveBg = base.tabActiveBg || bg;
  t.text = ensureFg(text, [bg, t.appBg, t.toolbarBg], 7);
  const chromes = [bg, t.appBg, t.toolbarBg, t.sidebarBg, t.statusBg];
  t.text2 = base.text2 || ensureFg(mix(text, bg, 0.36), chromes, 4.6);
  t.accent = ensureFg(accentIn, chromes, 4.5);
  t.accent2 = base.accent2 || ensureFg(mix(accentIn, dark ? '#FFFFFF' : text, 0.35), [bg], 4.5);
  t.activeLine = base.activeLine || mix(bg, t.accent, dark ? 0.08 : 0.05);
  t.selText = base.selText || t.text;
  t.selBg = base.selBg || pickSelection(bg, t.accent, t.selText, dark);
  const y = dark ? '#E9B93A' : '#FFD84D';
  t.match = base.match || ensureBg(mix(y, bg, dark ? 0.62 : 0.18), t.text, 4.6, bg);
  t.matchCur = base.matchCur || (dark ? '#F0A24A' : '#FF9F45');
  t.success = base.success || ensureFg(dark ? '#7FDBA5' : '#1A7F37', chromes, 4.5);
  t.warn = base.warn || ensureFg(dark ? '#E8C25A' : '#8A5A00', chromes, 4.5);
  t.error = base.error || ensureFg(dark ? '#FF8E86' : '#C42B1C', chromes, 4.5);
  t.replacePreview = base.replacePreview || ensureBg(mix(t.success, bg, dark ? 0.7 : 0.82), t.text, 4.6, bg);
  t.border = base.border || mix(bg, text, dark ? 0.2 : 0.15);
  t.focus = base.focus || ensureFg(t.accent, chromes, 3);
  return t;
}

// 선택 영역: 배경과 확실히 구분(라이트 1.8:1, 다크 2.3:1 이상)되면서 글자는 4.6:1 이상
function pickSelection(bg, accent, text, dark) {
  const need = dark ? 2.3 : 1.8;
  let best = null;
  for (let t = dark ? 0.38 : 0.24; t <= 0.8; t += 0.02) {
    const c = mix(bg, accent, t);
    if (contrast(text, c) < 4.6) break;
    best = c;
    if (contrast(c, bg) >= need) return c;
  }
  return best || ensureBg(mix(bg, accent, dark ? 0.42 : 0.26), text, 4.6, bg);
}
const rgba = (hex, a) => { const [r, g, b] = hexToRgb(hex); return `rgba(${r}, ${g}, ${b}, ${a})`; };
// 배경 hex(목표색)를 bg 위에 겹쳤을 때 같은 색이 되는 반투명 색(선택 영역이 비쳐 보이도록)
function overlay(target, bg) {
  const T = hexToRgb(target), B = hexToRgb(bg);
  let a = 0;
  for (let i = 0; i < 3; i++) { const d = B[i] === 0 ? 0 : 0; a = Math.max(a, Math.abs(T[i] - B[i]) / Math.max(1, T[i] > B[i] ? 255 - B[i] : B[i])); }
  a = Math.min(1, Math.max(0.02, a));
  const C = T.map((v, i) => Math.round(B[i] + (v - B[i]) / a));
  return `rgba(${C.map(v => Math.max(0, Math.min(255, v))).join(', ')}, ${a.toFixed(3)})`;
}

// 22개 토큰에서 화면에 필요한 보조 색 파생
export function deriveVars(t) {
  const dark = isDarkBg(t.editorBg);
  const accentInk = bestInk(t.accent);
  const v = {
    '--chrome': t.appBg, '--bg': t.editorBg, '--ink': t.text, '--ink-2': t.text2,
    '--ink-3': ensureFg(mix(t.text, t.editorBg, 0.55), [t.editorBg], 3.1),
    '--toolbar-bg': t.toolbarBg, '--sidebar-bg': t.sidebarBg, '--status-bg': t.statusBg,
    '--tab-active': t.tabActiveBg, '--tab-inactive': t.tabInactiveBg,
    '--accent': t.accent, '--accent-2': t.accent2, '--accent-ink': accentInk,
    '--accent-soft': mix(t.editorBg, t.accent, dark ? 0.2 : 0.12),
    '--active-line': overlay(t.activeLine, t.editorBg), '--active-line-solid': t.activeLine, '--sel': t.selBg, '--sel-text': t.selText, '--sel-blur': mix(t.selBg, t.editorBg, 0.25),
    '--match': t.match, '--match-ink': contrast(t.text, t.match) >= 4.5 ? t.text : bestInk(t.match), '--match-cur': t.matchCur, '--match-cur-ink': bestInk(t.matchCur), '--replace-bg': t.replacePreview,
    '--warn': t.warn, '--err': t.error, '--ok': t.success,
    '--warn-bg': mix(t.editorBg, t.warn, dark ? 0.16 : 0.12), '--warn-ink': ensureFg(t.warn, [mix(t.editorBg, t.warn, dark ? 0.16 : 0.12)], 4.5),
    '--err-bg': mix(t.editorBg, t.error, dark ? 0.16 : 0.1),
    '--info-bg': mix(t.editorBg, t.accent, dark ? 0.16 : 0.1), '--info-ink': ensureFg(t.accent, [mix(t.editorBg, t.accent, dark ? 0.16 : 0.1)], 4.5),
    '--line': t.border, '--border-strong': ensureFg(mix(t.border, t.text, 0.3), [t.editorBg, t.appBg], 3),
    '--focus': t.focus,
    '--surface': dark ? mix(t.editorBg, '#FFFFFF', 0.045) : t.editorBg,
    '--hover': mix(t.appBg, t.text, dark ? 0.1 : 0.07), '--chrome-2': mix(t.appBg, t.text, dark ? 0.1 : 0.07),
    '--pressed': mix(t.appBg, t.text, dark ? 0.16 : 0.12),
    '--scope': rgba(t.accent, dark ? 0.12 : 0.07), '--bm-line': rgba(t.accent, dark ? 0.1 : 0.06),
    '--md-head': ensureFg(dark ? mix(t.accent, t.text, 0.35) : mix(t.accent, t.text, 0.3), [t.editorBg, t.activeLine], 4.5),
    '--code-bg': mix(t.editorBg, t.text, dark ? 0.07 : 0.045),
    '--code-line': rgba(t.text, dark ? 0.07 : 0.045),
    '--guide': mix(t.editorBg, t.text, dark ? 0.16 : 0.12),
    ...synVars(t, dark),
    '--shadow': dark ? '0 10px 30px rgba(0,0,0,.5), 0 1px 3px rgba(0,0,0,.45)' : '0 10px 30px rgba(20,30,45,.14), 0 1px 3px rgba(20,30,45,.10)',
    '--backdrop': dark ? 'rgba(0,0,0,.5)' : 'rgba(20,28,40,.28)'
  };
  return { vars: v, dark };
}

// 구문 강조 색(태그 종류별) — 편집 배경·현재 줄·코드 배경에서 모두 4.5:1 이상
function synVars(t, dark) {
  const code = mix(t.editorBg, t.text, dark ? 0.07 : 0.045);
  const bgs = [t.editorBg, t.activeLine, code];
  const f = (c) => ensureFg(c, bgs, 4.6);
  return {
    '--syn-heading': f(dark ? mix(t.accent, t.text, 0.35) : mix(t.accent, t.text, 0.3)),
    '--syn-link': f(t.accent), '--syn-url': f(mix(t.accent, t.text, 0.45)),
    '--syn-code': f(dark ? '#F2A3B8' : '#B1365B'), '--syn-list': f(t.accent2),
    '--syn-quote': f(t.text2), '--syn-mark': ensureFg(mix(t.text, t.editorBg, 0.5), bgs, 3.2),
    '--syn-tag': f(dark ? '#7FB0FF' : '#1F5FBF'), '--syn-attr': f(dark ? '#E8B06A' : '#9A4A12'),
    '--syn-value': f(dark ? '#8FD19E' : '#1E7A3C'), '--syn-comment': f(mix(t.text, t.editorBg, 0.45)),
    '--syn-other': f(dark ? '#B8C2CC' : '#5A6573'),
    '--syn-keyword': f(dark ? '#D3A6FF' : '#8B2FC9'), '--syn-func': f(dark ? '#6FD3E8' : '#0B6E8A'),
    '--syn-number': f(dark ? '#FFB074' : '#B5420C'), '--syn-prop': f(dark ? '#9CDCFE' : '#1F3F8F')
  };
}

// 대비 점검 항목
export function contrastReport(t) {
  const { vars } = deriveVars(t);
  const rows = [
    ['기본 텍스트 / 편집 배경', 'text', t.text, t.editorBg, 4.5],
    ['기본 텍스트 / 현재 줄', 'activeLine', t.text, t.activeLine, 4.5, 'bg'],
    ['보조 텍스트 / 툴바 배경', 'text2', t.text2, t.toolbarBg, 4.5],
    ['보조 텍스트 / 사이드바 배경', 'text2', t.text2, t.sidebarBg, 4.5],
    ['보조 텍스트 / 상태 표시줄', 'text2', t.text2, t.statusBg, 4.5],
    ['강조색 글자 / 편집 배경', 'accent', t.accent, t.editorBg, 4.5],
    ['보조 강조색 / 편집 배경', 'accent2', t.accent2, t.editorBg, 4.5],
    ['선택 텍스트 / 선택 영역', 'selBg', t.selText, t.selBg, 4.5, 'bg'],
    ['검색 결과 글자 / 바탕', 'match', vars['--match-ink'], t.match, 4.5, 'bg'],
    ['현재 검색 결과 글자 / 바탕', 'matchCur', vars['--match-cur-ink'], t.matchCur, 4.5, 'bg'],
    ['기본 텍스트 / 바꾸기 미리보기', 'replacePreview', t.text, t.replacePreview, 4.5, 'bg'],
    ['경고 / 편집 배경', 'warn', t.warn, t.editorBg, 4.5],
    ['오류 / 편집 배경', 'error', t.error, t.editorBg, 4.5],
    ['성공 / 편집 배경', 'success', t.success, t.editorBg, 4.5],
    ['포커스 표시 / 편집 배경', 'focus', t.focus, t.editorBg, 3],
    ['포커스 표시 / 앱 배경', 'focus', t.focus, t.appBg, 3],
    ['버튼 글자 / 강조색', 'accent', vars['--accent-ink'], t.accent, 4.5, 'bg']
  ];
  return rows.map(([label, key, fg, bg, need, kind]) => ({ label, key, fg, bg, need, kind: kind || 'fg', ratio: contrast(fg, bg), ok: contrast(fg, bg) >= need - 0.005 }));
}
// 대비 부족 항목의 추천 색
export function suggestFix(t, row) {
  if (row.kind === 'bg') {
    if (row.key === 'accent') return ensureFg(t.accent, [t.editorBg], 4.5);
    return ensureBg(t[row.key], row.fg, row.need + 0.1, t.editorBg);
  }
  return ensureFg(t[row.key], [row.bg], row.need + 0.1);
}

// ---------- 기본 테마 10종 ----------
const BASES = [
  { id: 'pure-white', name: 'Pure White', cat: 'light', mood: '깨끗하고 전문적', bg: '#FFFFFF', text: '#202733', accent: '#3468D8' },
  { id: 'soft-ivory', name: 'Soft Ivory', cat: 'light', mood: '편안한 종이 느낌', bg: '#FAF8F3', text: '#302E2A', accent: '#91633F' },
  { id: 'nordic-blue', name: 'Nordic Blue', cat: 'light', mood: '차분한 북유럽 스타일', bg: '#F3F7FB', text: '#24354A', accent: '#376C9F' },
  { id: 'mint-breeze', name: 'Mint Breeze', cat: 'light', mood: '산뜻하고 부드러운 느낌', bg: '#F4FAF7', text: '#243B33', accent: '#247A63' },
  { id: 'rose-paper', name: 'Rose Paper', cat: 'light', mood: '세련되고 따뜻한 느낌', bg: '#FFF7F8', text: '#402E36', accent: '#A34F74' },
  { id: 'slate-dark', name: 'Slate Dark', cat: 'dark', mood: '차분한 전문가용 다크', bg: '#1E232B', text: '#E5E9F0', accent: '#81A6E8' },
  { id: 'midnight-navy', name: 'Midnight Navy', cat: 'dark', mood: '고급스러운 남색 다크', bg: '#151C2B', text: '#E6ECF7', accent: '#7C9FFF' },
  { id: 'deep-forest', name: 'Deep Forest', cat: 'dark', mood: '눈이 편안한 녹색 다크', bg: '#192520', text: '#E1EBE4', accent: '#81BE9E' },
  { id: 'graphite', name: 'Graphite', cat: 'dark', mood: '절제된 흑연색', bg: '#202124', text: '#E7E7E7', accent: '#A6ADBB' },
  { id: 'high-contrast', name: 'High Contrast', cat: 'special', mood: '접근성 중심', bg: '#101010', text: '#FFFFFF', accent: '#FFD447',
    appBg: '#000000', toolbarBg: '#000000', sidebarBg: '#000000', statusBg: '#000000', tabInactiveBg: '#000000', tabActiveBg: '#101010',
    text2: '#E6E6E6', border: '#BDBDBD', selBg: '#FFD447', selText: '#000000', match: '#00E5FF', matchCur: '#FF9F1C', activeLine: '#262626',
    focus: '#FFD447', accent2: '#8BE9FD', replacePreview: '#1B5E20' }
];
export const BUILTIN = BASES.map(b => ({ id: b.id, name: b.name, cat: b.cat, mood: b.mood, tokens: buildTokens(b), builtin: true }));
export const CATS = [['light', '라이트'], ['dark', '다크'], ['special', '특수'], ['custom', '사용자 정의']];
export const isDarkTheme = (th) => isDarkBg(th.tokens.editorBg);
