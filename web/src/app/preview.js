// 마크다운·HTML 미리보기 — 편집 창 옆(또는 미리보기만)에 iframe으로 표시
import { Marked } from 'marked';
import { tildeRule } from './mdrules.js';
import { openSaved } from './core.js';
import { themeById } from './appearance.js';
import { marksToHtml } from './tools/marks.js';
import { mathExtension } from './tools/math.js';
import { citeActive, processCitations } from './tools/cite.js';
import { assetOf, rewriteAssetSrc } from './tools/assets.js';
import { prepSymbolLines } from './tools/parasym.js';
import { followLink } from './tools/notion.js';
import { deriveVars } from './themes.js';
import { EditorSelection } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { app, on, emit, docById, getText, persistSoon, exportFile } from './core.js';
import { settings, saveSettings } from './store.js';
import { native } from './native.js';
import { h, debounce, toast, keyLabel } from './util.js';
import { icon } from './icons.js';
import { popup as popupMenu } from './find.js';
import { canPreviewLang } from './syntax.js';
import { mermaidSvg, renderDiagram, pngDataUrl, asciiToPng, svgToPng } from './export/diagram.js';
import { buildBlocks, isAsciiDiagram, normalizeListIndent } from './export/model.js';
import { isCapApp, capClipWrite } from './capapp.js';
import { exportBlocks, decideKind, KIND_LABEL, blocksToHtml } from './export/pipeline.js';
import { hwpxStyleOpts, currentTableBorder, currentBullets, currentLineRule } from './hwpxstyles.js';

const marked = new Marked({ gfm: true });
marked.use(mathExtension);   // $…$ 수식
marked.use(tildeRule);   // 취소선은 ~~두 개~~만

