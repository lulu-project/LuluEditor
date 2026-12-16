// HWPX·DOCX 글 가져오기: 제목·목록·표·굵게·기울임·글자 색을 살려 마크다운으로 바꿈(원본 파일은 건드리지 않음)
import { unzipSync, strFromU8 } from 'fflate';

const COLOR_MARKS = [['파랑', [26, 95, 180]], ['빨강', [192, 57, 43]], ['초록', [30, 132, 73]], ['주황', [211, 84, 0]], ['보라', [125, 60, 152]], ['회색', [107, 114, 128]]];
function hexRgb(h) { const m = /^#?([0-9a-f]{6})$/i.exec(String(h || '').trim()); if (!m) return null; const n = parseInt(m[1], 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
// 검정·어두운 회색·흰색은 색 없음, 나머지는 가장 가까운 글자 색 이름
export function colorName(hex) {
  const c = hexRgb(hex); if (!c) return null;
  const [r, g, b] = c, max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (max < 70 || (max - min < 30 && max < 200) || min > 235) return null;   // 검정·회색조·흰색
  let best = null, bd = 1e9;
  for (const [n, [R, G, B]] of COLOR_MARKS) { const d = (r - R) ** 2 + (g - G) ** 2 + (b - B) ** 2; if (d < bd) { bd = d; best = n; } }
  return best;
}
const mdEsc = (t) => t.replace(/([\\`*_[\]])/g, '\\$1').replace(/^(#{1,6}\s|>|\d+\.\s|[-+]\s)/, '\\$1');
// 글자 조각들을 마크다운 한 줄로(같은 꾸밈은 이어 붙임)
function runsToMd(runs) {
  const merged = [];
  for (const r of runs) { const last = merged[merged.length - 1]; if (last && last.b === r.b && last.i === r.i && last.c === r.c && last.hl === r.hl && last.u === r.u && last.s === r.s) last.t += r.t; else merged.push({ ...r }); }
  return merged.map(r => {
    if (!r.t) return '';
    const lead = /^\s*/.exec(r.t)[0], trail = /\s*$/.exec(r.t)[0], core = r.t.trim();
    if (!core) return r.t;
    let t = r.raw ? core : mdEsc(core);
    if (r.s) t = `~~${t}~~`;
    if (r.b && r.i) t = `***${t}***`; else if (r.b) t = `**${t}**`; else if (r.i) t = `*${t}*`;
    if (r.u) t = `<밑줄>${t}</밑줄>`;
    if (r.hl) t = `<형광>${t}</형광>`;
    if (r.c) t = `<${r.c}>${t}</${r.c}>`;
    return lead + t + trail;
  }).join('');
}
const BULLET_RE = /^\s*([•●○◦▪■□◆◇·∙\-–※➢➤▶►]|\d{1,2}[.)]|[가-하][.)]|[①-⑳])\s+/;
const unescHead = (md) => md.replace(/^\\(?=\d+\.\s|[-+]\s|#|>)/, '');
// 표 → 마크다운 표(합친 칸은 빈칸, 칸 안 줄바꿈은 <br>)
function tableToMd(grid) {
  if (!grid.length) return '';
  const cols = Math.max(...grid.map(r => r.length));
  const cell = (c) => String(c ?? '').replace(/\|/g, '\\|').replace(/\n+/g, '<br>').trim() || ' ';
  const head = (c) => String(c ?? '').replace(/^\*\*([\s\S]*)\*\*$/, '$1');   // 머리 행은 원래 굵게 보이므로 ** 떼기
  const rows = grid.map((r, ri) => '| ' + Array.from({ length: cols }, (_, i) => cell(ri === 0 ? head(r[i]) : r[i])).join(' | ') + ' |');
  rows.splice(1, 0, '|' + Array.from({ length: cols }, () => '---').join('|') + '|');
  return rows.join('\n');
}
const kids = (el, name) => [...el.children].filter(c => c.localName === name);
const kid = (el, name) => kids(el, name)[0] || null;
const parseXml = (s) => new DOMParser().parseFromString(s, 'application/xml');

// ---------- HWPX ----------
export function hwpxToMarkdown(bytes) {
  const z = unzipSync(bytes);
  const get = (n) => z[n] ? strFromU8(z[n]) : null;
  const head = get('Contents/header.xml');
  if (!head) throw new Error('HWPX 파일이 아닙니다(Contents/header.xml 없음)');
  const H = parseXml(head);
  const charPr = {}, paraPr = {}, styles = {};
  for (const c of H.getElementsByTagNameNS('*', 'charPr')) {
    const ul = c.getElementsByTagNameNS('*', 'underline')[0], so = c.getElementsByTagNameNS('*', 'strikeout')[0];
    const shade = c.getAttribute('shadeColor');
    charPr[c.getAttribute('id')] = { size: +(c.getAttribute('height') || 1000), b: !!c.getElementsByTagNameNS('*', 'bold')[0], i: !!c.getElementsByTagNameNS('*', 'italic')[0], c: colorName(c.getAttribute('textColor')), u: !!(ul && ul.getAttribute('type') && ul.getAttribute('type') !== 'NONE'), s: !!(so && so.getAttribute('shape') && so.getAttribute('shape') !== 'NONE'), hl: !!(shade && shade !== 'none' && !/^#?ffffff$/i.test(shade)) };
  }
  for (const p of H.getElementsByTagNameNS('*', 'paraPr')) { const hd = p.getElementsByTagNameNS('*', 'heading')[0]; const lf = p.getElementsByTagNameNS('*', 'left')[0]; paraPr[p.getAttribute('id')] = { type: hd ? hd.getAttribute('type') : null, level: hd ? +(hd.getAttribute('level') || 0) : 0, left: lf ? +(lf.getAttribute('value') || 0) : 0 }; }
  for (const s of H.getElementsByTagNameNS('*', 'style')) styles[s.getAttribute('id')] = s.getAttribute('name') || '';
  const secs = Object.keys(z).filter(n => /^Contents\/section\d+\.xml$/.test(n)).sort((a, b) => +a.match(/\d+/)[0] - +b.match(/\d+/)[0]);
  const out = []; let pics = 0, tables = 0, sizeHeading = () => 0, bulletLevel = () => 0;
  const paraText = (p) => {   // 문단 하나의 글자 조각(표·그림은 따로)
    const runs = [];
    for (const run of kids(p, 'run')) {
      const cp = charPr[run.getAttribute('charPrIDRef')] || {};
      for (const ch of run.children) {
        if (ch.localName === 't') { let t = ''; for (const n of ch.childNodes) t += n.nodeType === 3 ? n.nodeValue : n.localName === 'tab' ? '\t' : n.localName === 'lineBreak' ? '\n' : ''; if (t) runs.push({ t, ...cp }); }
      }
    }
    return runs;
  };
  const headingOf = (p, txt) => {
    const name = styles[p.getAttribute('styleIDRef')] || '';
    let m = /개요\s*(\d+)/.exec(name) || /^outline\s*(\d+)/i.exec(name);
    if (m) return Math.min(6, +m[1]);
    if (/^제목\s*(\d)?$/.test(name.trim())) return +(name.match(/\d/) || [1])[0];
    const pp = paraPr[p.getAttribute('paraPrIDRef')];
    if (pp && pp.type === 'OUTLINE') return Math.min(6, pp.level + 1);
    return sizeHeading(p);
  };
  const listOf = (p) => { const pp = paraPr[p.getAttribute('paraPrIDRef')]; return pp && (pp.type === 'BULLET' || pp.type === 'NUMBER') ? pp : null; };
  const leftOf = (p) => (paraPr[p.getAttribute('paraPrIDRef')] || {}).left || 0;
  const walkPara = (p, sink) => {
    // 표·그림이 든 문단
    for (const run of kids(p, 'run')) for (const ch of run.children) {
      if (ch.localName === 'tbl') { tables++; sink.push('', tableToMd(tableGrid(ch)), ''); }
      if (ch.localName === 'pic') { pics++; sink.push('', `[그림 ${pics}]`, ''); }
    }
    const runs = paraText(p);
    const text = runs.map(r => r.t).join('');
    if (!text.trim()) { sink.push(''); return; }
    const hl = headingOf(p, text), li = listOf(p);
    const md = runsToMd(runs.map(r => hl ? { ...r, b: false } : r)).replace(/\t/g, ' ');
    const bm = !hl && !li && /^\s*([•●○◦▪■□◆◇·∙\-–※➢➤▶►])\s+/.exec(text);
    if (hl) sink.push('', '#'.repeat(hl) + ' ' + unescHead(md.trim()), '');
    else if (li) sink.push('  '.repeat(Math.max(0, li.level)) + (li.type === 'NUMBER' ? '1. ' : '- ') + md.trim());
    else if (bm) sink.push('    '.repeat(bulletLevel(p)) + '- ' + md.replace(/^\s*(\\?[•●○◦▪■□◆◇·∙\-–※➢➤▶►])\s+/, '').trim());
    else sink.push(md);
  };
  const tableGrid = (tbl) => {
    const grid = [];
    for (const tr of kids(tbl, 'tr')) for (const tc of kids(tr, 'tc')) {
      const addr = kid(tc, 'cellAddr'), span = kid(tc, 'cellSpan');
      const r = +(addr && addr.getAttribute('rowAddr') || grid.length), c = +(addr && addr.getAttribute('colAddr') || 0);
      const cs = +(span && span.getAttribute('colSpan') || 1), rs = +(span && span.getAttribute('rowSpan') || 1);
      const lines = [];
      const sub = kid(tc, 'subList');
      for (const p of sub ? kids(sub, 'p') : []) {
        const inner = []; walkCell(p, inner); lines.push(...inner);
      }
      for (let i = 0; i < rs; i++) for (let j = 0; j < cs; j++) { (grid[r + i] = grid[r + i] || []); grid[r + i][c + j] = i === 0 && j === 0 ? lines.filter(x => x.trim()).join('\n') : ''; }
    }
    return grid.map(row => Array.from(row, x => x ?? ''));
  };
  const walkCell = (p, sink) => {
    for (const run of kids(p, 'run')) for (const ch of run.children) if (ch.localName === 'tbl') sink.push(tableGrid(ch).map(r => r.join(' / ')).join(' ; '));
    const runs = paraText(p); if (runs.length) sink.push(runsToMd(runs).replace(/\t/g, ' '));
  };
  const paras = [];
  for (const sx of secs) { const X = parseXml(get(sx)); for (const p of kids(X.documentElement, 'p')) paras.push(p); }
  // 스타일이 없는 문서: 본문보다 큰 굵은 짧은 줄을 제목으로(가장 큰 크기부터 #, ##, ###)
  const sizeLen = {};
  for (const p of paras) for (const r of paraText(p)) sizeLen[r.size || 1000] = (sizeLen[r.size || 1000] || 0) + r.t.length;
  const body = +Object.entries(sizeLen).sort((a, b) => b[1] - a[1])[0]?.[0] || 1000;
  const bigSizes = [...new Set(paras.map(p => { const rs = paraText(p); const t = rs.map(r => r.t).join(''); return t.trim() && t.length <= 80 && !t.includes('\n') && rs.every(r => r.b || !r.t.trim()) ? Math.max(...rs.map(r => r.size || 1000)) : 0; }).filter(x => x > body * 1.08))].sort((a, b) => b - a).slice(0, 4);
  sizeHeading = (p) => { const rs = paraText(p); const t = rs.map(r => r.t).join(''); if (!t.trim() || t.length > 80 || t.includes('\n') || !rs.every(r => r.b || !r.t.trim())) return 0; const i = bigSizes.indexOf(Math.max(...rs.map(r => r.size || 1000))); return i >= 0 ? i + 1 : 0; };
  // 글머리 글자로 시작하는 문단의 왼쪽 여백 → 목록 단계
  const SYM = /^\s*([•●○◦▪■□◆◇·∙\-–※➢➤▶►])\s+/;
  const bulletLefts = [...new Set(paras.filter(p => SYM.test(paraText(p).map(r => r.t).join(''))).map(leftOf))].sort((a, b) => a - b);
  bulletLevel = (p) => Math.max(0, bulletLefts.indexOf(leftOf(p)));
  for (const p of paras) walkPara(p, out);
  return { md: tidy(out), stats: { tables, pics } };
}

// ---------- DOCX ----------
export function docxToMarkdown(bytes) {
  const z = unzipSync(bytes);
  const get = (n) => z[n] ? strFromU8(z[n]) : null;
  const docXml = get('word/document.xml'); if (!docXml) throw new Error('워드(DOCX) 파일이 아닙니다(word/document.xml 없음)');
  const val = (el, name) => { const x = el && el.getElementsByTagNameNS('*', name)[0]; return x ? (x.getAttribute('w:val') ?? '') : null; };
  const styles = {}, numFmt = {};
  const S = get('word/styles.xml');
  if (S) for (const st of parseXml(S).getElementsByTagNameNS('*', 'style')) { const nm = st.getElementsByTagNameNS('*', 'name')[0]; const ol = st.getElementsByTagNameNS('*', 'outlineLvl')[0]; const np = st.getElementsByTagNameNS('*', 'numPr')[0]; styles[st.getAttribute('w:styleId') || st.getAttributeNS('*', 'styleId')] = { name: nm ? (nm.getAttribute('w:val') || '') : '', outline: ol ? +ol.getAttribute('w:val') : null, numId: np ? val(np, 'numId') : null }; }
  const N = get('word/numbering.xml');
  if (N) {
    const X = parseXml(N), abs = {};
    for (const a of X.getElementsByTagNameNS('*', 'abstractNum')) { const lv = {}; for (const l of a.getElementsByTagNameNS('*', 'lvl')) { const f = l.getElementsByTagNameNS('*', 'numFmt')[0]; lv[l.getAttribute('w:ilvl')] = f ? f.getAttribute('w:val') : 'bullet'; } abs[a.getAttribute('w:abstractNumId')] = lv; }
    for (const n of X.getElementsByTagNameNS('*', 'num')) { const a = n.getElementsByTagNameNS('*', 'abstractNumId')[0]; numFmt[n.getAttribute('w:numId')] = abs[a && a.getAttribute('w:val')] || {}; }
  }
  const runsOf = (p) => {
    const runs = [];
    const take = (r) => {
      const pr = kid(r, 'rPr');
      const on = (n) => { const v = val(pr, n); return v !== null && v !== '0' && v !== 'false' && v !== 'none'; };
      const col = val(pr, 'color'), hl = val(pr, 'highlight'), shd = pr && pr.getElementsByTagNameNS('*', 'shd')[0];
      const st = { b: on('b'), i: on('i'), u: on('u'), s: on('strike'), c: col && col !== 'auto' ? colorName('#' + col) : null, hl: !!((hl && hl !== 'none') || (shd && shd.getAttribute('w:fill') && !/^(auto|ffffff)$/i.test(shd.getAttribute('w:fill')))) };
      let t = '';
      for (const ch of r.children) { if (ch.localName === 't') t += ch.textContent; else if (ch.localName === 'tab') t += ' '; else if (ch.localName === 'br') t += '\n'; }
      if (t) runs.push({ t, ...st });
    };
    for (const ch of p.children) { if (ch.localName === 'r') take(ch); if (ch.localName === 'hyperlink') for (const r of kids(ch, 'r')) take(r); }
    return runs;
  };
  const out = []; let tables = 0, pics = 0;
  const para = (p, sink, inCell) => {
    if (p.getElementsByTagNameNS('*', 'drawing')[0] || p.getElementsByTagNameNS('*', 'pict')[0]) { pics++; sink.push(inCell ? `[그림 ${pics}]` : `\n[그림 ${pics}]\n`); }
    const runs = runsOf(p); const text = runs.map(r => r.t).join('');
    if (!text.trim()) { if (!inCell) sink.push(''); return; }
    const ppr = kid(p, 'pPr'), sid = val(ppr, 'pStyle'), st = styles[sid] || {};
    let hl = 0; const m = /^(heading|제목)\s*(\d)$/i.exec(st.name || '') || /^Heading(\d)$/i.exec(sid || '');
    if (m) hl = +(m[2] || m[1]); else if (st.name === 'Title' || st.name === '제목') hl = 1; else if (st.outline != null && st.outline < 6) hl = st.outline + 1;
    const md = runsToMd(runs.map(r => hl ? { ...r, b: false } : r));
    if (inCell) { sink.push(md); return; }
    const numPr = ppr && ppr.getElementsByTagNameNS('*', 'numPr')[0];
    const styleList = /list ?bullet|글머리/i.test(st.name || sid || '') ? 'bullet' : /list ?number|번호 ?매기기/i.test(st.name || sid || '') ? 'decimal' : null;
    const bm = /^\s*([•●○◦▪■□◆◇·∙\-–※➢➤▶►])\s+/.exec(text);
    if (hl) sink.push('', '#'.repeat(Math.min(6, hl)) + ' ' + unescHead(md.trim()), '');
    else if (numPr || st.numId || styleList) { const lvl = +(val(numPr, 'ilvl') || 0), id = val(numPr, 'numId') || st.numId, f = styleList && !numPr ? styleList : ((numFmt[id] || {})[lvl] || styleList || 'bullet'); sink.push('  '.repeat(lvl) + (f === 'bullet' ? '- ' : '1. ') + md.trim()); }
    else if (bm) sink.push('- ' + md.replace(/^\s*(\\?[•●○◦▪■□◆◇·∙\-–※➢➤▶►])\s+/, '').trim());
    else sink.push(md);
  };
  const table = (tbl) => {
    tables++;
    const grid = [];
    kids(tbl, 'tr').forEach((tr, r) => {
      grid[r] = grid[r] || []; let c = 0;
      for (const tc of kids(tr, 'tc')) {
        while (grid[r][c] !== undefined) c++;
        const pr = kid(tc, 'tcPr'), span = +(val(pr, 'gridSpan') || 1), vm = pr && pr.getElementsByTagNameNS('*', 'vMerge')[0];
        const lines = []; for (const p of kids(tc, 'p')) para(p, lines, true); for (const t of kids(tc, 'tbl')) lines.push('(표)');
        const cont = vm && vm.getAttribute('w:val') !== 'restart';
        grid[r][c] = cont ? '' : lines.filter(x => x.trim()).join('\n');
        for (let j = 1; j < span; j++) grid[r][c + j] = '';
        c += span;
      }
    });
    return tableToMd(grid.map(row => Array.from(row, x => x ?? '')));
  };
  const body = parseXml(docXml).getElementsByTagNameNS('*', 'body')[0];
  for (const el of body.children) { if (el.localName === 'p') para(el, out, false); else if (el.localName === 'tbl') out.push('', table(el), ''); }
  return { md: tidy(out), stats: { tables, pics } };
}
// 빈 줄 정리: 셋 이상 이어진 빈 줄은 하나로, 목록 줄 사이 빈 줄은 지움
function captionFix(l) {
  const m = /^(?:\*\*)?<(표|그림)\s*(\d+)>\s*(.*?)(?:\*\*)?$/.exec(l.trim());
  if (!m) return l;
  return m[3].trim() ? `${m[1]} ${m[2]}. ${m[3].trim()}` : null;   // 번호만 있는 캡션은 내보낼 때 저절로 다시 붙음
}
function tidy(lines) {
  lines = lines.flatMap(l => l.split('\n')).map(captionFix).filter(l => l !== null);
  // 목록 덩어리 앞뒤에는 빈 줄(목록 바로 아래 글이 목록 항목에 붙어 읽히지 않게), 목록 안 빈 줄은 지움
  const isLi = (l) => /^\s*(?:-|\d+\.) /.test(l);
  const out = [];
  for (const l of lines.join('\n').split('\n')) {
    const prev = out[out.length - 1];
    if (prev !== undefined && l.trim() && prev.trim() && isLi(prev) !== isLi(l)) out.push('');
    out.push(l);
  }
  let t = out.join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\s+$/g, '') + '\n';
  return t.replace(/^(\s*(?:-|\d+\.) .*)\n\n(?=\s*(?:-|\d+\.) )/gm, '$1\n');
}
export function convertDoc(name, bytes) {
  if (/\.hwpx$/i.test(name)) return hwpxToMarkdown(bytes);
  if (/\.docx$/i.test(name)) return docxToMarkdown(bytes);
  throw new Error('HWPX·DOCX 파일만 가져올 수 있습니다');
}
