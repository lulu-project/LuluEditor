import { prepSymbolLines } from '../tools/parasym.js';
// 문서 → 내보내기 블록: 형식과 내용을 보고 해석 방식을 정함
import { buildBlocks, inlines, isAsciiDiagram, splitLineBlocks } from './model.js';
import { marksToSentinels, applyMarkRuns } from '../tools/marks.js';
import { detectKind, plainBlocks, finishDiagrams } from './plain.js';
import { applyCaptions } from './captions.js';

export const KIND_LABEL = { markdown: '마크다운 문서', plain: '일반 문서(번호·기호 체계)', html: 'HTML 문서', code: '코드 파일' };

// 어떤 방식으로 읽을지 판단
export function decideKind(lang, text, mode = 'auto') {
  if (lang === 'html') return 'html';
  if (lang === 'markdown') return mode === 'plain' ? 'plain' : 'markdown';
  if (lang !== 'text') return 'code';
  if (mode === 'markdown' || mode === 'plain') return mode;
  return detectKind(text);
}

// <svg>…</svg> 덩어리(여러 줄)는 자리표로 바꿔 두었다가 그림 블록으로. <img src> 한 줄은 ![](src)로
const SVG_MARK = (n) => `\uE300${n}\uE301`;
function pullSvgs(text) {
  const svgs = [];
  text = text.replace(/^[ \t]*(<svg[\s>][\s\S]*?<\/svg>)[ \t]*$/gim, (m, svg) => { svgs.push(svg); return `\n${SVG_MARK(svgs.length - 1)}\n`; });
  text = text.replace(/^[ \t]*<img\b[^>]*?\bsrc=["']([^"']+)["'][^>]*?(?:\balt=["']([^"']*)["'])?[^>]*>[ \t]*$/gim, (m, src, alt) => `![${alt || ''}](${src.replace(/\s/g, '%20')})`);
  return { text, svgs };
}
const IMG_LINE = /^\s*!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)\s*$/;
async function mathImg(tex, display, renderDiagram) {
  const { texToSvg } = await import('../tools/math.js');
  const r = texToSvg(tex, display); if (!r || !renderDiagram) return null;
  const px = 8.2;   // 1ex ≈ 8.2px (본문 10.5pt 기준)
  const img = await renderDiagram('svg', r.svg.replace(/width="[\d.]+ex"/, `width="${(r.wEx * px * 4).toFixed(1)}"`).replace(/height="[\d.]+ex"/, `height="${(r.hEx * px * 4).toFixed(1)}"`)).catch(() => null);
  return img ? { ...img, svg: r.svg, wPx: r.wEx * px, hPx: r.hEx * px, vPx: r.vEx * px, tex } : null;
}
async function resolveMath(blocks, renderDiagram) {
  const fixRuns = async (runs) => { if (!runs) return runs; for (const r of runs) if (r.math && !r.mathImg) { r.mathImg = await mathImg(r.t, false, renderDiagram); } return runs; };
  const out = [];
  for (const b of blocks) {
    if (b.type === 'math') { const img = await mathImg(b.tex, true, renderDiagram); out.push(img ? { type: 'img', ...img, alt: '수식', math: true, mathW: img.wPx, mathH: img.hPx } : { type: 'p', runs: [{ t: `$$${b.tex}$$`, code: true }] }); continue; }
    if (b.runs) await fixRuns(b.runs);
    if (b.type === 'table') { for (const c of b.header || []) await fixRuns(c); for (const r of b.rows || []) for (const c of r) await fixRuns(c); }
    out.push(b);
  }
  return out;
}
async function resolveFigures(blocks, svgs, renderDiagram, loadImage) {
  const out = [];
  for (const b of blocks) {
    const t = b.runs ? b.runs.map(r => r.t).join('').trim() : '';
    const m = b.type === 'p' && /^\uE300(\d+)\uE301$/.exec(t);
    if (m) {
      const svg = svgs[+m[1]];
      const img = renderDiagram ? await renderDiagram('svg', svg).catch(() => null) : null;
      out.push(img ? { type: 'img', ...img, alt: '그림' } : { type: 'p', runs: [{ t: '[그림: SVG]' }] });
      continue;
    }
    const im = b.type === 'p' && loadImage && IMG_LINE.exec(t);
    if (im) {
      const img = await loadImage(im[2]).catch(() => null);
      out.push(img ? { type: 'img', ...img, alt: im[1] || '그림' } : { type: 'p', runs: [{ t: `[그림: ${im[1] || im[2]}]` }] });
      continue;
    }
    out.push(b);
  }
  return out;
}
// 그림이 들어갈 크기(mm): 본문 폭을 넘지 않고, 쪽 높이(기본 215mm)도 넘지 않으며, 작은 그림은 본래 크기(96dpi) 그대로
export function figureMm(b, textWmm, maxHmm = 215) {
  const natW = b.natW ? b.natW * 25.4 / 96 : null;
  let wmm = natW ? Math.min(textWmm, Math.max(natW, Math.min(textWmm, 60))) : textWmm;
  let hmm = wmm * b.h / b.w;
  if (hmm > maxHmm) { hmm = maxHmm; wmm = hmm * b.w / b.h; }
  return { wmm, hmm };
}
export async function exportBlocks(text, { lang = 'text', mode = 'auto', renderDiagram = null, loose = false, loosen = null, breaks = false, captions = null, lineRule = 'md', loadImage = null } = {}) {
  let svgs = [];
  if (lang !== 'html') ({ text, svgs } = pullSvgs(text));
  text = marksToSentinels(text);   // <파랑>…</파랑> 같은 글자 색
  const kind = decideKind(lang, text, mode);
  let blocks;
  if (kind === 'markdown') text = prepSymbolLines(text);
  if (kind === 'markdown') blocks = await buildBlocks(text, { renderDiagram, loose, loosen, lineRule });
  else if (kind === 'plain') blocks = await finishDiagrams(plainBlocks(text, { lineRule }), renderDiagram);
  else if (kind === 'html') blocks = await htmlBlocks(text, renderDiagram);
  else blocks = [{ type: 'code', text }];
  if (kind !== 'html') blocks = await resolveFigures(blocks, svgs, renderDiagram, loadImage);
  blocks = await resolveMath(blocks, renderDiagram);
  if (lineRule !== 'md' && kind !== 'code') blocks = splitLineBlocks(blocks);
  applyMarkRuns(blocks);
  if (captions && kind !== 'code') blocks = applyCaptions(blocks, captions);
  return { kind, blocks };
}

