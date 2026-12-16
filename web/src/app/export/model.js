// 마크다운 → 내보내기용 블록 모델(제목·문단·목록·표·코드·그림·인용·구분선)
import { Marked } from 'marked';
import { mathExtension } from '../tools/math.js';
import { tildeRule } from '../mdrules.js';
const marked = new Marked({ gfm: true });
marked.use(mathExtension);
marked.use(tildeRule);   // 취소선은 ~~두 개~~만

const BOX = /[─━│┃┌┐└┘├┤┬┴┼═║╔╗╚╝╠╣╦╩╬┏┓┗┛┣┫┳┻╋╭╮╯╰▶▼◀▲►◄]/;
// 상자 그리기 문자나 +---+ 모양으로 그린 글자 그림(순서도·구조도)인지
export function isAsciiDiagram(code) {
  const lines = code.split('\n');
  const box = lines.filter(l => BOX.test(l)).length;
  const ascii = lines.filter(l => /^\s*[+|].*[-=]{3,}.*[+|]\s*$/.test(l) || /\s(-{2,}>|<-{2,}|={2,}>)\s?/.test(l)).length;
  return box >= 2 || ascii >= 2;
}

function decode(s) { return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&'); }

// 인라인 토큰 → 글자 조각 [{t, b, i, s, code, link}]
export function inlines(tokens, st = {}) {
  const out = [];
  for (const tk of tokens || []) {
    switch (tk.type) {
      case 'strong': out.push(...inlines(tk.tokens, { ...st, b: true })); break;
      case 'em': out.push(...inlines(tk.tokens, { ...st, i: true })); break;
      case 'del': out.push(...inlines(tk.tokens, { ...st, s: true })); break;
      case 'codespan': out.push({ ...st, t: decode(tk.text), code: true }); break;
      case 'mathInline': out.push({ ...st, t: tk.tex, math: true }); break;
      case 'link': out.push(...inlines(tk.tokens, { ...st, link: tk.href })); break;
      case 'br': out.push({ ...st, t: '\n' }); break;
      case 'image': out.push({ ...st, t: tk.text ? `[그림: ${tk.text}]` : '[그림]' }); break;
      case 'html': { const t = tk.text.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''); if (t) out.push({ ...st, t: decode(t) }); break; }
      case 'checkbox': break;
      case 'text': case 'escape':
        if (tk.tokens && tk.tokens.length) out.push(...inlines(tk.tokens, st));
        // 문단 안의 단순 줄바꿈은 미리보기처럼 띄어쓰기로(‘줄바꿈 그대로’를 켜면 줄바꿈 유지)
        else out.push({ ...st, t: KEEP_BREAKS ? decode(tk.text) : decode(tk.text).replace(/[ \t]*\n[ \t]*/g, ' ') });
        break;
      default: if (tk.text) out.push({ ...st, t: decode(tk.text) });
    }
  }
  return out;
}

