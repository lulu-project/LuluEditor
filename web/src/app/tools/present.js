// 발표 모드: 문서를 바로 전체 화면 슬라이드로(## 마다 한 장, 첫 #은 표지, 그 뒤 #은 구역, --- 는 나누기)
import { settings } from '../store.js';
import { h, toast } from '../util.js';
import { activeView, activeDoc, getText } from '../core.js';
import { renderMarkdown } from '../preview.js';
import { mermaidSvg } from '../export/diagram.js';
import { designOf } from '../export/pptxdesign.js';
import { fitBody } from './fit.js';
import { headingHtml } from './headtext.js';

// 글 → 슬라이드 [{ kind: 'title'|'section'|'content', title, md, line }]
export function splitSlides(text, { split = settings.pptxSplit || 'h2' } = {}) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const slides = []; let cur = null, fence = false, sawTitle = false;
  const lvH = split === 'h1' ? 1 : 2;
  const start = (kind, title, line) => { cur = { kind, title, md: [], line }; slides.push(cur); };
  lines.forEach((l, i) => {
    if (/^\s{0,3}(`{3,}|~{3,})/.test(l)) fence = !fence;
    const m = !fence && /^(#{1,6})\s+(.*)$/.exec(l);
    if (m) {
      const lv = m[1].length, t = m[2].replace(/\s+#+\s*$/, '');
      if (!sawTitle && lv === 1 && !slides.length) { sawTitle = true; start('title', t, i + 1); return; }
      if (lv < lvH) { start('section', t, i + 1); return; }
      if (lv === lvH) { start('content', t, i + 1); return; }
    }
    if (!fence && /^\s{0,3}(-{3,}|\*{3,}|_{3,})\s*$/.test(l)) { if (cur) start('content', cur.kind === 'content' ? cur.title : '', i + 1); return; }
    if (!cur) start('content', '', i + 1);
    cur.md.push(l);
  });
  return slides.filter(s => s.kind !== 'content' || s.md.join('').trim() || s.title).map(s => ({ ...s, md: s.md.join('\n').trim() }));
}
async function slideHtml(s) {
  let md = s.md;
  // 순서도는 미리 그림으로
  const blocks = [...md.matchAll(/```mermaid\n([\s\S]*?)```/g)];
  for (const b of blocks) { try { const svg = await mermaidSvg(b[1]); md = md.replace(b[0], `<div class="pr-fig">${svg}</div>`); } catch { /* 그대로 */ } }
  const body = md ? renderMarkdown(md) : '';
  if (s.kind === 'title') { const sub = body.replace(/<\/?(p|strong|em)>/g, (m) => m.startsWith('</p') ? '<br>' : m.startsWith('<p') ? '' : m); return `<div class="pr-title"><h1>${headingHtml(s.title)}</h1><div class="pr-sub">${sub}</div></div>`; }
  if (s.kind === 'section') return `<div class="pr-section"><h1>${headingHtml(s.title)}</h1>${body ? `<div class="pr-body">${body}</div>` : ''}</div>`;
  return `${s.title ? `<h2 class="pr-h">${headingHtml(s.title)}</h2>` : ''}<div class="pr-body">${body}</div>`;
}
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
// 넘치면 글자를 줄여 한 화면에 맞춤
function fit(stage) { const b = stage.querySelector('.pr-body'); fitBody(b); if (b) for (const im of b.querySelectorAll('img')) if (!im.complete) im.addEventListener('load', () => fitBody(b), { once: true }); }
export async function startPresentation({ fromCursor = false } = {}) {
  const d = activeDoc(); if (!d) return;
  const text = getText(d);
  const slides = splitSlides(text);
  if (!slides.length) { toast('발표할 내용이 없습니다', { kind: 'warn' }); return; }
  let i = 0;
  if (fromCursor) { const v = activeView(); const ln = v ? v.state.doc.lineAt(v.state.selection.main.head).number : 1; for (let k = 0; k < slides.length; k++) if (slides[k].line <= ln) i = k; }
  const stage = h('div.pr-stage'), frame = h('div.pr-frame', stage);
  const count = h('span.pr-count'), clock = h('span.pr-clock'), black = h('div.pr-black');
  const t0 = Date.now(); let jump = '';
  const bar = h('div.pr-bar', h('button', { type: 'button', title: '이전 (←)', onclick: (e) => { e.stopPropagation(); go(i - 1); } }, '◀'), count, h('button', { type: 'button', title: '다음 (→·Space)', onclick: (e) => { e.stopPropagation(); go(i + 1); } }, '▶'), clock,
    h('button', { type: 'button', title: '끝내기 (Esc)', onclick: (e) => { e.stopPropagation(); close(); } }, '✕'));
  const D = designOf(settings);
  const root = h('div.pr-root', { tabindex: '-1' }, frame, bar, black);
  for (const [k, v] of Object.entries({ '--pr-acc': '#' + D.acc, '--pr-bg': '#' + D.bgc, '--pr-ink': '#' + D.ink, '--pr-sub': '#' + D.sub, '--pr-soft': '#' + D.accSoft, '--pr-font': `"${D.font}", Pretendard, "Malgun Gothic", sans-serif`, '--pr-k': String(D.k), '--pr-align': D.align === 'center' ? 'center' : 'left' })) root.style.setProperty(k, v);
  if (D.size === '4x3') frame.classList.add('r43');
  if (D.section !== 'fill') root.classList.add('sec-plain');
  if (!D.band) root.classList.add('no-band');
  const foot = h('div.pr-foot'); frame.append(foot);
  const size = () => { const W = window.innerWidth, H = window.innerHeight - 44; const fw = frame.classList.contains('r43') ? 960 : 1280; const k = Math.min(W / fw, H / 720); frame.style.transform = `translate(-50%, -50%) scale(${k})`; };
  const html = new Map();
  async function go(n) { i = Math.max(0, Math.min(slides.length - 1, n)); if (!html.has(i)) html.set(i, await slideHtml(slides[i])); stage.className = 'pr-stage pr-' + slides[i].kind; stage.innerHTML = html.get(i); count.textContent = `${i + 1} / ${slides.length}`; const left = [D.footer, D.date ? new Date().toLocaleDateString('ko-KR') : ''].filter(Boolean).join(' · '); foot.className = 'pr-foot' + (slides[i].kind === 'section' && D.section === 'fill' ? ' on-acc' : ''); foot.replaceChildren(h('span', slides[i].kind === 'title' ? '' : left), h('span', slides[i].kind === 'title' || !D.numbers ? '' : `${i + 1} / ${slides.length}`)); fit(stage); }
  const tick = setInterval(() => { const s = Math.floor((Date.now() - t0) / 1000); clock.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }, 1000);
  function key(e) {
    const k = e.key;
    if (/^[0-9]$/.test(k)) { jump += k; e.preventDefault(); return; }
    if (k === 'Enter' && jump) { go(+jump - 1); jump = ''; e.preventDefault(); return; }
    jump = '';
    if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter', 'n'].includes(k)) go(i + 1);
    else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'p'].includes(k)) go(i - 1);
    else if (k === 'Home') go(0); else if (k === 'End') go(slides.length - 1);
    else if (k === 'b' || k === 'B' || k === '.') root.classList.toggle('blacked');
    else if (k === 'f' || k === 'F') { if (document.fullscreenElement) document.exitFullscreen(); else root.requestFullscreen?.().catch(() => {}); }
    else if (k === 'Escape') close();
    else return;
    e.preventDefault(); e.stopPropagation();
  }
  root.addEventListener('click', (e) => { if (e.target.closest('.pr-bar')) return; go(e.clientX > window.innerWidth / 3 ? i + 1 : i - 1); });
  function close() { clearInterval(tick); document.removeEventListener('keydown', key, true); window.removeEventListener('resize', size); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); root.remove(); const v = activeView(); if (v && slides[i]) { const l = v.state.doc.line(Math.min(slides[i].line, v.state.doc.lines)); v.dispatch({ selection: { anchor: l.from }, scrollIntoView: true }); v.focus(); } }
  document.body.append(root);
  document.addEventListener('keydown', key, true); window.addEventListener('resize', size); size();
  root.requestFullscreen?.().catch(() => {});
  root.focus();
  await go(i);
}
