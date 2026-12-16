// 회의록 글 ↔ 구조: 회의록 창이 쓰는 순수 함수들 (글이 원본, 창은 글을 읽어 보여 주고 고칠 때는 글의 해당 줄만 바꿈)
// 모든 고치기 함수는 { changes: [{from,to,insert}], line? } 를 돌려줌 — 그대로 편집기에 넣으면 Ctrl+Z로 되돌릴 수 있음
export const KINDS = ['질문', '답변', '메모', '결정', '할 일', '완료'];
const TAG = /\[(질문|답변|메모|결정|할 일|완료)\]\s*/;
const HEAD = /^(#{1,6})\s+(.*)$/;
const CIRC = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
const SYM = /^([ \t　]*)(□|○|■|●|▪|◦|•|·|-|\*|\d+[.)]|[가-하][.)]|\(\d+\)|\([가-하]\)|[①-⑳]|[Ⅰ-Ⅻ]\.)[ \t]+/;
const SUMMARY = /^(?:\d+\.\s*)?(결정\s*사항|할\s*일|질문\s*[·ㆍ,]?\s*메모|정리|다음\s*회의)\s*$/;
const p2 = (n) => String(n).padStart(2, '0');
const stripNum = (s) => s.replace(/^(?:\d+\.|[①-⑳]|\(\d+\))\s*/, '').trim();

function index(text) {
  const L = text.split('\n'), off = [0];
  for (let i = 0; i < L.length; i++) off.push(off[i] + L[i].length + 1);
  return { L, from: (i) => off[i], to: (i) => off[i] + L[i].length };
}

export function parseWhen(s) {
  const m = /(\d{4})\D+(\d{1,2})\D+(\d{1,2})/.exec(s || '');
  const t = [...String(s || '').replace(/\d{4}\D+\d{1,2}\D+\d{1,2}\.?/, '').matchAll(/(\d{1,2}):(\d{2})/g)].map(x => `${p2(x[1])}:${x[2]}`);
  return { date: m ? `${m[1]}-${p2(m[2])}-${p2(m[3])}` : '', start: t[0] || '', end: t[1] || '' };
}
export function formatWhen({ date, start, end }) {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || '');
  const day = d ? `${d[1]}.${d[2]}.${d[3]}.(${'일월화수목금토'[new Date(Date.UTC(+d[1], +d[2] - 1, +d[3])).getUTCDay()]})` : '';   // 새 회의록 양식과 같은 모양
  const time = start || end ? `${start || ''}~${end || ''}` : '';
  return [day, time].filter(Boolean).join(' ');
}
export const parsePeople = (s) => String(s || '').replace(/\(\s*\d+\s*명\s*\)\s*$/, '').split(/[,，、]/).map(x => x.trim()).filter(Boolean);
export const formatPeople = (a) => a.length ? `${a.join(', ')} (${a.length}명)` : '';