// 마크다운을 최상위 블록마다 원본 줄 번호(data-line)를 달아 렌더링
// ‘#제목’처럼 # 뒤에 띄어쓰기가 없어도 제목으로(코드 블록 안은 그대로, 줄 수는 그대로)
export function loosenHeadings(text) {
  let fence = null;
  return text.split('\n').map(l => {
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(l);
    if (f) { if (!fence) fence = f[1][0]; else if (f[1][0] === fence) fence = null; return l; }
    return fence ? l : l.replace(/^(\s{0,3}#{1,6})(?=[^\s#])/, '$1 ');
  }).join('\n');
}

export function renderMarkdown(text, { breaks = false, loose = settings.looseHeading, lineRule = currentLineRule() } = {}) {
  if (citeActive()) text = processCitations(text).text;   // [@키] 인용
  text = prepSymbolLines(text);   // 문단기호 줄: 들여쓰기·줄 나눔 지키기
  if (loose) text = loosenHeadings(text);
  text = normalizeListIndent(text);
  text = marksToHtml(text);   // <파랑>…</파랑> 글자 색
  // 줄 나눔 규칙: 'line'·'raw'면 붙은 줄도 따로 문단으로 보여 줌(내보내기와 같게)
  const perLine = lineRule === 'line' || lineRule === 'raw';
  if (perLine) breaks = true;
  const tokens = marked.lexer(text, { ...marked.defaults, gfm: true, breaks });
  let line = 1, out = '';
  for (const tok of tokens) {
    const raw = tok.raw || '';
    if (tok.type === 'code' && /^mermaid$/i.test((tok.lang || '').trim())) {
      out += `<div class="blk" data-line="${line}"><div class="mermaid-box" data-mmd="${encodeURIComponent(tok.text)}">순서도를 그리는 중…</div></div>`;
    } else if (tok.type === 'code' && isAsciiDiagram(tok.text)) {
      out += `<div class="blk" data-line="${line}"><div class="ascii-box" data-txt="${encodeURIComponent(tok.text)}"><pre>${tok.text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</pre></div></div>`;
    } else if (tok.type === 'space') {
      const n = lineRule === 'raw' ? Math.max(0, (raw.match(/\n/g) || []).length - 1) : 0;
      if (n) out += `<div class="blk" data-line="${line}">${'<p class="pv-blank"><br></p>'.repeat(n)}</div>`;
    } else {
      const list = Object.assign([tok], { links: tokens.links });
      let html = marked.parser(list, { ...marked.defaults, gfm: true, breaks });
      if (perLine && (tok.type === 'paragraph' || tok.type === 'blockquote')) html = html.replace(/<br\s*\/?>\n?/g, '</p><p>');
      out += `<div class="blk" data-line="${line}">${html}</div>`;
    }
    line += (raw.match(/\n/g) || []).length;
  }
  // 문서에 들어 있는 그림(assets/…)은 실제 그림 주소로
  const ad = app.panes && app.panes[app.focused] ? docById(app.panes[app.focused].docId) : null;
  out = out.replace(/\[(질문|답변|메모|결정|할 일|완료)\]/g, (m, k) => `<span class="mtag mtag-${({ 질문: 'q', 답변: 'a', 메모: 'm', 결정: 'd', '할 일': 't', 완료: 'done' })[k]}">${k}</span>`);
  return rewriteAssetSrc(out, ad);
}

const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
// 구글독스 모양: 흰 종이, 검은 글자, 기본 제목 크기, 검은 테두리 표 — 붙여 넣었을 때와 비슷하게
function docsCss() {
  return `
:root{color-scheme:light}
html{background:${cssVar('--chrome')}}
body{background:#fff;color:#000;font-family:Arial,"Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR",sans-serif;font-size:11pt;line-height:1.5;max-width:816px;margin:24px auto 30vh;padding:72px 72px 96px;box-sizing:border-box;min-height:1056px;box-shadow:0 1px 3px rgba(0,0,0,.18);word-wrap:break-word}
h1,h2,h3,h4,h5,h6{color:#000;font-weight:400;margin:20pt 0 6pt;line-height:1.3}
h1{font-size:20pt}h2{font-size:16pt}h3{font-size:14pt;color:#434343}h4{font-size:12pt;color:#666}h5,h6{font-size:11pt;color:#666}
.blk:first-child>:first-child{margin-top:0}
p,ul,ol,table,pre,blockquote{margin:0 0 10pt}
strong{font-weight:700}
a{color:#1155cc;text-decoration:underline}
code{font-family:inherit;font-size:inherit;background:none;padding:0;color:inherit}
pre{white-space:pre-wrap;font-family:inherit}
blockquote{margin-left:36pt;padding:0;color:#000}
table{border-collapse:collapse;max-width:100%}
th,td{border:1px solid #000;padding:5pt;vertical-align:top}
th{font-weight:700;background:none}
hr{border:0;border-top:1px solid #a0a0a0;margin:14pt 0}
img{max-width:100%}
ul,ol{padding-left:36pt}
.blk.flash{background:#fff3c4;transition:background 1s}
.mermaid-box,.ascii-box{text-align:center;margin:0 0 10pt;color:#666;font-size:10pt}.ascii-box img{max-width:100%}.ascii-box pre{text-align:left}.mermaid-box svg{max-width:100%;height:auto}.mermaid-box.err{color:#c00;text-align:left}
@media (max-width:860px){body{margin:0;padding:24px 20px 30vh;box-shadow:none;min-height:0}}`;
}
const MTAG_CSS = `.mtag{display:inline-block;font-size:.78em;font-weight:700;line-height:1.5;padding:0 .45em;border-radius:4px;margin-right:.2em;vertical-align:.08em;border:1px solid}
.mtag-q{color:#1d4ed8;background:#e8f0fe;border-color:#bcd0fb}.mtag-a{color:#0f766e;background:#e6f6f3;border-color:#b5e3da}.mtag-m{color:#6b4f12;background:#fdf6e3;border-color:#ecd9a4}
.mtag-d{color:#7c2d12;background:#fdece4;border-color:#f3c3ab}.mtag-t{color:#5b21b6;background:#f1ebfd;border-color:#d5c4f7}.mtag-done{color:#4b5563;background:#eef0f2;border-color:#d1d5db;text-decoration:line-through}`;
function previewCss() {
  if ((settings.previewStyle || 'docs') === 'docs') return docsCss();
  const v = (n) => cssVar(n);
  return `
:root{color-scheme:${document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'}}
html,body{margin:0;background:${v('--bg')};color:${v('--ink')}}
body{font-family:${v('--ed-font')};font-size:${v('--ed-size')};line-height:${v('--ed-lh')};padding:28px 36px 30vh;max-width:860px;margin:0 auto;word-wrap:break-word;-webkit-font-smoothing:antialiased}
h1,h2,h3,h4,h5,h6{color:${v('--syn-heading')};line-height:1.35;margin:1.6em 0 .6em;font-weight:700}
h1{font-size:1.75em;padding-bottom:.3em;border-bottom:1px solid ${v('--line')}}
h2{font-size:1.4em;padding-bottom:.25em;border-bottom:1px solid ${v('--line')}}
h3{font-size:1.18em}h4{font-size:1.05em}h5,h6{font-size:1em;color:${v('--ink-2')}}
.blk:first-child>:first-child{margin-top:0}
p,ul,ol,table,pre,blockquote,dl{margin:0 0 1em}
a{color:${v('--syn-link')};text-underline-offset:3px}
code{font-family:${v('--font-mono')};font-size:.9em;background:${v('--code-bg')};padding:.1em .35em;border-radius:4px;color:${v('--syn-code')}}
pre{background:${v('--code-bg')};padding:12px 16px;border-radius:8px;overflow:auto;line-height:1.5}
pre code{background:none;padding:0;color:${v('--ink')}}
blockquote{margin-left:0;padding:10px 16px;background:${v('--code-bg')};border-radius:8px;color:${v('--ink-2')}}
blockquote>:last-child{margin-bottom:0}
table{border-collapse:collapse;display:block;overflow:auto;max-width:100%}
th,td{border:1px solid ${v('--line')};padding:6px 12px}
th{background:${v('--code-bg')};font-weight:700}
tr:nth-child(2n) td{background:${v('--active-line')}}
hr{border:0;border-top:1px solid ${v('--line')};margin:1.8em 0}
img{max-width:100%}
.ascii-box{text-align:center;margin:0 0 1em}.ascii-box pre{text-align:left}.ascii-box img{max-width:100%;background:#fff;border-radius:8px}
.mermaid-box{text-align:center;margin:0 0 1em;color:${v('--ink-2')}}.mermaid-box svg{max-width:100%;height:auto;background:#fff;border-radius:8px;padding:8px}.mermaid-box.err{color:${v('--err')};text-align:left}
ul,ol{padding-left:1.6em}li+li{margin-top:.25em}
input[type=checkbox]{margin-right:.4em}
mark{background:${v('--match')};color:${v('--match-ink')}}
.blk.flash{background:${v('--accent-soft')};transition:background 1s}
::selection{background:${v('--sel')};color:${v('--sel-text')}}`;
}

function baseHref(doc) {
  if (!native || !doc.handle || !doc.handle.native) return '';
  const dir = doc.handle.path.replace(/[\\/][^\\/]*$/, '');
  return 'file:///' + encodeURI(dir.replace(/\\/g, '/').replace(/^\//, '')) + '/';
}

// 미리보기 종류: HTML 문서이거나 텍스트인데 HTML 문서처럼 시작하면 HTML, 마크다운·텍스트는 마크다운으로
const looksHtml = (t) => /^\s*(<!doctype html|<html[\s>]|<head[\s>]|<body[\s>])/i.test(t);
export function pvKind(d) {
  if (!d) return null;
  if (d.lang === 'html') return 'html';
  if (d.lang === 'markdown') return 'markdown';
  if (d.lang === 'text') return looksHtml(getText(d).slice(0, 400)) ? 'html' : 'markdown';
  return null;
}
export const canPreviewDoc = (d) => !!pvKind(d);

function buildSrc(doc) {
  const text = getText(doc);
  const base = baseHref(doc);
  if (pvKind(doc) === 'html') {
    if (!base || /<base[\s>]/i.test(text)) return text;
    return /<head[^>]*>/i.test(text) ? text.replace(/<head[^>]*>/i, (m) => m + `<base href="${base}">`) : `<base href="${base}">` + text;
  }
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8">${base ? `<base href="${base}">` : ''}<style>${previewCss()}${MTAG_CSS}</style></head><body class="md">${renderMarkdown(text, { breaks: settings.previewBreaks })}</body></html>`;
}

// ---------- 미리보기 확대·축소 ----------
export const PV_ZOOMS = [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300];
export const pvZoom = () => Math.max(50, Math.min(300, settings.previewZoom || 100));
// 본문(body)에 zoom을 걸어 글자·그림·표가 함께 커지고, 스크롤 위치 계산은 그대로 맞음
function applyZoom(pane) {
  const pv = pane.pv; if (!pv || !pv.frame) return;
  let doc; try { doc = pv.frame.contentDocument; } catch { return; }
  if (!doc || !doc.body) return;
  const se = doc.scrollingElement, old = parseFloat(doc.body.style.zoom || '1') || 1, z = pvZoom() / 100;
  if (Math.abs(old - z) < 0.001) return;
  const ratio = se ? se.scrollTop / Math.max(1, se.scrollHeight - se.clientHeight) : 0;
  doc.body.style.zoom = String(z);
  if (se) se.scrollTop = ratio * (se.scrollHeight - se.clientHeight);
}
export function setPreviewZoom(z) {
  settings.previewZoom = Math.max(50, Math.min(300, Math.round(z))); saveSettings();
  for (const p of app.panes) if (p.pv && p.pv.frame) { applyZoom(p); if (p.pv.zoomLabel) p.pv.zoomLabel.textContent = pvZoom() + '%'; }
  // 스크립트를 실행하는 HTML 미리보기는 다른 출처라 다시 그림
  for (const p of app.panes) if (p.pv && p.pv.frame && p.pv.frame.getAttribute('sandbox') !== 'allow-same-origin') { p.pv.key = null; updatePreview(p); }
}
export const previewZoomStep = (dir) => { const z = pvZoom(); setPreviewZoom(dir > 0 ? (PV_ZOOMS.find(x => x > z) || 300) : ([...PV_ZOOMS].reverse().find(x => x < z) || 50)); };
const zoomStyle = () => pvZoom() === 100 ? '' : `<style id="lulu-zoom">body{zoom:${pvZoom() / 100}}</style>`;

// ---------- 창(pane)마다 미리보기 영역 ----------
export function setupPreview(pane) {
  const pv = pane.pv = {};
  pv.split = h('div.pv-split', { role: 'separator', title: '끌어서 너비 조절' });
  pv.frameWrap = h('div.pv-frame');
  pv.bar = h('div.pv-bar');
  pv.el = h('section.preview', { 'aria-label': '미리보기' }, pv.bar, pv.frameWrap);
  pane.body.append(pv.split, pv.el);
  pv.split.addEventListener('mousedown', (e) => {
    e.preventDefault();
    document.body.classList.add('resizing');
    const move = (ev) => { const r = pane.body.getBoundingClientRect(); settings.previewRatio = Math.max(0.2, Math.min(0.8, 1 - (ev.clientX - r.left) / r.width)); applyLayout(pane); };
    const up = () => { document.removeEventListener('mousemove', move); document.removeEventListener('mouseup', up); document.body.classList.remove('resizing'); saveSettings(); pane.view.requestMeasure(); };
    document.addEventListener('mousemove', move); document.addEventListener('mouseup', up);
  });
  pane.view.scrollDOM.addEventListener('scroll', () => syncScroll(pane), { passive: true });
  updatePreview(pane);
}

function applyLayout(pane) {
  const d = docById(pane.docId);
  const mode = d && canPreviewDoc(d) ? d.preview : null;
  pane.el.dataset.preview = mode || '';
  pane.pv.el.style.flexBasis = mode === 'side' ? (settings.previewRatio * 100) + '%' : '';
}

function bar(pane, d) {
  const b = (ic, label, title, fn, pressed) => h('button.pv-btn', { type: 'button', title, 'aria-label': title, 'aria-pressed': pressed === undefined ? null : String(!!pressed), onclick: (e) => fn(e) }, icon(ic, 15), label ? h('span', label) : null);
  const isMd = pvKind(d) === 'markdown';
  pane.pv.bar.replaceChildren(...[
    h('span.pv-title', isMd ? (d.lang === 'text' ? '마크다운으로 미리보기' : '마크다운 미리보기') : 'HTML 미리보기'),
    b('file', '구글독스 모양', '구글 문서에 붙여 넣었을 때와 비슷한 모양(흰 종이·검은 글자·검은 테두리 표)으로 보기', () => { settings.previewStyle = (settings.previewStyle || 'docs') === 'docs' ? 'theme' : 'docs'; saveSettings(); for (const p of app.panes) if (p.pv) p.pv.key = null; emit('preview'); }, (settings.previewStyle || 'docs') === 'docs'),
    isMd ? b('wrap', '줄바꿈 그대로', '원문의 줄바꿈을 미리보기에도 그대로 반영', () => { settings.previewBreaks = !settings.previewBreaks; saveSettings(); emit('preview'); }, settings.previewBreaks) : null,
    !isMd ? b('alert', '스크립트 실행', 'HTML 안의 스크립트를 실행합니다(믿을 수 있는 파일만)', () => { d.previewScripts = !d.previewScripts; emit('preview'); }, d.previewScripts) : null,
    b('newline', '스크롤 맞춤', '편집 창 스크롤에 맞춰 미리보기도 이동', () => { settings.previewSync = !settings.previewSync; saveSettings(); emit('preview'); }, settings.previewSync),
    h('span.spacer'),
    h('span.pv-zoom', { role: 'group', 'aria-label': '미리보기 확대·축소' },
      h('button.pv-btn.pv-zoom-btn', { type: 'button', title: '미리보기 축소 (미리보기 안에서 Ctrl+마우스 휠 또는 Ctrl+-)', 'aria-label': '미리보기 축소', onclick: () => previewZoomStep(-1) }, '−'),
      pane.pv.zoomLabel = h('button.pv-btn.pv-zoom-val', { type: 'button', title: '누르면 100%로', 'aria-label': '미리보기 확대 비율, 누르면 100%로', onclick: () => setPreviewZoom(100) }, pvZoom() + '%'),
      h('button.pv-btn.pv-zoom-btn', { type: 'button', title: '미리보기 확대 (미리보기 안에서 Ctrl+마우스 휠 또는 Ctrl+=)', 'aria-label': '미리보기 확대', onclick: () => previewZoomStep(1) }, '+')),
    b('files', '구글독스용 복사', '글자·제목·목록·표만 복사합니다. 색·배경·그림은 빠지고 구글 문서 기본 스타일을 따릅니다', () => copyDocForDocs(docById(pane.docId), pane)),
    isMd ? b('file', 'HWPX', '한글(HWPX) 파일로 내보내기 — 표·그림 너비 ' + (settings.exportWidthMm || 155) + 'mm', () => exportDoc(d, 'hwpx')) : null,
    isMd ? b('file', 'DOCX', '워드(DOCX) 파일로 내보내기 — 표·그림 너비 ' + (settings.exportWidthMm || 155) + 'mm', () => exportDoc(d, 'docx')) : null,
    isMd ? b('file', 'PDF', 'PDF로 저장 — 색: ' + (PRINT_COLORS.find(x => x[0] === (settings.printColors || 'mono')) || PRINT_COLORS[0])[1] + ' (설정 > 내보내기에서 바꿈)', () => printDoc(d, { pdf: true })) : null,
    b('more', '', '더보기 — HTML·PNG·PDF 저장, 인쇄', (e) => moreMenu(pane, e)),
    b('focus', '', d.preview === 'only' ? '편집 창과 나란히 보기' : '미리보기만 크게 보기', () => setPreview(d, d.preview === 'only' ? 'side' : 'only')),
    b('x', '', '미리보기 닫기 (' + keyLabel('Alt-KeyP') + ')', () => setPreview(d, null))].filter(Boolean));
}

export function updatePreview(pane) {
  if (!pane.pv) return;
  applyLayout(pane);
  const d = docById(pane.docId);
  const pv = pane.pv;
  if (!d || !canPreviewDoc(d) || !d.preview) { pv.key = null; if (pv.frame) { pv.frame.remove(); pv.frame = null; } return; }
  bar(pane, d);
  const scripts = pvKind(d) === 'html' && !!d.previewScripts;
  const sandbox = scripts ? 'allow-scripts allow-popups allow-modals' : 'allow-same-origin';
  if (!pv.frame || pv.frame.getAttribute('sandbox') !== sandbox) {
    if (pv.frame) pv.frame.remove();
    pv.frame = h('iframe.pv-iframe', { title: '미리보기', sandbox, referrerpolicy: 'no-referrer' });
    pv.frameWrap.append(pv.frame);
    pv.frame.addEventListener('load', () => onFrameLoad(pane));
  }
  let src = buildSrc(d);
  if (scripts && zoomStyle()) src = /<\/head>/i.test(src) ? src.replace(/<\/head>/i, zoomStyle() + '</head>') : zoomStyle() + src;
  const key = d.id + '|' + sandbox + '|' + src.length + '|' + hashStr(src);
  if (key === pv.key) return;
  pv.key = key;
  pv.keepTop = pv.frame.contentWindow && !scripts ? safeScrollTop(pv.frame) : 0;
  pv.frame.srcdoc = src;
}
const hashStr = (s) => { let x = 0; for (let i = 0; i < s.length; i += Math.max(1, s.length >> 12)) x = (x * 31 + s.charCodeAt(i)) | 0; return x; };
const safeScrollTop = (f) => { try { return f.contentDocument.scrollingElement.scrollTop; } catch { return 0; } };

function onFrameLoad(pane) {
  const pv = pane.pv, f = pv.frame;
  let doc;
  try { doc = f.contentDocument; } catch { return; } // 스크립트 허용 모드는 다른 출처
  if (!doc) return;
  if (pvZoom() !== 100 && doc.body) doc.body.style.zoom = String(pvZoom() / 100);
  if (pv.keepTop) doc.scrollingElement.scrollTop = pv.keepTop;
  doc.addEventListener('wheel', (e) => { if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault(); previewZoomStep(e.deltaY < 0 ? 1 : -1); }, { passive: false });
  doc.addEventListener('keydown', (e) => { if (!(e.ctrlKey || e.metaKey) || e.altKey) return; if (e.key === '=' || e.key === '+') { e.preventDefault(); previewZoomStep(1); } else if (e.key === '-') { e.preventDefault(); previewZoomStep(-1); } else if (e.key === '0') { e.preventDefault(); setPreviewZoom(100); } });
  syncScroll(pane, true);
  // 글자 그림은 격자에 맞춘 그림으로(내보내기와 같은 모양)
  doc.querySelectorAll('.ascii-box[data-txt]').forEach(async (box) => {
    try { const r = await asciiToPng(decodeURIComponent(box.dataset.txt)); const im = doc.createElement('img'); im.src = pngDataUrl(r.png); im.style.width = Math.round(r.w / 2) + 'px'; im.alt = '그림'; box.replaceChildren(im); box.classList.add('done'); } catch {}
  });
  // 순서도(mermaid) 그리기
  doc.querySelectorAll('.mermaid-box[data-mmd]').forEach(async (box) => {
    try { box.innerHTML = await mermaidSvg(decodeURIComponent(box.dataset.mmd)); box.classList.add('done'); }
    catch (e) { box.classList.add('err'); box.textContent = '순서도 문법 오류: ' + (e.message || e).toString().split('\n')[0]; }
  });
  // 링크는 미리보기 밖(기본 브라우저)에서 열기
  doc.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    const href = a.getAttribute('href');
    e.preventDefault();
    if (href.startsWith('#')) { const t = doc.getElementById(decodeURIComponent(href.slice(1))) || doc.querySelector(`[name="${href.slice(1)}"]`); if (t) t.scrollIntoView({ block: 'start' }); }
    else if (/^https?:/i.test(href)) followLink(href, docById(pane.docId));   // 노션 페이지 링크는 앱 안에서 엶
    else if (/^mailto:/i.test(href)) window.open(href, '_blank', 'noopener');
  });
  // 더블클릭한 곳의 원문 줄로 이동
  doc.addEventListener('dblclick', (e) => {
    const blk = e.target.closest && e.target.closest('[data-line]');
    if (!blk) return;
    const v = pane.view, line = Math.min(+blk.dataset.line, v.state.doc.lines);
    const pos = v.state.doc.line(line).from;
    v.dispatch({ selection: EditorSelection.cursor(pos), effects: EditorView.scrollIntoView(pos, { y: 'start', yMargin: 40 }) });
    v.focus();
  });
}

// 편집 창 → 미리보기 스크롤 맞춤
function syncScroll(pane, force) {
  const pv = pane.pv;
  if (!pv || !pv.frame || !settings.previewSync) return;
  const d = docById(pane.docId);
  if (!d || !d.preview || d.preview === 'only') return;
  let doc;
  try { doc = pv.frame.contentDocument; } catch { return; }
  if (!doc || !doc.body) return;
  const v = pane.view, sc = v.scrollDOM, se = doc.scrollingElement;
  if (pvKind(d) === 'markdown') {
    const top = sc.scrollTop;
    const line = v.state.doc.lineAt(v.lineBlockAtHeight(top).from).number;
    const blks = [...doc.querySelectorAll('.blk[data-line]')];
    if (!blks.length) return;
    let i = 0;
    while (i + 1 < blks.length && +blks[i + 1].dataset.line <= line) i++;
    const a = blks[i], b = blks[i + 1];
    const ya = a.getBoundingClientRect().top + se.scrollTop;
    let y = ya;
    if (b && +b.dataset.line > +a.dataset.line) {
      const yb = b.getBoundingClientRect().top + se.scrollTop;
      y = ya + (yb - ya) * Math.min(1, (line - +a.dataset.line) / (+b.dataset.line - +a.dataset.line));
    }
    if (top < 5) y = 0;
    se.scrollTop = Math.max(0, y - 20);
  } else {
    const r = sc.scrollTop / Math.max(1, sc.scrollHeight - sc.clientHeight);
    se.scrollTop = r * (se.scrollHeight - se.clientHeight);
  }
}

// ---------- 내보내기 ----------
function frameDoc(pane) { try { return pane.pv.frame && pane.pv.frame.contentDocument; } catch { return null; } }
const stem = (name) => name.replace(/\.[^.]+$/, '') || '문서';
function standaloneHtml(pane) {
  const d = docById(pane.docId);
  if (pvKind(d) === 'html') return getText(d);
  const fd = frameDoc(pane);
  if (fd) return '<!doctype html>\n' + fd.documentElement.outerHTML;
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${stem(d.name).replace(/</g, '&lt;')}</title><style>${previewCss()}</style></head><body class="md">${renderMarkdown(getText(d), { breaks: settings.previewBreaks })}</body></html>`;
}
// 구글독스용: 글자·제목·목록·표 구조만 남기고 색·배경·글꼴·그림은 뺌(서식은 구글독스 기본 스타일을 따름)
export function docsHtml(srcBody) {
  const root = srcBody.cloneNode(true);
  root.querySelectorAll('script,style,picture,video,audio,iframe,object,canvas,link,meta,base').forEach(n => n.remove());
  root.querySelectorAll('img:not([data-keep]),svg').forEach(n => n.remove());
  root.querySelectorAll('.blk').forEach(n => n.replaceWith(...n.childNodes));
  root.querySelectorAll('input[type=checkbox]').forEach(n => n.replaceWith(n.checked ? '☑ ' : '☐ '));
  root.querySelectorAll('pre').forEach(pre => {
    const p = document.createElement('p');
    pre.textContent.replace(/\n$/, '').split('\n').forEach((ln, i) => { if (i) p.append(document.createElement('br')); p.append(ln); });
    pre.replaceWith(p);
  });
  root.querySelectorAll('code,kbd,samp,mark').forEach(n => n.replaceWith(...n.childNodes));
  root.querySelectorAll('*').forEach(el => { for (const at of [...el.attributes]) if (!(el.tagName === 'A' && at.name === 'href') && !((el.tagName === 'TD' || el.tagName === 'TH') && /^(colspan|rowspan)$/.test(at.name)) && !(el.tagName === 'IMG' && /^(src|width|height|alt)$/.test(at.name)) && !(el.tagName === 'P' && at.name === 'align')) el.removeAttribute(at.name); });
  const wPt = Math.round((settings.exportWidthMm || 155) / 25.4 * 72 * 10) / 10;
  root.querySelectorAll('table').forEach(t => { t.setAttribute('style', `border-collapse:collapse;width:${wPt}pt`); t.setAttribute('border', '1'); t.setAttribute('width', String(Math.round(wPt / 72 * 96))); });
  root.querySelectorAll('img').forEach(im => { im.setAttribute('style', `width:${wPt}pt`); });
  const tb = currentTableBorder();
  const bd = tb === 'none' ? 'border:none' : tb === 'horizontal' ? 'border:none;border-top:1px solid #000000;border-bottom:1px solid #000000' : 'border:1px solid #000000';
  root.querySelectorAll('td,th').forEach(c => c.setAttribute('style', `${bd};padding:4px 8px;vertical-align:top`));
  if (tb !== 'all') root.querySelectorAll('table').forEach(t => t.removeAttribute('border'));
  root.querySelectorAll('th').forEach(c => c.setAttribute('style', c.getAttribute('style') + ';font-weight:bold'));
  return root.innerHTML.replace(/<!--[\s\S]*?-->/g, '').trim();
}
// 순서도·글자 그림을 PNG 그림으로 바꿔 넣기(너비는 내보내기 너비)
async function diagramsToImages(body) {
  const wPx = Math.round((settings.exportWidthMm || 155) / 25.4 * 96);
  const put = (el, r) => { const im = document.createElement('img'); im.src = pngDataUrl(r.png); im.width = wPx; im.height = Math.round(wPx * r.h / r.w); im.alt = '그림'; im.setAttribute('data-keep', '1'); const p = document.createElement('p'); p.append(im); el.replaceWith(p); };
  for (const box of [...body.querySelectorAll('.mermaid-box[data-mmd]')]) { try { put(box, await renderDiagram('mermaid', decodeURIComponent(box.dataset.mmd))); } catch { box.remove(); } }
  for (const box of [...body.querySelectorAll('.ascii-box[data-txt]')]) { try { put(box, await asciiToPng(decodeURIComponent(box.dataset.txt))); } catch { box.remove(); } }
  for (const pre of [...body.querySelectorAll('pre')]) { const t = pre.textContent; if (isAsciiDiagram(t)) { try { put(pre, await asciiToPng(t)); } catch {} } }
}
// 미리보기가 없는 문서(텍스트 등)도 내용을 해석해 구글독스용으로 복사
export async function copyDocForDocs(d, pane) {
  let div = null;
  try {
    const { blocks, kind } = await exportBlocks(getText(d), { loadImage: imageLoader(d), lang: d.lang, mode: settings.exportParse || 'auto', renderDiagram, loose: settings.looseHeading, loosen: loosenHeadings, breaks: !!settings.previewBreaks, captions: captionOpts(), lineRule: currentLineRule() });
    div = document.createElement('div');
    div.innerHTML = blocksToHtml(blocks, { imgUrl: pngDataUrl, widthPx: Math.round((settings.exportWidthMm || 155) / 25.4 * 96) });
    const html = docsHtml(div);
    const plain = div.innerText || div.textContent;
    await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([`<meta charset="utf-8">${html}`], { type: 'text/html' }), 'text/plain': new Blob([plain], { type: 'text/plain' }) })]);
    toast(`‘${KIND_LABEL[kind]}’로 읽어 구글독스용으로 복사했습니다`, { kind: 'ok', ms: 3500 });
  } catch (e) { if (isCapApp) { try { await capClipWrite(div && (div.innerText || div.textContent) || ''); toast('이 기기에서는 서식 복사가 안 되어 글자만 복사했습니다', { kind: 'warn', ms: 3500 }); return; } catch {} } toast('복사하지 못했습니다: ' + (e.message || e), { kind: 'error' }); }
}
async function copyForDocs(pane) {
  const d = docById(pane.docId);
  const fd = frameDoc(pane);
  let body;
  if (fd) body = fd.body.cloneNode(true);
  else { body = document.createElement('div'); body.innerHTML = pvKind(d) === 'html' ? getText(d) : renderMarkdown(getText(d), { breaks: settings.previewBreaks }); }
  await diagramsToImages(body);
  const html = docsHtml(body);
  const tmp = document.createElement('div'); tmp.innerHTML = html;
  const plain = tmp.innerText || tmp.textContent;
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([`<meta charset="utf-8">${html}`], { type: 'text/html' }), 'text/plain': new Blob([plain], { type: 'text/plain' }) })]);
    toast('구글독스용으로 복사했습니다. 구글 문서에 붙여 넣으면 제목·목록·표가 기본 스타일로 들어갑니다.', { kind: 'ok', ms: 4000 });
  } catch (e) { toast('복사하지 못했습니다: ' + e.message, { kind: 'error' }); }
}
async function saveHtml(pane) {
  const d = docById(pane.docId);
  await exportFile(stem(d.name) + '.html', standaloneHtml(pane), 'text/html');
}
export async function previewPngBlob(pane) {
  const fd = frameDoc(pane);
  if (!fd) throw new Error('스크립트 실행 모드에서는 이미지로 저장할 수 없습니다');
  const root = fd.documentElement;
  const w = Math.max(root.scrollWidth, 600), hgt = Math.min(root.scrollHeight, 30000);
  // 이미지 파일은 원본 안에 넣지 않으면 그려지지 않으므로 그대로 두고 글자·서식만 그림
  const xhtml = new XMLSerializer().serializeToString(root);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${hgt}"><foreignObject x="0" y="0" width="100%" height="100%">${xhtml}</foreignObject></svg>`;
  const img = new Image();
  await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('이미지로 바꾸지 못했습니다')); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); });
  const scale = Math.min(2, 16000 / hgt);
  const c = document.createElement('canvas');
  c.width = Math.round(w * scale); c.height = Math.round(hgt * scale);
  const ctx = c.getContext('2d');
  ctx.scale(scale, scale);
  ctx.fillStyle = cssVar('--bg'); ctx.fillRect(0, 0, w, hgt);
  ctx.drawImage(img, 0, 0);
  return await new Promise((res) => c.toBlob(res, 'image/png'));
}
async function savePng(pane) {
  const d = docById(pane.docId);
  try {
    const blob = await previewPngBlob(pane);
    await exportFile(stem(d.name) + '.png', blob, 'image/png');
  } catch (e) { toast(e.message, { kind: 'error' }); }
}
// ---------- 인쇄·PDF: 미리보기를 열지 않아도, 마크다운이 아니어도 됨 ----------
// 문서를 내보내기와 같은 방식으로 읽어(마크다운·일반 보고서·코드) A4 종이 모양 HTML을 만든다
// 문서 한 개의 본문 HTML(종이용)과 첫 제목
async function printBody(text, lang, { captions = true, doc = null } = {}) {
  if (citeActive()) text = processCitations(text).text;
  const { blocks } = await exportBlocks(text, { loadImage: imageLoader(doc), lang, mode: settings.exportParse || 'auto', renderDiagram, loose: settings.looseHeading, loosen: loosenHeadings, captions: captions ? captionOpts() : null, lineRule: currentLineRule() });
  const widthMm = Math.min(settings.exportWidthMm || 155, 170);
  const h1 = blocks.find(b => b.type === 'h');
  return { body: blocksToHtml(blocks, { imgUrl: pngDataUrl, widthPx: Math.round(widthMm / 25.4 * 96), print: true }), heading: h1 ? h1.runs.map(r => r.t).join('') : '' };
}
const escH = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// ---------- 그림 불러오기: data: 주소, 인터넷 주소(설치판은 앱이 직접 받음), 문서 옆 파일(설치판) ----------
const b64ToBytes = (b) => { const s = atob(b.replace(/\s/g, '')); const a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; };
async function rasterToPng(bytes, type) {
  const bmp = await createImageBitmap(new Blob([bytes], { type: type || 'image/png' }));
  const k = Math.min(1, 2400 / bmp.width);
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise(r => c.toBlob(r, 'image/png'));
  return { png: new Uint8Array(await blob.arrayBuffer()), w: c.width, h: c.height, natW: bmp.width, natH: bmp.height };
}
async function loadImg(src, d) {
  let bytes = null, type = '';
  src = String(src).trim().replace(/^<|>$/g, '');
  const own = assetOf(d, src);
  if (own) { bytes = own.bytes; type = own.type; }
  else if (/^data:/i.test(src)) { const m = /^data:([^;,]*)(;base64)?,([\s\S]*)$/i.exec(src); if (!m) return null; type = m[1]; bytes = m[2] ? b64ToBytes(m[3]) : new TextEncoder().encode(decodeURIComponent(m[3])); }
  else if (/^https?:\/\//i.test(src)) {
    if (native && native.netFetch) { const r = await native.netFetch(src); if (!r || !r.ok) return null; bytes = r.bytes instanceof Uint8Array ? r.bytes : new Uint8Array(r.bytes); type = r.type || ''; }
    else { try { const r = await fetch(src, { mode: 'cors' }); if (!r.ok) return null; bytes = new Uint8Array(await r.arrayBuffer()); type = r.headers.get('content-type') || ''; } catch { return null; } }
  } else {
    const dp = d && (d.path || (d.handle && d.handle.path));
    if (!(native && native.read) || !dp) return null;
    let p = decodeURI(src.replace(/^file:\/\/\/?/i, (m) => /^[a-zA-Z]:/.test(src.slice(m.length)) ? '' : '/'));
    if (!/^([a-zA-Z]:[\\/]|\/)/.test(p)) { const sep = dp.includes('\\') ? '\\' : '/'; p = dp.replace(/[\\/][^\\/]*$/, '') + sep + p.replace(/^\.[\\/]/, '').replace(/[\\/]/g, sep); }
    const r = await native.read(p); if (!r) return null; bytes = r.bytes instanceof Uint8Array ? r.bytes : new Uint8Array(r.bytes);
    if (/\.svg$/i.test(p)) type = 'image/svg+xml';
  }
  const head = new TextDecoder().decode(bytes.subarray(0, 400)).trim();
  if (/svg/i.test(type) || /\.svg(\?|#|$)/i.test(src) || /^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE[^>]*>\s*)?<svg/i.test(head)) { const svg = new TextDecoder().decode(bytes); const r = await svgToPng(svg, 2400); return { ...r, svg }; }
  return rasterToPng(bytes, type);
}
export function imageLoader(d) { const cache = new Map(); return (src) => { if (!cache.has(src)) cache.set(src, loadImg(src, d).catch(() => null)); return cache.get(src); }; }
// ---------- PDF·인쇄 색 구성 ----------
export const PRINT_COLORS = [['mono', '흑백 문서'], ['theme', '미리보기 색'], ['teal', '청록'], ['navy', '남색'], ['brown', '갈색'], ['green', '초록']];
const ACCENTS = { teal: '#0d5c6b', navy: '#1f3a68', brown: '#7a4a1e', green: '#2e6b3a' };
const mixHex = (a, b, t) => { const p = (x) => [1, 3, 5].map(i => parseInt(x.slice(i, i + 2), 16)); const x = p(a), y = p(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
const toHex = (c) => { c = String(c || '').trim().toLowerCase(); if (/^#[0-9a-f]{6}$/i.test(c)) return c; if (/^#[0-9a-f]{3}$/i.test(c)) return '#' + c.slice(1).split('').map(x => x + x).join(''); const m = /rgba?\(([^)]+)\)/.exec(c); if (m) { const [r, g, bb, al = 1] = m[1].split(',').map(Number); const k = (v) => Math.round(v * al + 255 * (1 - al)); return '#' + [k(r), k(g), k(bb)].map(v => v.toString(16).padStart(2, '0')).join(''); } return null; };
// 지금 테마의 밝은 색(어두운 테마를 쓰는 중이면 짝이 되는 밝은 테마)
function themeVars() {
  const dark = document.documentElement.dataset.theme === 'dark';
  if (!dark) return (n) => cssVar(n);
  const th = themeById(settings.lightTheme || 'pure-white') || themeById('pure-white');
  const vars = th ? deriveVars(th.tokens) : {};
  return (n) => vars[n] || cssVar(n);
}
export function printPalette(key = settings.printColors || 'mono') {
  if (key === 'theme') {
    const v = themeVars(), hx = (n, d) => toHex(v(n)) || d;
    const head = hx('--syn-heading', '#333333');
    return { key, head, head3: head, text: hx('--ink', '#222222'), text2: hx('--ink-2', '#555555'), border: hx('--line', '#cccccc'), thBg: hx('--code-bg', '#f2f2f2'), thText: hx('--ink', '#222222'), zebra: hx('--active-line', '#fafafa'), quoteBg: hx('--code-bg', '#f5f5f5'), codeBg: hx('--code-bg', '#f5f5f5'), rule: hx('--line', '#cccccc'), link: hx('--syn-link', '#1a5fb4') };
  }
  const ac = ACCENTS[key];
  if (ac) return { key, head: ac, head3: mixHex(ac, '#222222', 0.25), text: '#222222', text2: '#555555', border: mixHex(ac, '#ffffff', 0.62), thBg: mixHex(ac, '#ffffff', 0.86), thText: mixHex(ac, '#000000', 0.3), zebra: mixHex(ac, '#ffffff', 0.96), quoteBg: mixHex(ac, '#ffffff', 0.92), codeBg: mixHex(ac, '#ffffff', 0.94), rule: mixHex(ac, '#ffffff', 0.55), link: ac };
  return { key: 'mono', head: '#000000', head3: '#000000', text: '#000000', text2: '#444444', border: '#000000', thBg: '#f2f2f2', thText: '#000000', zebra: null, quoteBg: null, codeBg: '#f6f6f6', rule: null, link: 'inherit' };
}
function printCss(pal = printPalette()) {
  const tb = currentTableBorder(), line = `.5pt solid ${pal.border}`;
  const cell = tb === 'none' ? 'border:none' : tb === 'horizontal' ? `border:none;border-top:${line};border-bottom:${line}` : `border:${line}`;
  return `@page { size: A4; margin: 20mm 20mm 22mm; }
html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; color: ${pal.text}; background: #fff; font: 10.5pt/1.65 Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", "맑은 고딕", "Noto Sans KR", sans-serif; word-break: keep-all; overflow-wrap: anywhere; }
h1, h2, h3, h4, h5, h6 { line-height: 1.35; margin: 1.1em 0 .45em; break-after: avoid; page-break-after: avoid; color: ${pal.head}; }
h1 { font-size: 18pt; } h2 { font-size: 15pt; } h3 { font-size: 13pt; color: ${pal.head3}; } h4, h5, h6 { font-size: 11.5pt; color: ${pal.head3}; }
${pal.rule ? `h1, h2 { padding-bottom: .25em; border-bottom: .75pt solid ${pal.rule}; }` : ''}
section.doc > :first-child, section.doc > .doc-name + * { margin-top: 0; }
p { margin: 0 0 .55em; } ul, ol { margin: 0 0 .55em; padding-left: 1.6em; } li { margin: .1em 0; }
blockquote { margin: .6em 0; ${pal.quoteBg ? `padding: 8pt 12pt; background: ${pal.quoteBg}; border-radius: 6pt;` : 'padding-left: 1em;'} color: ${pal.text2}; break-inside: avoid; }
blockquote > :last-child { margin-bottom: 0; }
table { border-collapse: collapse; width: 100%; margin: .4em 0 .9em; font-size: 9.5pt; break-inside: auto; }
tr { break-inside: avoid; page-break-inside: avoid; }
th, td { ${cell}; padding: 3pt 6pt; vertical-align: top; text-align: left; }
th { background: ${pal.thBg}; color: ${pal.thText}; font-weight: 700; }
${pal.zebra ? `tbody tr:nth-child(2n) td { background: ${pal.zebra}; }` : ''}
pre { font: 9pt/1.5 D2Coding, Consolas, Menlo, monospace; background: ${pal.codeBg}; padding: 6pt 8pt; white-space: pre-wrap; margin: .4em 0 .8em; break-inside: avoid; ${pal.quoteBg ? 'border-radius: 6pt;' : ''} }
code { font-family: D2Coding, Consolas, Menlo, monospace; font-size: .92em; }
img { max-width: 100%; height: auto; break-inside: avoid; }
p.cap { font-weight: 700; text-align: center; break-after: avoid; ${pal.key !== 'mono' ? `color: ${pal.head3};` : ''} }
hr { border: 0; border-top: .5pt solid ${pal.rule || '#999'}; margin: 1em 0; }
a { color: ${pal.link}; }
.doc-name { font-size: 9pt; color: #555; padding-bottom: 3pt; margin-bottom: 10pt; border-bottom: .5pt solid #bbb; }
section.doc.page + section.doc { break-before: page; page-break-before: always; }
section.doc.flow + section.doc { margin-top: 18pt; padding-top: 12pt; border-top: .5pt solid #999; }
section.toc { break-after: page; page-break-after: always; }
section.toc h1 { margin-top: 0; }
section.toc ol { padding-left: 1.4em; } section.toc li { margin: .35em 0; font-size: 11pt; }`;
}
// 여러 문서를 차례대로 한 문서로 묶은 종이 모양 HTML
export async function buildMergedHtml(items, { title = '문서', newPage = true, nameTitles = false, toc = false, colors } = {}) {
  const parts = [];
  for (const it of items) parts.push({ ...(await printBody(it.text, it.lang, { doc: it.doc || null })), name: it.name });
  const stemOf = (n) => n.replace(/\.[^.]+$/, '');
  const tocHtml = toc && parts.length > 1 ? `<section class="toc"><h1>목차</h1><ol>${parts.map(p => `<li>${escH(p.heading || stemOf(p.name))}</li>`).join('')}</ol></section>` : '';
  const secs = parts.map(p => `<section class="doc ${newPage ? 'page' : 'flow'}">${nameTitles ? `<div class="doc-name">${escH(stemOf(p.name))}</div>` : ''}${p.body}</section>`).join('');
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${escH(title)}</title><style>${printCss(printPalette(colors))}</style></head><body>${tocHtml}${secs}</body></html>`;
}
export async function buildPrintHtml(d, colors) { return buildMergedHtml([{ text: getText(d), lang: d.lang, name: d.name, doc: d }], { title: stem(d.name), colors }); }
// 인쇄(pdf=false) 또는 PDF로 저장(pdf=true)
export async function printDoc(d, { pdf = false, colors } = {}) {
  if (!d) return;
  let html;
  try { html = await buildPrintHtml(d, colors); } catch (e) { toast('인쇄할 내용을 만들지 못했습니다: ' + (e.message || e), { kind: 'error' }); return; }
  if (native && native.printHtml) {   // 설치판: 앱이 직접 인쇄·PDF 저장
    try {
      if (pdf) { const p = await native.pdfHtml(html, stem(d.name) + '.pdf'); if (p) { toast(`PDF로 저장했습니다: ${p.split(/[\\/]/).pop()}${settings.openAfterExport ? ' — 여는 중…' : ''}`, { kind: 'ok', ms: 3500 }); if (settings.openAfterExport) openSaved(p); } }
      else await native.printHtml(html);
    } catch (e) { toast((pdf ? 'PDF로 저장하지 못했습니다: ' : '인쇄하지 못했습니다: ') + (e.message || e), { kind: 'error' }); }
    return;
  }
  return printHtmlWeb(html, pdf);
}
// 웹판: 보이지 않는 틀에 종이 모양 문서를 띄워 브라우저 인쇄 창을 엶(대상에서 ‘PDF로 저장’을 고르면 PDF)
export async function printHtmlWeb(html, pdf) {
  const f = h('iframe', { title: '인쇄', style: { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0', visibility: 'hidden' } });
  document.body.append(f);
  f.srcdoc = html;
  await new Promise((res) => { f.onload = res; setTimeout(res, 3000); });
  try { await f.contentDocument.fonts.ready; } catch {}
  if (pdf) toast('인쇄 창의 ‘대상’에서 ‘PDF로 저장’을 고르세요', { ms: 5000 });
  try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { toast('인쇄 창을 열지 못했습니다: ' + (e.message || e), { kind: 'error' }); }
  setTimeout(() => f.remove(), 60000);
  f.contentWindow.addEventListener('afterprint', () => setTimeout(() => f.remove(), 500));
}
export function printPreview(pane, opts) { return printDoc(docById(pane.docId), opts); }

function moreMenu(pane, e) {
  const anchor = e && e.currentTarget ? e.currentTarget : pane.pv.bar;
  const item = (label, fn) => h('button.pop-item', { type: 'button', onclick: () => { m.remove(); fn(); } }, label);
  const m = h('div.pop-menu', { role: 'menu' }, item('HTML 파일로 저장', () => saveHtml(pane)), item('PNG 이미지로 저장', () => savePng(pane)), item('PDF로 저장…', () => printPreview(pane, { pdf: true })), item('PDF로 저장 — 미리보기 색 그대로…', () => printPreview(pane, { pdf: true, colors: 'theme' })), item('인쇄…', () => printPreview(pane)));
  popupMenu(m, anchor);
}

// ---------- HWPX·DOCX 내보내기 ----------
export const captionStyle = () => settings.captionStyle || (settings.captions === false ? 'none' : 'ko');
export const captionOpts = () => captionStyle() === 'none' ? null : { tablePos: settings.captionTablePos || 'above', figurePos: settings.captionFigurePos || 'below', style: captionStyle() };
export const CAPTION_STYLES = [['ko', '<표 1>·<그림 1>'], ['en', 'Table 1·Figure 1'], ['none', '없음']];
// 캡션 방식 고르기(내보내기 창·설정 공용)
export function captionPicker() {
  const box = h('div.seg.cap-pick', { role: 'radiogroup', 'aria-label': '표·그림 캡션' });
  const draw = () => box.replaceChildren(...CAPTION_STYLES.map(([k, l]) => h('button.seg-btn', { type: 'button', role: 'radio', 'aria-checked': String(captionStyle() === k), onclick: (e) => { e.stopPropagation(); settings.captionStyle = k; settings.captions = k !== 'none'; saveSettings(); draw(); for (const p of app.panes) if (p.pv) p.pv.key = null; } }, l)));
  draw(); return box;
}
export async function exportDoc(d, kind) {
  if (!d) return;
  toast(kind === 'hwpx' ? '한글 파일을 만드는 중…' : kind === 'pptx' ? '파워포인트 파일을 만드는 중…' : '워드 파일을 만드는 중…', { ms: 1500 });
  try {
    const { blocks, kind: how } = await exportBlocks(citeActive() ? processCitations(getText(d)).text : getText(d), { loadImage: imageLoader(d), lang: d.lang, mode: settings.exportParse || 'auto', renderDiagram, loose: settings.looseHeading, loosen: loosenHeadings, breaks: !!settings.previewBreaks, captions: captionOpts(), lineRule: currentLineRule() });
    const widthMm = settings.exportWidthMm || 155;
    if (d.lang !== 'markdown') toast(`‘${KIND_LABEL[how]}’로 읽어 내보냅니다`, { ms: 2500 });
    const title = stem(d.name);
    let bytes;
    if (kind === 'hwpx') { const { buildHwpx } = await import('./export/hwpx.js'); bytes = await buildHwpx(blocks, { widthMm, title, ...hwpxStyleOpts() }); }
    else if (kind === 'pptx') { const { buildPptxNow } = await import('./tools/pptxset.js'); const r = await buildPptxNow(blocks); bytes = r.bytes; toast(`슬라이드 ${r.count}장 · ${r.name}`, { ms: 2000 }); }
    else { const { buildDocx } = await import('./export/docx.js'); const { docxTemplate } = await import('./tools/docxset.js'); bytes = await buildDocx(blocks, { widthMm, title, tableBorder: currentTableBorder(), bullets: currentBullets(), template: await docxTemplate() }); }
    await exportFile(`${title}.${kind}`, new Blob([bytes]), kind === 'hwpx' ? 'application/hwp+zip' : kind === 'pptx' ? 'application/vnd.openxmlformats-officedocument.presentationml.presentation' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', { openAfter: !!settings.openAfterExport });
    return bytes;
  } catch (e) { console.error(e); toast('내보내지 못했습니다: ' + (e.message || e), { kind: 'error' }); return null; }
}
window.__lulu_exportBytes = async (kind) => { const d = docById(app.panes[app.focused].docId); const { blocks } = await exportBlocks(citeActive() ? processCitations(getText(d)).text : getText(d), { loadImage: imageLoader(d), lang: d.lang, mode: settings.exportParse || 'auto', renderDiagram, loose: settings.looseHeading, loosen: loosenHeadings, breaks: !!settings.previewBreaks, captions: captionOpts(), lineRule: currentLineRule() }); if (kind === 'pptx') { const { buildPptxNow } = await import('./tools/pptxset.js'); return (await buildPptxNow(blocks)).bytes; } const m = kind === 'hwpx' ? await import('./export/hwpx.js') : await import('./export/docx.js'); return kind === 'hwpx' ? m.buildHwpx(blocks, { widthMm: settings.exportWidthMm || 155, title: 't', ...hwpxStyleOpts() }) : m.buildDocx(blocks, { template: await (await import('./tools/docxset.js')).docxTemplate(), widthMm: settings.exportWidthMm || 155, title: 't', tableBorder: currentTableBorder(), bullets: currentBullets() }); };

// ---------- 켜고 끄기 ----------
export function setPreview(d, mode) {
  if (!d) return;
  if (!canPreviewDoc(d) && mode) { toast('코드 파일은 미리볼 수 없습니다. 텍스트·마크다운·HTML 문서에서 미리볼 수 있습니다.', { kind: 'warn', ms: 4000 }); return; }
  d.preview = mode;
  emit('preview'); emit('tabs'); persistSoon();
  for (const p of app.panes) if (p.docId === d.id) setTimeout(() => p.view.requestMeasure(), 0);
}

export function installPreview() {
  on('panecreated', (pane) => setupPreview(pane));
  const all = debounce(() => app.panes.forEach(updatePreview), 60);
  on('preview', all); on('pane', all); on('settings', () => { for (const p of app.panes) { if (p.pv) p.pv.key = null; } all(); });
  on('layout', all);
  const timers = new Map();
  on('docchange', (d) => {
    if (!d.preview) return;
    clearTimeout(timers.get(d.id));
    const len = getText(d).length;
    timers.set(d.id, setTimeout(() => app.panes.filter(p => p.docId === d.id).forEach(updatePreview), len > 300000 ? 900 : 250));
  });
}

// 색 구성 고르기(설정·내보내기 창·묶기 창 공용): 고르면 바로 저장
export function printColorPicker({ onChange, key = 'printColors' } = {}) {
  const sw = (k) => { const p = printPalette(k); return h('span.pc-sw', h('i', { style: { background: p.head } }), h('i', { style: { background: p.thBg, borderColor: p.border } }), h('i', { style: { background: p.quoteBg || '#ffffff', borderColor: p.border } })); };
  const box = h('div.pc-pick', { role: 'radiogroup', 'aria-label': key === 'mailColors' ? '메일 색' : 'PDF·인쇄 색' });
  const cur = () => settings[key] || 'mono';
  const draw = () => box.replaceChildren(...PRINT_COLORS.map(([k, l]) => h('button.pc-opt' + (cur() === k ? '.on' : ''), { type: 'button', role: 'radio', 'aria-checked': String(cur() === k), title: l, onclick: (e) => { e.stopPropagation(); settings[key] = k; saveSettings(); draw(); if (key === 'printColors') { for (const p of app.panes) if (p.pv) p.pv.key = null; emit('preview'); } if (onChange) onChange(k); } }, sw(k), h('span', l))));
  draw();
  return box;
}

// ---------- 메일용 서식 복사: 모든 서식을 요소마다 직접 넣은(인라인) HTML — 메일 편집기가 <style>을 지워도 그대로 남음 ----------
export async function buildMailHtml(text, lang, { colors = settings.mailColors || 'mono', font = settings.mailFont || 'malgun', size = settings.mailSize || 10.5 } = {}) {
  const { body } = await printBody(text, lang, { captions: false });   // 메일에는 <표 1> 같은 캡션 번호를 넣지 않음
  const pal = printPalette(colors), tb = currentTableBorder();
  const fam = font === 'system' ? 'Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif' : font === 'nanum' ? '"NanumGothic", "나눔고딕", "Malgun Gothic", sans-serif' : '"Malgun Gothic", "맑은 고딕", "Apple SD Gothic Neo", sans-serif';
  const doc = new DOMParser().parseFromString(`<div id="mail-root">${body}</div>`, 'text/html');
  const root = doc.getElementById('mail-root');
  const S = (sel, st) => root.querySelectorAll(sel).forEach(e => e.setAttribute('style', st + (e.getAttribute('style') ? ';' + e.getAttribute('style') : '')));
  const rule = pal.rule ? `;border-bottom:1px solid ${pal.rule};padding-bottom:3px` : '';
  S('h1', `font-size:${(size * 1.55).toFixed(1)}pt;color:${pal.head};margin:18px 0 8px;font-weight:bold;line-height:1.35${rule}`);
  S('h2', `font-size:${(size * 1.3).toFixed(1)}pt;color:${pal.head};margin:16px 0 6px;font-weight:bold;line-height:1.35${rule}`);
  S('h3, h4, h5, h6', `font-size:${(size * 1.12).toFixed(1)}pt;color:${pal.head3};margin:12px 0 4px;font-weight:bold`);
  S('p', 'margin:0 0 8px');
  S('ul, ol', 'margin:0 0 8px;padding-left:24px');
  S('li', 'margin:2px 0');
  S('blockquote', `margin:8px 0;padding:8px 12px;background:${pal.quoteBg || '#f4f4f5'};border-radius:6px;color:${pal.text2}`);
  S('pre', `font-family:Consolas,"D2Coding",monospace;font-size:${(size * 0.9).toFixed(1)}pt;background:${pal.codeBg};padding:8px 10px;border-radius:6px;white-space:pre-wrap;margin:6px 0 10px`);
  S('code', 'font-family:Consolas,"D2Coding",monospace');
  S('img', 'max-width:100%;height:auto');
  S('p.cap', `text-align:center;font-weight:bold;color:${pal.key === 'mono' ? '#000' : pal.head3}`);
  S('hr', `border:0;border-top:1px solid ${pal.rule || '#bbbbbb'};margin:14px 0`);
  S('a', `color:${pal.link === 'inherit' ? '#1155cc' : pal.link}`);
  const line = `1px solid ${pal.border === '#000000' ? '#555555' : pal.border}`;
  const cell = tb === 'none' ? 'border:none' : tb === 'horizontal' ? `border:none;border-top:${line};border-bottom:${line}` : `border:${line}`;
  root.querySelectorAll('table').forEach(t => {
    t.setAttribute('style', `border-collapse:collapse;margin:6px 0 12px;font-size:${(size * 0.95).toFixed(1)}pt`); t.setAttribute('cellpadding', '0'); t.setAttribute('cellspacing', '0');
    [...t.querySelectorAll('tr')].forEach((tr, i) => tr.querySelectorAll('th, td').forEach(c => {
      const zebra = pal.zebra && i > 0 && i % 2 === 0 ? `;background:${pal.zebra}` : '';
      c.setAttribute('style', `${cell};padding:4px 10px;vertical-align:top;text-align:left` + (c.tagName === 'TH' ? `;background:${pal.thBg};color:${pal.thText};font-weight:bold` : zebra) + (c.getAttribute('style') ? ';' + c.getAttribute('style') : ''));
    }));
  });
  root.querySelectorAll('[class]').forEach(e => e.removeAttribute('class'));
  return `<div style="font-family:${fam.replace(/"/g, "'")};font-size:${size}pt;line-height:1.6;color:${pal.text}">${root.innerHTML}</div>`;
}
export async function copyRich(html, text) {
  try { await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })]); return true; }
  catch {
    const div = document.createElement('div'); div.contentEditable = 'true'; div.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0'; div.innerHTML = html; document.body.append(div);
    const r = document.createRange(); r.selectNodeContents(div); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    const ok = document.execCommand('copy'); s.removeAllRanges(); div.remove(); return ok;
  }
}
