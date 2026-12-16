// 노션 마크다운(노션 API가 주는 '확장 마크다운') ↔ 루루에디터 마크다운
// - 가져오기: 블록 단위로 잘라 바꾸고, 블록마다 '노션 원문 줄 범위 ↔ 루루 글 줄 범위'를 기억
// - 올리기: 가져온 뒤 고친 곳만 찾아, 그 블록의 노션 원문을 고친 글로 바꾸는 편집 목록을 만듦
//   (손대지 않은 그림·표·콜아웃·하위 페이지는 노션에서 그대로 유지)
import { diffArrays } from 'diff';

const FRAGILE = /!\[[^\]]*\]\(|<(file|video|audio|pdf|unknown|embed|bookmark)\b/;
const LIST_RE = /^\s*(?:[-*+]|\d+[.)])\s/;
const BLOCK_TAGS = ['table', 'callout', 'details', 'columns', 'column', 'synced_block'];

// ---------- 블록 나누기 ----------
// 노션 원문은 블록마다 한 줄(자식 블록은 탭 들여쓰기), 여러 줄짜리는 ``` / $$ / <table>…</table> 같은 묶음
export function splitChunks(raw) {
  const L = raw.split('\n'), out = [];
  let i = 0;
  while (i < L.length) {
    const s = i, line = L[i];
    if (/^```/.test(line)) { i++; while (i < L.length && !/^```\s*$/.test(L[i])) i++; i++; }
    else if (line.trim() === '$$') { i++; while (i < L.length && L[i].trim() !== '$$') i++; i++; }
    else {
      const m = /^<([a-z_]+)\b/.exec(line);
      if (m && BLOCK_TAGS.includes(m[1]) && !new RegExp(`</${m[1]}>\\s*$`).test(line) && !/\/>\s*$/.test(line)) {
        const tag = m[1], open = new RegExp(`<${tag}\\b`, 'g'), close = new RegExp(`</${tag}>`, 'g');
        let depth = 0;
        for (; i < L.length; i++) { depth += (L[i].match(open) || []).length - (L[i].match(close) || []).length; if (depth <= 0) { i++; break; } }
      } else i++;
    }
    // 이어지는 탭 들여쓰기 줄은 자식 블록 → 같은 묶음
    while (i < L.length && /^\t/.test(L[i])) i++;
    out.push({ rs: s, re: Math.min(i, L.length) });
  }
  return out;
}

// ---------- 줄 안 바꾸기 ----------
const attr = (s, name) => { const m = new RegExp(`${name}="([^"]*)"`).exec(s); return m ? m[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&') : ''; };
export function inlineToLulu(s, ctx = {}) {
  s = s.replace(/\s*\{(?:color|toggle|fit-page-width)="[^"]*"(?:\s+[\w-]+="[^"]*")*\}\s*$/, '');
  s = s.replace(/<page\b([^>]*)>([\s\S]*?)<\/page>/g, (m, a, t) => `[📄 ${t || '제목 없음'}](${attr(a, 'url')})`);
  s = s.replace(/<database\b([^>]*)>([\s\S]*?)<\/database>/g, (m, a, t) => `[🗂 ${t || '제목 없음'}](${attr(a, 'url')})`);
  s = s.replace(/<mention-(?:page|database|data-source)\b([^>]*)>([\s\S]*?)<\/mention-[a-z-]+>/g, (m, a, t) => `[${t}](${attr(a, 'url')})`);
  s = s.replace(/<mention-(?:user|agent)\b[^>]*>([\s\S]*?)<\/mention-[a-z-]+>/g, (m, t) => '@' + t);
  s = s.replace(/<mention-date\b([^>]*)\/>/g, (m, a) => { const st = attr(a, 'start'), en = attr(a, 'end'); return en ? `${st}~${en}` : st; });
  s = s.replace(/<unknown\b([^>]*)\/>/g, (m, a) => { const u = attr(a, 'url'); return u ? `[${attr(a, 'alt') || '노션 블록'}](${u})` : ''; });
  s = s.replace(/<(file|video|audio|pdf)\b([^>]*)>([\s\S]*?)<\/\1>/g, (m, k, a, t) => `📎 ${t || ({ file: '첨부 파일', video: '동영상', audio: '소리', pdf: 'PDF' })[k]} (노션 첨부)`);
  s = s.replace(/<(file|video|audio|pdf)\b([^>]*)\/>/g, (m, k) => `📎 ${({ file: '첨부 파일', video: '동영상', audio: '소리', pdf: 'PDF' })[k]} (노션 첨부)`);
  s = s.replace(/<table_of_contents\b[^>]*\/>/g, '').replace(/<empty-block\s*\/>/g, '');
  for (let k = 0; k < 4; k++) {
    const b = s;
    s = s.replace(/<span\b([^>]*)>([\s\S]*?)<\/span>/g, (m, a, t) => /underline="true"/.test(a) ? `<u>${t}</u>` : t);
    if (b === s) break;
  }
  if (ctx.image) s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (m, alt, url) => `![${alt}](${ctx.image(url, alt)})`);
  return s;
}