// ---------- 읽기 ----------
export function parseMeeting(text) {
  const { L } = index(text);
  const m = { isMeeting: /^#\s*회의록/.test(L[0] || ''), title: '', titleLine: -1, info: {}, when: { date: '', start: '', end: '' }, people: [],
    agendas: [], sections: [], items: [], agendaHead: -1, discussHead: -1, discussEnd: L.length };
  const t = /^#\s*회의록\s*(?:[—–-]\s*(.*))?$/.exec(L[0] || '');
  if (t) { m.title = (t[1] || '').trim(); m.titleLine = 0; }
  let fence = false, zone = '', zoneLv = 0, sec = null;
  for (let i = 0; i < L.length; i++) {
    const l = L[i];
    if (/^\s{0,3}(`{3,}|~{3,})/.test(l)) { fence = !fence; continue; }
    if (fence) continue;
    const row = /^\|\s*(회의명|일시|장소|참석자|작성자)\s*\|\s*(.*?)\s*\|\s*$/.exec(l);
    if (row && i < 40) { m.info[row[1]] = { value: row[2], line: i }; continue; }
    const hm = HEAD.exec(l);
    if (hm) {
      const lv = hm[1].length, name = hm[2].trim();
      if (zone === 'discuss' && lv > zoneLv) {   // 논의 내용 아래 소제목 = 안건별 칸
        if (sec) sec.end = i;
        sec = { title: stripNum(name), head: i, end: L.length, agenda: -1 }; m.sections.push(sec);
        continue;
      }
      if (sec) { sec.end = i; sec = null; }
      if (zone === 'discuss') m.discussEnd = i;
      const bare = name.replace(/^\d+\.\s*/, '');
      if (/^안건\s*$/.test(bare)) { zone = 'agenda'; zoneLv = lv; m.agendaHead = i; }
      else if (/^논의(\s*내용)?\s*$/.test(bare)) { zone = 'discuss'; zoneLv = lv; m.discussHead = i; m.discussEnd = L.length; }
      else if (SUMMARY.test(name)) { zone = 'summary'; zoneLv = lv; }
      else if (i > 0) { zone = 'other'; zoneLv = lv; }
      continue;
    }
    if (zone === 'agenda') { const a = /^\s*(?:[①-⑳]|\d+[.)]|[-*])\s+(.*\S)\s*$/.exec(l); if (a) m.agendas.push({ text: a[1], line: i }); continue; }
    if (zone === 'summary') continue;
    const tg = TAG.exec(l); if (!tg) continue;
    const sy = SYM.exec(l), indent = sy ? sy[1].length : (/^\s*/.exec(l)[0].length);
    const body = l.slice(tg.index + tg[0].length).trim();
    const pre = l.slice(sy ? sy[0].length : indent, tg.index).trim();
    const item = { kind: tg[1], line: i, indent, text: (pre ? pre + ' ' : '') + body, section: sec ? m.sections.indexOf(sec) : -1 };
    if (tg[1] === '답변') {
      const q = [...m.items].reverse().find(x => x.kind === '질문');
      if (q && i - (q.answers.length ? q.answers[q.answers.length - 1].line : q.line) <= 3) { q.answers.push({ line: i, text: item.text }); continue; }
      item.kind = '메모';
    }
    if (tg[1] === '질문') {
      item.answers = [];
      const arrow = /\s*(?:→|->)\s*(.+)$/.exec(item.text);
      if (arrow) { item.inline = arrow[1].trim(); item.text = item.text.slice(0, arrow.index).trim(); }
    }
    if (tg[1] === '할 일' || tg[1] === '완료') {
      item.kind = '할 일'; item.done = tg[1] === '완료';
      const meta = /\s*\(\s*담당[:：]\s*([^,)，]*)[,，]?\s*(?:기한[:：]\s*([^)]*))?\)\s*$/.exec(item.text);
      item.who = meta ? (meta[1] || '').trim() : ''; item.due = meta ? (meta[2] || '').trim() : '';
      if (meta) item.text = item.text.slice(0, meta.index).trim();
    }
    m.items.push(item);
  }
  if (sec) sec.end = m.discussEnd;
  // 안건 ↔ 논의 칸 짝짓기(제목이 같으면, 아니면 순서대로)
  m.sections.forEach((s, k) => { const i = m.agendas.findIndex(a => a.text === s.title); s.agenda = i >= 0 ? i : (k < m.agendas.length ? k : -1); });
  if (m.info['일시']) m.when = parseWhen(m.info['일시'].value);
  if (m.info['참석자']) m.people = parsePeople(m.info['참석자'].value);
  if (!m.title && m.info['회의명']) m.title = m.info['회의명'].value;
  m.count = { d: 0, t: 0, done: 0, q: 0, wait: 0, m: 0 };
  for (const it of m.items) {
    if (it.kind === '결정') m.count.d++;
    else if (it.kind === '할 일') { m.count.t++; if (it.done) m.count.done++; }
    else if (it.kind === '질문') { m.count.q++; if (!it.inline && !it.answers.length) m.count.wait++; }
    else m.count.m++;
  }
  return m;
}

// ---------- 머리 정보 고치기 ----------
export function setInfo(text, key, value) {
  const ix = index(text), m = parseMeeting(text), row = m.info[key];
  value = String(value).replace(/\|/g, '/').replace(/\n/g, ' ').trim();
  const changes = [];
  if (row) changes.push({ from: ix.from(row.line), to: ix.to(row.line), insert: `| ${key} | ${value} |` });
  else {
    // 표가 없으면 제목 아래에 새로 만들고, 있으면 마지막 줄 뒤에 더함
    const rows = Object.values(m.info).map(r => r.line);
    if (rows.length) { const last = Math.max(...rows); changes.push({ from: ix.to(last), insert: `\n| ${key} | ${value} |` }); }
    else { const at = m.titleLine >= 0 ? ix.to(0) : 0; changes.push({ from: at, insert: `${m.titleLine >= 0 ? '\n\n' : ''}| 항목 | 내용 |\n|---|---|\n| ${key} | ${value} |\n${m.titleLine >= 0 ? '' : '\n'}` }); }
  }
  if (key === '회의명' && m.titleLine === 0) changes.push({ from: ix.from(0), to: ix.to(0), insert: `# 회의록 — ${value || '회의'}` });
  return { changes };
}
export const setWhen = (text, when) => setInfo(text, '일시', formatWhen(when));
export const setPeople = (text, list) => setInfo(text, '참석자', formatPeople(list));

// ---------- 항목 넣기·고치기 ----------
function nextToken(tok) {
  let m;
  if ((m = /^(\d+)([.)])$/.exec(tok))) return (+m[1] + 1) + m[2];
  if ((m = /^\((\d+)\)$/.exec(tok))) return `(${+m[1] + 1})`;
  if ((m = /^([가-하])([.)])$/.exec(tok))) { const s = '가나다라마바사아자차카타파하', i = s.indexOf(m[1]); return (s[i + 1] || m[1]) + m[2]; }
  if ((m = /^\(([가-하])\)$/.exec(tok))) { const s = '가나다라마바사아자차카타파하', i = s.indexOf(m[1]); return `(${s[i + 1] || m[1]})`; }
  if (/^[①-⑲]$/.test(tok)) return CIRC[CIRC.indexOf(tok) + 1];
  return tok;
}
const itemLine = (kind, body, o = {}) => `[${kind}] ${body.trim()}` + (kind === '할 일' || kind === '완료' ? metaText(o.who, o.due) : '');
const metaText = (who, due) => (who || due) ? `  (담당: ${who || ''}, 기한: ${due || ''})` : '';

// 안건 칸(없으면 논의 내용 전체, 그것도 없으면 문서 끝)에 한 줄 더하기
export function addItem(text, kind, body, o = {}) {
  const ix = index(text), L = ix.L, m = parseMeeting(text);
  body = String(body || '').replace(/\n/g, ' ').trim();
  if (!body) return { changes: [] };
  let s = -1, e = L.length;
  const sec = o.section != null && o.section >= 0 ? m.sections[o.section] : null;
  if (sec) { s = sec.head; e = sec.end; }
  else if (m.discussHead >= 0) { s = m.discussHead; e = m.sections.length ? m.sections[0].head : m.discussEnd; }
  // 칸 안의 마지막 내용 줄과, 본보기로 삼을 가장 얕은 기호 줄
  let last = s, model = null, empty = -1;
  for (let i = s + 1; i < e; i++) {
    if (!L[i].trim()) continue;
    last = i;
    const sy = SYM.exec(L[i]);
    if (sy && (!model || sy[1].length <= model.indent)) model = { indent: sy[1].length, pre: sy[1], tok: sy[2] };
    if (sy && !L[i].slice(sy[0].length).trim()) empty = i; else if (/^(□|○|[①-⑳]|\d+[.)])\s*$/.test(L[i].trim())) empty = i; else empty = -1;
  }
  const line = itemLine(kind, body, o);
  if (empty >= 0) {   // 비어 있는 기호 줄이 있으면 그 줄을 채움
    const keep = (SYM.exec(L[empty]) || [L[empty].replace(/\s*$/, '') + ' '])[0];
    return { changes: [{ from: ix.from(empty), to: ix.to(empty), insert: keep + line }], line: empty };
  }
  const tok = model ? nextToken(model.tok) : (o.token || '');
  const full = (model ? model.pre : '') + (tok ? tok + ' ' : '') + line;
  if (s < 0) { const end = text.length; return { changes: [{ from: end, insert: (text.endsWith('\n') || !text ? '' : '\n') + full + '\n' }], line: L.length - (text.endsWith('\n') ? 1 : 0) }; }
  const blankBefore = last === s ? '\n' : '';   // 제목 바로 아래면 한 줄 띄움
  return { changes: [{ from: ix.to(last), insert: '\n' + blankBefore + full }], line: last + 1 + (blankBefore ? 1 : 0) };
}
// 질문 아래에 답변 달기(한 단계 들여써서)
export function addAnswer(text, qLine, body) {
  const ix = index(text), L = ix.L, m = parseMeeting(text);
  const q = m.items.find(x => x.kind === '질문' && x.line === qLine);
  body = String(body || '').replace(/\n/g, ' ').trim();
  if (!q || !body) return { changes: [] };
  const after = q.answers.length ? q.answers[q.answers.length - 1].line : q.line;
  const sy = SYM.exec(L[q.line]);
  const pre = (sy ? sy[1] : '') + '  ' + (sy ? subToken(sy[2]) + ' ' : '');
  return { changes: [{ from: ix.to(after), insert: '\n' + pre + `[답변] ${body}` }], line: after + 1 };
}
const subToken = (tok) => tok === '□' ? '○' : tok === '○' ? '-' : /^\d+[.)]$/.test(tok) ? '-' : /^[①-⑳]$/.test(tok) ? '-' : tok === '-' ? '·' : '-';

