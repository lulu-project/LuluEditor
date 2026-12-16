// 인용·참고문헌: 서지 자료(BibTeX .bib · CSL JSON .json)를 넣어 두고 본문에 [@키]로 인용 → 내보낼 때 형식에 맞춰 바꾸고 참고문헌 목록을 만듦
import { settings, saveSettings, idb } from '../store.js';
import { h, dialog, toast } from '../util.js';
import { activeView } from '../core.js';

let LIB = { name: '', items: [] };
export const lib = () => LIB;
export async function loadLib() { try { const l = await idb.get('citeLib'); if (l && Array.isArray(l.items)) LIB = l; } catch {} return LIB; }
loadLib();
const isHangul = (s) => /[가-힣]/.test(s || '');

// ---------- 읽기 ----------
function splitName(s) {
  s = s.replace(/[{}]/g, '').trim();
  if (!s) return null;
  if (isHangul(s)) return { family: s.replace(/\s+/g, ''), given: '', ko: true };
  if (s.includes(',')) { const [f, g] = s.split(',').map(x => x.trim()); return { family: f, given: g || '' }; }
  const p = s.split(/\s+/); return { family: p.pop(), given: p.join(' ') };
}
export function parseBibtex(src) {
  const items = [];
  const re = /@(\w+)\s*\{\s*([^,\s]+)\s*,/g; let m;
  while ((m = re.exec(src))) {
    const type = m[1].toLowerCase(); if (['comment', 'string', 'preamble'].includes(type)) continue;
    let i = re.lastIndex, depth = 1, body = '';
    for (; i < src.length && depth > 0; i++) { const c = src[i]; if (c === '{') depth++; else if (c === '}') { depth--; if (!depth) break; } body += c; }
    re.lastIndex = i;
    const f = {}; const fre = /(\w+)\s*=\s*/g; let fm;
    while ((fm = fre.exec(body))) {
      let j = fre.lastIndex, val = '';
      if (body[j] === '{') { let d = 0; for (; j < body.length; j++) { const c = body[j]; if (c === '{') { d++; if (d === 1) continue; } else if (c === '}') { d--; if (!d) { j++; break; } } val += c; } }
      else if (body[j] === '"') { j++; for (; j < body.length && body[j] !== '"'; j++) val += body[j]; j++; }
      else { const mm = /^[^,]*/.exec(body.slice(j)); val = mm[0].trim(); j += mm[0].length; }
      f[fm[1].toLowerCase()] = val.replace(/\s+/g, ' ').replace(/[{}]/g, '').trim();
      fre.lastIndex = j;
    }
    items.push(norm({ key: m[2], type, title: f.title, authors: (f.author || '').split(/\s+and\s+/i).map(splitName).filter(Boolean), editors: (f.editor || '').split(/\s+and\s+/i).map(splitName).filter(Boolean), year: (f.year || f.date || '').slice(0, 4), container: f.journal || f.journaltitle || f.booktitle || '', volume: f.volume, issue: f.number || f.issue, pages: f.pages, publisher: f.publisher || f.institution || f.school || '', doi: f.doi, url: f.url }));
  }
  return items;
}
export function parseCslJson(src) {
  const arr = JSON.parse(src); const list = Array.isArray(arr) ? arr : (arr.items || []);
  return list.map(x => norm({ key: x['citation-key'] || x.citationKey || x.id, type: x.type, title: x.title, authors: (x.author || []).map(a => a.literal ? { family: a.literal, given: '', ko: isHangul(a.literal) } : { family: a.family || '', given: a.given || '', ko: isHangul(a.family) }), year: String(((x.issued || {})['date-parts'] || [[]])[0][0] || (x.issued && x.issued.raw) || '').slice(0, 4), container: x['container-title'] || '', volume: x.volume, issue: x.issue, pages: x.page, publisher: x.publisher, doi: x.DOI, url: x.URL }));
}
const norm = (it) => ({ ...it, key: String(it.key || '').trim(), title: (it.title || '').trim(), pages: (it.pages || '').replace(/--/g, '–').replace(/-/g, '–'), authors: it.authors || [] });

// ---------- 형식 ----------
export const STYLES = [['apa', 'APA 7 (Kim, 2025)'], ['ieee', 'IEEE [1]'], ['ko', '국내 학술지 (김장길, 2025)']];
const initials = (g) => g.split(/[\s-]+/).filter(Boolean).map(x => x[0].toUpperCase() + '.').join(' ');
const nameApa = (a) => a.ko ? a.family + (a.given || '') : `${a.family}, ${initials(a.given || '')}`.replace(/, $/, '');
const nameIeee = (a) => a.ko ? a.family + (a.given || '') : `${initials(a.given || '')} ${a.family}`.trim();
const surname = (a) => a.ko ? a.family + (a.given || '') : a.family;
function authorsText(it, style) {
  const as = it.authors.length ? it.authors : (it.editors || []);
  if (!as.length) return '';
  const ko = as.some(a => a.ko);
  if (style === 'ieee') { const n = as.map(nameIeee); return n.length > 6 ? n[0] + ' et al.' : n.length > 2 ? n.slice(0, -1).join(', ') + ', and ' + n[n.length - 1] : n.join(' and '); }
  if (style === 'ko' && ko) return as.map(surname).join('·');
  if (as.every(a => a.ko)) return as.map(surname).join(', ');   // 한글 저자는 이름 그대로 쉼표로
  const n = as.map(nameApa); return n.length === 1 ? n[0] : n.length > 20 ? n.slice(0, 19).join(', ') + ', … ' + n[n.length - 1] : n.slice(0, -1).join(', ') + ', & ' + n[n.length - 1];
}
export function inText(it, style, { narrative = false, loc = '' } = {}) {
  const as = it.authors.length ? it.authors : (it.editors || []);
  const ko = as.some(a => a.ko);
  const who = !as.length ? (it.title || it.key).slice(0, 20) : as.length === 1 ? surname(as[0]) : as.length === 2 ? (ko ? `${surname(as[0])}·${surname(as[1])}` : `${surname(as[0])} & ${surname(as[1])}`) : (ko ? `${surname(as[0])} 외` : `${surname(as[0])} et al.`);
  const y = it.year || 'n.d.';
  const l = loc ? `, ${loc}` : '';
  return narrative ? `${who} (${y}${l})` : `${who}, ${y}${l}`;
}
export function reference(it, style, n) {
  const A = authorsText(it, style), y = it.year || 'n.d.', t = it.title, c = it.container;
  const vi = it.volume ? (it.issue ? `${it.volume}(${it.issue})` : it.volume) : '';
  const doi = it.doi ? `https://doi.org/${it.doi.replace(/^https?:\/\/doi\.org\//, '')}` : (it.url || '');
  if (style === 'ieee') {
    const parts = [`${A}, “${t},”`]; if (c) parts.push(`*${c}*,`); if (it.volume) parts.push(`vol. ${it.volume},`); if (it.issue) parts.push(`no. ${it.issue},`); if (it.pages) parts.push(`pp. ${it.pages},`); if (!c && it.publisher) parts.push(`${it.publisher},`); parts.push(`${y}${doi ? ',' : '.'}`); if (doi) parts.push(it.doi ? `doi: ${it.doi}.` : doi + '.');
    return `[${n}] ` + parts.join(' ');
  }
  const ko = (it.authors || []).some(a => a.ko) || isHangul(t);
  if (style === 'ko' && ko) return `${A}(${y}), “${t}”` + (c ? `, 『${c}』` : '') + (vi ? `, ${vi}` : '') + (it.pages ? `, ${it.pages.replace(/–/g, '-')}` : '') + (!c && it.publisher ? `, ${it.publisher}` : '') + '.' + (doi ? ` ${doi}` : '');
  return `${A} (${y}). ${t}.` + (c ? ` *${c}*` + (vi ? `, *${it.volume}*${it.issue ? `(${it.issue})` : ''}` : '') + (it.pages ? `, ${it.pages}` : '') + '.' : (it.publisher ? ` ${it.publisher}.` : '')) + (doi ? ` ${doi}` : '');
}
// ---------- 본문 처리 ----------
const CITE_RE = /\[((?:-?@[\w:.#$%&+?<>~/-]+(?:\s*,\s*[^;\]]+)?\s*;?\s*)+)\]/g;
const REF_HEAD = /^\s{0,3}(#{1,6}\s*)?(\*\*)?\s*(참고\s*문헌|References|Bibliography)\s*(\*\*)?\s*$/i;
export function processCitations(text, { style = settings.citeStyle || 'apa', items = LIB.items, makeList = true } = {}) {
  if (!items.length || !/\[-?@/.test(text)) return { text, used: [], missing: [] };
  const byKey = new Map(items.map(it => [it.key, it]));
  const order = [], missing = new Set();
  const num = (k) => { let i = order.indexOf(k); if (i < 0) { order.push(k); i = order.length - 1; } return i + 1; };
  let fence = false;
  const out = text.split('\n').map(line => {
    if (/^\s{0,3}(`{3,}|~{3,})/.test(line)) { fence = !fence; return line; }
    if (fence) return line;
    return line.replace(CITE_RE, (all, inner) => {
      const parts = inner.split(';').map(p => p.trim()).filter(Boolean).map(p => { const m = /^(-?)@([^\s,]+)\s*(?:,\s*(.+))?$/.exec(p); return m ? { sup: !!m[1], key: m[2], loc: (m[3] || '').trim() } : null; }).filter(Boolean);
      if (!parts.length || parts.some(p => !byKey.has(p.key))) { parts.forEach(p => { if (!byKey.has(p.key)) missing.add(p.key); }); return all; }
      if (style === 'ieee') { const ns = parts.map(p => num(p.key)); return parts.map((p, i) => `[${ns[i]}${p.loc ? ', ' + p.loc : ''}]`).join(''); }
      parts.forEach(p => num(p.key));
      return '(' + parts.map(p => p.sup ? (byKey.get(p.key).year || 'n.d.') + (p.loc ? ', ' + p.loc : '') : inText(byKey.get(p.key), style, { loc: p.loc })).join('; ') + ')';
    });
  });
  if (!order.length || !makeList) return { text: out.join('\n'), used: order, missing: [...missing] };
  let refs = order.map(k => byKey.get(k));
  if (style !== 'ieee') refs = refs.slice().sort((a, b) => authorsText(a, style).localeCompare(authorsText(b, style), 'ko') || String(a.year).localeCompare(String(b.year)));
  const list = refs.map((it) => reference(it, style, order.indexOf(it.key) + 1));
  const listMd = list.join('\n\n');
  // 넣을 자리: ‘참고문헌’ 제목 바로 아래가 비어 있으면 거기, 아니면 문서 끝에 새 제목과 함께
  let hi = -1;
  for (let i = out.length - 1; i >= 0; i--) if (REF_HEAD.test(out[i])) { hi = i; break; }
  const nextNonEmpty = (i) => { for (let k = i + 1; k < out.length; k++) if (out[k].trim()) return out[k]; return null; };
  if (hi >= 0 && (nextNonEmpty(hi) === null || /^\s{0,3}#{1,6}\s/.test(nextNonEmpty(hi)))) out.splice(hi + 1, 0, '', listMd);
  else out.push('', '## ' + (style === 'apa' && !refs.some(r => (r.authors || []).some(a => a.ko)) ? 'References' : '참고문헌'), '', listMd);
  return { text: out.join('\n'), used: order, missing: [...missing] };
}
export const citeActive = () => settings.citeOn !== false && LIB.items.length > 0;

// ---------- 창 ----------
export async function libraryDialog() {
  await loadLib();
  const body = h('div.ct-wrap');
  const draw = () => {
    const seg = h('div.seg', STYLES.map(([k, l]) => h('button.seg-btn', { type: 'button', role: 'radio', 'aria-checked': String((settings.citeStyle || 'apa') === k), onclick: () => { settings.citeStyle = k; saveSettings(); draw(); } }, l)));
    const sample = LIB.items[0];
    body.replaceChildren(
      h('div.mg-line', h('b', '서지 자료'), h('span', LIB.items.length ? `${LIB.name || '자료'} · ${LIB.items.length}건` : '아직 없음'),
        h('button.btn.small', { type: 'button', onclick: async () => {
          const inp = h('input', { type: 'file', accept: '.bib,.json,.txt', style: { display: 'none' } });
          inp.onchange = async () => { const f = inp.files && inp.files[0]; inp.remove(); if (!f) return; const t = await f.text(); let items = [];
            try { items = /^\s*[[{]/.test(t) ? parseCslJson(t) : parseBibtex(t); } catch (e) { toast('읽지 못했습니다: ' + e.message, { kind: 'error' }); return; }
            items = items.filter(x => x.key); if (!items.length) { toast('서지 항목을 찾지 못했습니다', { kind: 'warn' }); return; }
            LIB = { name: f.name, items }; await idb.set('citeLib', LIB); toast(`${items.length}건을 넣었습니다`, { kind: 'ok' }); draw(); };
          document.body.append(inp); inp.click(); } }, LIB.items.length ? '다른 파일로 바꾸기…' : '서지 파일 넣기 (.bib·.json)…'),
        LIB.items.length ? h('button.btn.small', { type: 'button', onclick: async () => { LIB = { name: '', items: [] }; await idb.set('citeLib', LIB); draw(); } }, '지우기') : null),
      h('div.mg-line', h('b', '형식'), seg),
      h('label.check', h('input', { type: 'checkbox', checked: settings.citeOn !== false, onchange: (e) => { settings.citeOn = e.target.checked; saveSettings(); } }), h('span', '미리보기·내보내기에서 [@키]를 인용으로 바꾸고 참고문헌 목록 만들기')),
      sample ? h('div.ct-sample', h('div.dt-label', '보기'), h('p', `본문: ${(settings.citeStyle || 'apa') === 'ieee' ? '[1]' : '(' + inText(sample, settings.citeStyle || 'apa') + ')'}`), h('p', reference(sample, settings.citeStyle || 'apa', 1).replace(/\*/g, ''))) : null,
      h('p.muted.small', 'Zotero: 내보낼 항목을 고르고 ‘내보내기’에서 BibTeX 또는 CSL JSON으로 저장한 파일을 넣으세요. 본문에는 [@키], 여러 개는 [@키1; @키2], 쪽은 [@키, p. 12], 연도만은 [-@키]로 씁니다. ‘참고문헌’ 제목 아래를 비워 두면 거기에, 없으면 문서 끝에 목록이 붙습니다.'));
  };
  draw();
  await dialog({ title: '인용·참고문헌', className: 'ct-dialog', body, buttons: [{ label: '닫기', value: true, primary: true }] });
}
export async function insertCitation() {
  await loadLib();
  const v = activeView(); if (!v) return;
  if (!LIB.items.length) { toast('서지 자료가 없습니다 — 먼저 ‘인용·참고문헌’에서 .bib·.json을 넣으세요', { kind: 'warn', ms: 4000 }); return libraryDialog(); }
  const q = h('input.field', { type: 'text', placeholder: '저자·제목·연도·키로 찾기', 'aria-label': '인용 찾기' });
  const box = h('div.sn-list'); const picked = new Set(); let shown = [];
  const draw = () => { const k = q.value.trim().toLowerCase(); shown = LIB.items.filter(it => !k || [it.key, it.title, it.year, it.container, ...it.authors.map(a => a.family + a.given)].join(' ').toLowerCase().includes(k)).slice(0, 200);
    box.replaceChildren(...shown.map(it => h('label.sn-item' + (picked.has(it.key) ? '.on' : ''), h('input', { type: 'checkbox', checked: picked.has(it.key), onchange: (e) => { e.target.checked ? picked.add(it.key) : picked.delete(it.key); draw(); } }), h('b', inText(it, 'apa')), h('span.muted', it.title)))); };
  q.addEventListener('input', draw); draw();
  const ok = await dialog({ title: '인용 넣기', className: 'sn-dialog', focusSel: 'input.field', body: h('div.sn-wrap', q, box, h('p.muted.small', '여러 개를 체크하면 [@키1; @키2]로 한 번에 넣습니다.')), buttons: [{ label: '취소', value: false }, { label: '넣기', value: true, primary: true }] });
  if (!ok) return;
  const keys = picked.size ? [...picked] : (shown[0] ? [shown[0].key] : []); if (!keys.length) return;
  const t = '[' + keys.map(k => '@' + k).join('; ') + ']', s = v.state.selection.main;
  v.dispatch({ changes: { from: s.from, to: s.to, insert: t }, selection: { anchor: s.from + t.length }, userEvent: 'input' }); v.focus();
}
// 문서 글 자체를 인용·참고문헌이 들어간 글로 바꾸기(보내기 전 굳히기)
export async function bakeCitations() {
  await loadLib();
  const v = activeView(); if (!v) return;
  const r = processCitations(v.state.doc.toString());
  if (!r.used.length) { toast(r.missing.length ? `서지 자료에 없는 키: ${r.missing.join(', ')}` : '바꿀 인용이 없습니다', { kind: 'warn' }); return; }
  v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: r.text }, userEvent: 'input' });
  toast(`인용 ${r.used.length}건을 글로 바꾸고 참고문헌 목록을 넣었습니다${r.missing.length ? ` · 없는 키: ${r.missing.join(', ')}` : ''}`, { kind: 'ok', ms: 4000 });
}