// HTML 문서 → 블록
function inl(node, st = {}) {
  const out = [];
  for (const n of node.childNodes) {
    if (n.nodeType === 3) { const t = n.textContent.replace(/\s+/g, ' '); if (t.trim() || (t === ' ' && out.length)) out.push({ ...st, t }); continue; }
    if (n.nodeType !== 1) continue;
    const tag = n.tagName;
    if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(tag)) continue;
    if (tag === 'BR') { out.push({ ...st, t: '\n' }); continue; }
    const s = { ...st };
    if (/^(B|STRONG)$/.test(tag)) s.b = true;
    if (/^(I|EM)$/.test(tag)) s.i = true;
    if (/^(S|DEL|STRIKE)$/.test(tag)) s.s = true;
    if (/^(CODE|KBD|SAMP)$/.test(tag)) s.code = true;
    if (tag === 'A' && n.getAttribute('href')) s.link = n.getAttribute('href');
    out.push(...inl(n, s));
  }
  return out;
}
async function htmlBlocks(html, renderDiagram) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const out = [];
  let listId = 0;
  const walk = async (el, ctx) => {
    for (const n of el.children) {
      const tag = n.tagName;
      if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|HEAD|NAV|FOOTER)$/.test(tag)) continue;
      if (/^H[1-6]$/.test(tag)) out.push({ type: 'h', level: +tag[1], runs: inl(n) });
      else if (tag === 'P') { const r = inl(n); if (r.some(x => x.t.trim())) out.push({ type: 'p', runs: r, quote: ctx.quote }); }
      else if (tag === 'UL' || tag === 'OL') {
        const id = ++listId; let num = +(n.getAttribute('start') || 1);
        for (const li of n.children) {
          if (li.tagName !== 'LI') continue;
          const clone = li.cloneNode(true);
          clone.querySelectorAll('ul,ol').forEach(x => x.remove());
          out.push({ type: 'li', ordered: tag === 'OL', num: num++, level: ctx.level || 0, runs: inl(clone), listId: id });
          for (const sub of li.querySelectorAll(':scope > ul, :scope > ol')) await walk({ children: [sub] }, { ...ctx, level: (ctx.level || 0) + 1 });
        }
      } else if (tag === 'TABLE') {
        const rows = [...n.querySelectorAll('tr')].map(tr => [...tr.children].filter(c => /^T[DH]$/.test(c.tagName)).map(c => inl(c)));
        if (rows.length) { const cols = Math.max(...rows.map(r => r.length)); const norm = rows.map(r => Array.from({ length: cols }, (_, k) => r[k] || [])); out.push({ type: 'table', align: [], header: norm[0], rows: norm.slice(1) }); }
      } else if (tag === 'PRE') {
        const t = n.textContent.replace(/\n$/, '');
        const img = renderDiagram && isAsciiDiagram(t) ? await renderDiagram('ascii', t).catch(() => null) : null;
        out.push(img ? { type: 'img', ...img, alt: '그림' } : { type: 'code', text: t });
      } else if (tag === 'BLOCKQUOTE') await walk(n, { ...ctx, quote: true });
      else if (tag === 'HR') out.push({ type: 'hr' });
      else if (n.children.length && [...n.children].some(c => /^(P|DIV|H[1-6]|UL|OL|TABLE|PRE|BLOCKQUOTE|SECTION|ARTICLE|MAIN|HEADER)$/.test(c.tagName))) await walk(n, ctx);
      else { const r = inl(n); if (r.some(x => x.t.trim())) out.push({ type: 'p', runs: r, quote: ctx.quote }); }
    }
  };
  await walk(doc.body, {});
  return out;
}