// 항목 글·담당·기한·종류 바꾸기 (줄 앞의 들여쓰기·기호는 그대로)
export function editItem(text, line, patch) {
  const ix = index(text), L = ix.L, l = L[line]; if (l == null) return { changes: [] };
  const tg = TAG.exec(l); if (!tg) return { changes: [] };
  const m = parseMeeting(text);
  const it = m.items.find(x => x.line === line) || m.items.flatMap(x => x.answers || []).find(a => a.line === line);
  if (!it) return { changes: [] };
  const isAns = !('kind' in it);
  const kind = isAns ? '답변' : (patch.kind || (it.kind === '할 일' ? (('done' in patch ? patch.done : it.done) ? '완료' : '할 일') : it.kind));
  const body = ('text' in patch ? String(patch.text).replace(/\n/g, ' ').trim() : it.text) + (it.inline && !('text' in patch && /→|->/.test(patch.text)) ? ` → ${it.inline}` : '');
  const who = 'who' in patch ? patch.who : it.who, due = 'due' in patch ? patch.due : it.due;
  const sy = SYM.exec(l), head = sy ? sy[0] : /^\s*/.exec(l)[0];
  return { changes: [{ from: ix.from(line), to: ix.to(line), insert: head + itemLine(kind, body, { who, due }) }], line };
}
// 항목 지우기(질문이면 딸린 답변까지)
export function removeItem(text, line) {
  const ix = index(text), m = parseMeeting(text);
  const it = m.items.find(x => x.line === line);
  let last = line;
  if (it && it.answers && it.answers.length) last = it.answers[it.answers.length - 1].line;
  if (last + 1 < ix.L.length) return { changes: [{ from: ix.from(line), to: ix.from(last + 1), insert: '' }] };
  return { changes: [{ from: Math.max(0, ix.from(line) - 1), to: ix.to(last), insert: '' }] };
}