// 표: <table …><tr><td>…</td></tr></table> → 파이프 표
function tableToLulu(lines, ctx) {
  const src = lines.join('\n'), rows = [];
  const hasHeader = /header-row="true"/.test(lines[0]);
  for (const tr of src.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)) {
    const cells = [...tr[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map(c => inlineToLulu(c[1].trim(), ctx).replace(/\n\t*/g, '<br>').replace(/\|/g, '\\|'));
    rows.push(cells);
  }
  if (!rows.length) return '';
  const n = Math.max(...rows.map(r => r.length));
  const pad = (r) => { while (r.length < n) r.push(''); return '| ' + r.join(' | ') + ' |'; };
  const head = hasHeader ? rows.shift() : Array(n).fill('');
  return [pad(head), '|' + ' --- |'.repeat(n), ...rows.map(pad)].join('\n');
}
const dedent = (lines, k = 1) => lines.map(l => l.replace(new RegExp(`^\\t{0,${k}}`), ''));

function chunkToLulu(lines, ctx) {
  const first = lines[0] || '';
  if (/^<table\b/.test(first)) return tableToLulu(lines, ctx);
  if (/^<callout\b/.test(first)) {
    const icon = attr(first, 'icon');
    const inner = blocksToLulu(dedent(lines.slice(1, -1)).join('\n'), ctx).text;
    const ls = inner.split('\n');
    if (icon) ls[0] = icon + ' ' + ls[0];
    return ls.map(l => l ? '> ' + l : '>').join('\n');
  }
  if (/^<details\b/.test(first)) {
    const body = lines.slice(1, -1);
    let title = '';
    const si = body.findIndex(l => /<summary>/.test(l));
    if (si >= 0) { title = (/<summary>([\s\S]*?)<\/summary>/.exec(body[si]) || [, ''])[1]; body.splice(si, 1); }
    const inner = blocksToLulu(dedent(body).join('\n'), ctx).text;
    return `**▸ ${inlineToLulu(title, ctx)}**` + (inner ? '\n\n' + inner : '');
  }
  if (/^<(columns|column|synced_block)\b/.test(first)) {
    const body = lines.filter(l => !/^\t*<\/?(columns|column|synced_block)\b[^>]*>\s*$/.test(l));
    return blocksToLulu(body.map(l => l.replace(/^\t+/, (t) => t.slice(Math.min(t.length, /^<columns/.test(first) ? 2 : 1)))).join('\n'), ctx).text;
  }
  if (/^```/.test(first) || first.trim() === '$$') return lines.join('\n');
  // 일반 블록(+자식): 줄마다 글자 꾸밈만 바꿈, 들여쓰기 유지
  return lines.map(l => { const m = /^(\t*)(.*)$/.exec(l); return m[1] + inlineToLulu(m[2], ctx); }).join('\n').replace(/\n+$/, '');
}

// 노션 원문 → 루루 글 + 블록 대응표
export function blocksToLulu(raw, ctx = {}) {
  const lines = raw.replace(/\r\n?/g, '\n').split('\n');
  const chunks = splitChunks(lines.join('\n'));
  let text = '', line = 0, prevList = null;
  const meta = [];
  for (const c of chunks) {
    const src = lines.slice(c.rs, c.re);
    const t = chunkToLulu(src, ctx);
    const blank = !t.trim();
    if (blank) { meta.push({ rs: c.rs, re: c.re, ts: line, te: line, blank: true }); continue; }
    const isList = LIST_RE.test(t);
    if (text) { const sep = isList && prevList ? '\n' : '\n\n'; text += sep; line += sep.length - 1; }
    const n = t.split('\n').length;
    meta.push({ rs: c.rs, re: c.re, ts: line, te: line + n, fragile: FRAGILE.test(src.join('\n')) });
    text += t; line += n; prevList = isList;
  }
  return { text, chunks: meta };
}

// 노션 원문에 든 그림 주소들
export function imagesIn(raw) { return [...raw.matchAll(/!\[([^\]]*)\]\(([^)\s]+)\)/g)].map(m => ({ alt: m[1], url: m[2] })); }
// 서명이 붙은 그림 주소는 받을 때마다 뒤(?…)가 바뀌므로 앞부분으로 같은 그림인지 봄
export const urlKey = (u) => String(u).split('?')[0];
export const normRaw = (raw) => String(raw).replace(/(https?:\/\/[^\s)"<>?]+)\?[^\s)"<>]*/g, '$1');

// ---------- 루루 글 → 노션 원문 ----------
export function luluToNotion(text, ctx = {}) {
  const L = text.replace(/\r\n?/g, '\n').split('\n'), out = [];
  for (let i = 0; i < L.length; i++) {
    let l = L[i];
    // 파이프 표
    if (/^\s*\|.*\|\s*$/.test(l) && i + 1 < L.length && /^\s*\|?\s*:?-{2,}/.test(L[i + 1])) {
      const rows = [];
      const cells = (s) => s.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'));
      rows.push(cells(l)); i += 2;
      while (i < L.length && /^\s*\|.*\|\s*$/.test(L[i])) { rows.push(cells(L[i])); i++; }
      i--;
      out.push('<table header-row="true">', ...rows.flatMap(r => ['\t<tr>', ...r.map(c => `\t\t<td>${inlineToNotion(c.replace(/<br\s*\/?>/g, ' '), ctx)}</td>`), '\t</tr>']), '</table>');
      continue;
    }
    if (/^```/.test(l)) { out.push(l); i++; while (i < L.length && !/^```\s*$/.test(L[i])) out.push(L[i++]); if (i < L.length) out.push(L[i]); continue; }
    if (!l.trim()) continue;   // 빈 줄은 블록 사이 구분일 뿐
    out.push(inlineToNotion(l, ctx));
  }
  return out.join('\n');
}
function inlineToNotion(s, ctx) {
  s = s.replace(/<u>([\s\S]*?)<\/u>/g, '<span underline="true">$1</span>');
  s = s.replace(/!\[([^\]]*)\]\((assets\/[^)\s]+)\)/g, (m, alt, src) => ctx.localImage ? ctx.localImage(src, alt) : `[그림: ${alt || src}]`);
  return s;
}

// ---------- 올릴 편집 만들기 ----------
// base: {raw, text, chunks} (가져올 때), local: 지금 글, fresh: 지금 노션 원문
export function planPush(base, local, fresh, ctx = {}) {
  const rawL = base.raw.split('\n');
  const bl = base.text.split('\n'), ll = local.replace(/\r\n?/g, '\n').split('\n');
  const parts = diffArrays(bl, ll);
  // 바뀐 곳 모으기 (기준 줄 범위 + 새 줄)
  const regions = [];
  let bi = 0, li = 0, cur = null;
  for (const p of parts) {
    const n = p.value.length;
    if (!p.added && !p.removed) { if (cur) { regions.push(cur); cur = null; } bi += n; li += n; continue; }
    if (!cur) cur = { bs: bi, be: bi, ls: li, le: li };
    if (p.removed) { bi += n; cur.be = bi; } else { li += n; cur.le = li; }
  }
  if (cur) regions.push(cur);
  const content = base.chunks.map((c, k) => ({ ...c, k })).filter(c => !c.blank);
  const rawOf = (a, b) => rawL.slice(content[a].rs, content[b].re).join('\n');
  // 바뀐 곳을 블록 경계까지 넓히고, 겹치면 합침
  const wide = [];
  for (const r of regions) {
    const hit = r.bs === r.be ? content.filter(c => c.ts < r.bs && c.te > r.bs) : content.filter(c => c.ts < r.be && c.te > r.bs);
    let w;
    if (hit.length) {
      const a = content.indexOf(hit[0]), b = content.indexOf(hit[hit.length - 1]);
      const ts = content[a].ts, te = content[b].te;
      w = { a, b, ts, te, ls: r.ls - (r.bs - ts), le: r.le + (te - Math.max(r.be, r.bs)) };
    } else w = { a: -1, b: -1, ts: r.bs, te: r.bs, ls: r.ls, le: r.le, at: r.bs };
    const last = wide[wide.length - 1];
    if (last && last.a >= 0 && w.a >= 0 && w.a <= last.b) { last.b = Math.max(last.b, w.b); last.te = Math.max(last.te, w.te); last.le = Math.max(last.le, w.le); }
    else wide.push(w);
  }
  const edits = [], warnings = [];
  const count = (hay, s) => { let n = 0, i = -1; while ((i = hay.indexOf(s, i + 1)) >= 0) { n++; if (n > 1) break; } return n; };
  // 노션 원문에서 하나로 딱 집히도록 앞 블록을 붙여 넓힘
  const unique = (a, b, newStr, mode) => {
    for (let k = 0; k < 4; k++) {
      const old = rawOf(a, b);
      const n = count(fresh, old);
      if (n === 1) return { old_str: old, new_str: newStr(a) };
      if (n === 0) return null;
      if (a === 0 || content[a - 1].fragile) return null;
      a--;
    }
    return null;
  };
  for (const w of wide) {
    const add = ll.slice(w.ls, w.le).join('\n');
    const addN = luluToNotion(add, ctx);
    if (w.a < 0) {
      // 블록 사이에 새로 넣은 글
      if (!addN.trim()) continue;
      const prev = [...content].reverse().find(c => c.te <= w.at), next = content.find(c => c.ts >= w.at);
      let e = null;
      if (prev && !prev.fragile) { const i = content.indexOf(prev); e = unique(i, i, (a) => rawOf(a, i) + '\n' + addN); }
      if (!e && next && !next.fragile) { const j = content.indexOf(next); e = unique(j, j, (a) => (a < j ? rawOf(a, j - 1) + '\n' : '') + addN + '\n' + rawL.slice(content[j].rs, content[j].re).join('\n')); }
      if (!e && !content.length) { edits.push({ replace: addN }); continue; }
      if (e) edits.push(e); else warnings.push(`새로 넣은 글 "${short(add)}"의 자리를 노션에서 찾지 못해 올리지 않았습니다(바로 옆이 그림이거나 노션에서 그 부분이 바뀜)`);
      continue;
    }
    const frag = content.slice(w.a, w.b + 1).find(c => c.fragile);
    if (frag) { warnings.push(`그림·첨부가 있는 부분 "${short(bl.slice(frag.ts, frag.te).join(' '))}" 근처를 고친 내용은 올리지 않았습니다 — 노션 그림은 노션에서 직접 고치세요`); continue; }
    if (!addN.trim()) {
      // 지운 블록: 앞의 줄바꿈까지 지움
      const old = rawOf(w.a, w.b);
      const n = count(fresh, old);
      if (n !== 1) { warnings.push(`지운 부분 "${short(bl.slice(w.ts, w.te).join(' '))}"을 노션에서 찾지 못했습니다`); continue; }
      const i = fresh.indexOf(old);
      edits.push(i > 0 && fresh[i - 1] === '\n' ? { old_str: '\n' + old, new_str: '' } : (fresh[i + old.length] === '\n' ? { old_str: old + '\n', new_str: '' } : { old_str: old, new_str: '' }));
      continue;
    }
    const e = unique(w.a, w.b, (a) => (a < w.a ? rawOf(a, w.a - 1) + '\n' : '') + addN);
    if (e) edits.push(e); else warnings.push(`고친 부분 "${short(bl.slice(w.ts, w.te).join(' '))}"이 노션에서 그사이 바뀌어 올리지 않았습니다`);
  }
  return { edits, warnings };
}
const short = (s) => { s = String(s).replace(/\s+/g, ' ').trim(); return s.length > 24 ? s.slice(0, 24) + '…' : s; };

// 노션 주소·아이디에서 페이지 아이디(32자리)
export function pageIdOf(s) {
  s = String(s || '').trim();
  const m = /([0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12})(?:[?#]|$)/i.exec(s.split(/[?#]/)[0] + (s.includes('?') ? '?' : '')) || /([0-9a-f]{32})/i.exec(s);
  if (!m) return null;
  const h = m[1].replace(/-/g, '').toLowerCase();
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