// 블록 → 구글독스용 HTML(그림은 data URL)
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function runsHtml(runs) {
  return runs.map(r => {
    let t = esc(r.t).replace(/\n/g, '<br>');
    if (r.b) t = `<strong>${t}</strong>`; if (r.i) t = `<em>${t}</em>`; if (r.s) t = `<s>${t}</s>`;
    if (r.mathImg) { const m = r.mathImg; let b64 = ''; for (let i = 0; i < m.png.length; i += 0x8000) b64 += String.fromCharCode.apply(null, m.png.subarray(i, i + 0x8000)); return `<img class="math" alt="${esc(m.tex)}" src="data:image/png;base64,${btoa(b64)}" style="height:${(m.hPx / 8.2 * 0.92).toFixed(2)}em;vertical-align:${(m.vPx / 8.2 * 0.92).toFixed(2)}em">`; }
    if (r.link) t = `<a href="${esc(r.link)}">${t}</a>`;
    if (r.color || r.hl || r.u) t = `<span style="${[r.color ? `color:${r.color}` : '', r.hl ? `background:${r.hl}` : '', r.u ? 'text-decoration:underline' : ''].filter(Boolean).join(';')}">${t}</span>`;
    return t;
  }).join('');
}
export function blocksToHtml(blocks, { imgUrl, widthPx = 586, print = false } = {}) {
  let h = '', listStack = [], inQ = false;
  const closeLists = (lvl) => { while (listStack.length > lvl) h += `</${listStack.pop()}>`; };
  for (const b of blocks) {
    // 종이용: 이어진 인용(문단·목록)을 상자 하나로 묶음
    if (print && !!b.quote !== inQ) { closeLists(0); h += inQ ? '</blockquote>' : '<blockquote>'; inQ = !inQ; }
    if (b.type !== 'li') closeLists(0);
    if (b.type === 'h') h += `<h${b.level}>${runsHtml(b.runs)}</h${b.level}>`;
    else if (b.type === 'p') h += b.quote && !print ? `<blockquote><p>${runsHtml(b.runs)}</p></blockquote>` : `<p>${runsHtml(b.runs)}</p>`;
    else if (b.type === 'li') {
      if (b.marker) { closeLists(0); h += `<p style="margin-left:${18 * (b.level + 1)}pt;text-indent:-12pt">${esc(b.marker)} ${runsHtml(b.runs)}</p>`; continue; }
      const tag = b.ordered ? 'ol' : 'ul';
      closeLists(b.level + 1);
      while (listStack.length < b.level + 1) { h += `<${tag}>`; listStack.push(tag); }
      h += `<li>${runsHtml(b.runs)}</li>`;
    } else if (b.type === 'table') h += `<table><tr>${b.header.map(c => `<th>${runsHtml(c)}</th>`).join('')}</tr>${b.rows.map(r => `<tr>${r.map(c => `<td>${runsHtml(c)}</td>`).join('')}</tr>`).join('')}</table>`;
    else if (b.type === 'code') h += print ? `<pre>${esc(b.text)}</pre>` : `<p>${esc(b.text).replace(/\n/g, '<br>')}</p>`;
    else if (b.type === 'hr') h += '<hr>';
    else if (b.type === 'blank') h += '<p><br></p>';
    else if (b.type === 'caption') h += `<p align="center"${print ? ' class="cap"' : ''}>${runsHtml(b.runs)}</p>`;
    else if (b.type === 'img' && imgUrl) { const wp = b.math ? Math.min(widthPx, Math.round(b.mathW * 1.2)) : Math.round(figureMm(b, widthPx * 25.4 / 96).wmm / 25.4 * 96); h += `<p${b.math ? ' class="math-block" style="text-align:center"' : ''}><img data-keep="1" src="${imgUrl(b.png)}" width="${wp}" height="${Math.round(wp * b.h / b.w)}" alt="${esc(b.alt || '그림')}"></p>`; }
  }
  closeLists(0);
  if (inQ) h += '</blockquote>';
  return h;
}