// ---------- 안건 ----------
export function addAgenda(text, title, o = {}) {
  const ix = index(text), L = ix.L, m = parseMeeting(text);
  title = String(title || '').replace(/\n/g, ' ').trim();
  if (!title) return { changes: [] };
  const n = m.agendas.length, mark = CIRC[n] || `${n + 1}.`;
  const changes = [];
  if (m.agendaHead >= 0) {
    // 비어 있는 ‘① ’ 줄이 있으면 채움
    let blankLine = -1;
    for (let i = m.agendaHead + 1; i < L.length && !HEAD.test(L[i]); i++) if (/^\s*(?:[①-⑳]|\d+[.)])\s*$/.test(L[i])) { blankLine = i; break; }
    if (blankLine >= 0) changes.push({ from: ix.from(blankLine), to: ix.to(blankLine), insert: `${mark} ${title}` });
    else { const last = m.agendas.length ? m.agendas[m.agendas.length - 1].line : m.agendaHead; changes.push({ from: ix.to(last), insert: `\n${m.agendas.length ? '' : '\n'}${mark} ${title}` }); }
  }
  if (m.discussHead >= 0) {
    const lv = HEAD.exec(L[m.discussHead])[1].length + 1;
    let end = m.discussEnd; while (end > m.discussHead + 1 && !L[end - 1].trim()) end--;
    const tok = o.token ? o.token + ' ' : '';
    // 안건 칸이 하나도 없고 논의 내용에 이미 적은 것이 있으면 그대로 두고 새 칸만 뒤에 더함
    changes.push({ from: ix.to(end - 1), insert: `\n\n${'#'.repeat(lv)} ${mark} ${title}\n\n${tok}` });
  }
  if (!changes.length) changes.push({ from: text.length, insert: `${text.endsWith('\n') ? '' : '\n'}\n## 안건\n\n${mark} ${title}\n` });
  return { changes: changes.sort((a, b) => a.from - b.from) };
}
export function renameAgenda(text, i, title) {
  const ix = index(text), L = ix.L, m = parseMeeting(text), a = m.agendas[i];
  title = String(title || '').replace(/\n/g, ' ').trim();
  if (!a || !title) return { changes: [] };
  const changes = [{ from: ix.from(a.line), to: ix.to(a.line), insert: L[a.line].replace(a.text, () => title) }];
  const sec = m.sections.find(s => s.agenda === i);
  if (sec) changes.push({ from: ix.from(sec.head), to: ix.to(sec.head), insert: L[sec.head].replace(sec.title, () => title) });
  return { changes: changes.sort((x, y) => x.from - y.from) };
}

// 글에 바뀐 것 적용(시험·미리 계산용)
export function applyChanges(text, changes) {
  let out = text;
  for (const c of [...changes].sort((a, b) => b.from - a.from)) out = out.slice(0, c.from) + c.insert + out.slice(c.to ?? c.from);
  return out;
}