// renderDiagram(kind, code) → { png: Uint8Array, w, h } | null
// 목록 들여쓰기 단계 정리: 한 칸이라도 더 들여 쓴 목록은 한 단계 아래로 본다.
// (마크다운 표준은 2~4칸 이상이어야 하위 목록) — 실제 들여쓴 칸 수를 순서대로 단계로 바꿔 4칸 단위로 다시 씀
const LIST_RE = /^([ \t]*)([-*+]|\d{1,9}[.)])([ \t]+)(.*)$/;
const indentW = (ws) => ws.replace(/\t/g, '    ').length;
export function normalizeListIndent(text) {
  const lines = text.split('\n');
  let fence = null, i = 0;
  while (i < lines.length) {
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(lines[i]);
    if (f) { if (!fence) fence = f[1][0]; else if (f[1][0] === fence) fence = null; i++; continue; }
    if (fence || !LIST_RE.test(lines[i])) { i++; continue; }
    // 목록 덩어리: 목록 줄·빈 줄·들여쓴 이어지는 줄·바로 붙은 이어지는 줄
    let j = i; const idx = [];
    while (j < lines.length) {
      const l = lines[j];
      if (/^\s{0,3}(`{3,}|~{3,})/.test(l)) break;
      if (LIST_RE.test(l)) { idx.push(j); j++; continue; }
      if (!l.trim()) { if (j + 1 < lines.length && (LIST_RE.test(lines[j + 1]) || /^[ \t]+\S/.test(lines[j + 1]))) { j++; continue; } break; }
      if (/^[ \t]+\S/.test(l) || (j > i && lines[j - 1].trim())) { j++; continue; }
      break;
    }
    const widths = [...new Set(idx.map(k => indentW(LIST_RE.exec(lines[k])[1])))].sort((a, b) => a - b);
    if (widths.length > 1 || widths[0] > 0) {
      let rank = 0;
      for (let k = i; k < j; k++) {
        const m = LIST_RE.exec(lines[k]);
        if (m) { rank = widths.indexOf(indentW(m[1])); lines[k] = '    '.repeat(rank) + m[2] + ' ' + m[4]; }
        else if (/^[ \t]+\S/.test(lines[k])) lines[k] = '    '.repeat(rank + 1) + lines[k].trimStart();
      }
    }
    i = j;
  }
  return lines.join('\n');
}

let KEEP_BREAKS = false;
// lineRule: 'md' = 마크다운 표준(붙은 줄은 한 문단으로 이어 붙임), 'line' = 엔터 한 번 = 한 문단, 'raw' = 줄마다 문단 + 빈 줄도 빈 문단
export async function buildBlocks(text, { renderDiagram = null, loose = false, loosen = null, lineRule = 'md' } = {}) {
  KEEP_BREAKS = lineRule !== 'md';
  const RAW = lineRule === 'raw';
  const blanks = (n) => { for (let k = 0; k < n; k++) out.push({ type: 'blank' }); };
  if (loose && loosen) text = loosen(text);
  text = normalizeListIndent(text);
  const tokens = marked.lexer(text, { ...marked.defaults, gfm: true });   // 옵션을 넘기면 기본값(보정 규칙 포함)을 덮으므로 합쳐서 넘김
  const out = [];
  async function walk(toks, ctx) {
    for (const tk of toks) {
      switch (tk.type) {
        case 'space': if (RAW && !ctx.level && !ctx.quote) blanks(Math.max(0, (tk.raw.match(/\n/g) || []).length - 1)); break;
        case 'heading': out.push({ type: 'h', level: tk.depth, runs: inlines(tk.tokens) }); break;
        case 'paragraph': {
          const imgs = (tk.tokens || []).filter(x => x.type === 'image');
          const rest = (tk.tokens || []).filter(x => x.type !== 'image' && !(x.type === 'text' && !x.text.trim()) && x.type !== 'br');
          if (imgs.length && !rest.length) { for (const im of imgs) out.push({ type: 'p', runs: [{ t: `![${im.text || ''}](${im.href})` }], quote: ctx.quote }); break; }
          out.push({ type: 'p', runs: inlines(tk.tokens), quote: ctx.quote });
          break;
        }
        case 'text': out.push({ type: 'p', runs: inlines(tk.tokens || [{ type: 'text', text: tk.text }]), quote: ctx.quote }); break;
        case 'list': {
          let n = tk.start || 1;
          const listId = ++listCounter;
          for (const it of tk.items) {
            const first = it.tokens.find(x => x.type === 'text' || x.type === 'paragraph');
            let runs = first ? inlines(first.tokens || [{ type: 'text', text: first.text }]) : [];
            if (it.task) runs = [{ t: it.checked ? '☑ ' : '☐ ' }, ...runs];
            out.push({ type: 'li', ordered: tk.ordered, num: n++, level: ctx.level || 0, runs, listId, quote: ctx.quote });
            const rest = it.tokens.filter(x => x !== first);
            for (const r of rest) await walk([r], { ...ctx, level: (ctx.level || 0) + 1 });
            if (RAW) { const m = /\n+$/.exec(it.raw); if (m) blanks(m[0].length - 1); }
          }
          break;
        }
        case 'table':
          out.push({ type: 'table', align: tk.align, header: tk.header.map(c => inlines(c.tokens)), rows: tk.rows.map(r => r.map(c => inlines(c.tokens))) });
          break;
        case 'mathBlock': out.push({ type: 'math', tex: tk.tex }); break;
        case 'code': {
          const lang = (tk.lang || '').trim().toLowerCase();
          let img = null;
          if (renderDiagram && lang === 'mermaid') img = await renderDiagram('mermaid', tk.text).catch(() => null);
          else if (renderDiagram && isAsciiDiagram(tk.text)) img = await renderDiagram('ascii', tk.text).catch(() => null);
          if (img) out.push({ type: 'img', ...img, alt: lang === 'mermaid' ? '순서도' : '그림' });
          else out.push({ type: 'code', text: tk.text });
          break;
        }
        case 'blockquote': await walk(tk.tokens, { ...ctx, quote: true }); break;
        case 'hr': out.push({ type: 'hr' }); break;
        case 'html': { const t = decode(tk.text.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')).trim(); if (t) out.push({ type: 'p', runs: [{ t }], quote: ctx.quote }); break; }
        default: if (tk.text) out.push({ type: 'p', runs: [{ t: tk.text }] });
      }
    }
  }
  let listCounter = 0;
  await walk(tokens, {});
  return out;
}

// 줄 나눔 규칙 'line'·'raw': 문단·목록 항목 안의 줄바꿈마다 새 문단으로 나눔(목록 아래 줄은 일반 문단)
export function splitLineBlocks(blocks) {
  const out = [];
  for (const b of blocks) {
    if ((b.type !== 'p' && b.type !== 'li') || !b.runs.some(r => r.t && r.t.includes('\n'))) { out.push(b); continue; }
    const segs = [[]];
    for (const r of b.runs) {
      const parts = String(r.t || '').split('\n');
      parts.forEach((t, k) => { if (k > 0) segs.push([]); if (t) segs[segs.length - 1].push({ ...r, t }); });
    }
    const trimmed = segs.map(seg => {
      if (seg.length) { seg[0] = { ...seg[0], t: seg[0].t.replace(/^\s+/, '') }; const z = seg.length - 1; seg[z] = { ...seg[z], t: seg[z].t.replace(/\s+$/, '') }; }
      return seg.filter(r => r.t);
    }).filter(seg => seg.length);
    trimmed.forEach((seg, k) => out.push(k === 0 ? { ...b, runs: seg } : { type: 'p', runs: seg, quote: b.quote }));
  }
  // 앞뒤 빈 문단은 뺌
  while (out.length && out[0].type === 'blank') out.shift();
  while (out.length && out[out.length - 1].type === 'blank') out.pop();
  return out;
}

// 표 열 너비 비율: 글자 수 기준(한글 2배), 최소 비율 보장
export function columnRatios(header, rows) {
  const n = header.length;
  const len = (runs) => runs.reduce((a, r) => a + [...(r.t || '')].reduce((x, ch) => x + (ch.charCodeAt(0) > 0x2e80 ? 2 : 1), 0), 0);
  const w = new Array(n).fill(4);
  for (const row of [header, ...rows]) row.forEach((c, i) => { if (i < n) w[i] = Math.max(w[i], Math.min(60, len(c))); });
  const sum = w.reduce((a, b) => a + b, 0);
  let r = w.map(x => x / sum);
  const min = Math.min(0.12, 1 / n);
  r = r.map(x => Math.max(x, min));
  const s2 = r.reduce((a, b) => a + b, 0);
  return r.map(x => x / s2);
}
export const plainText = (runs) => runs.map(r => r.t).join('');
