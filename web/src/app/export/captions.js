// 표·그림 캡션: <표 1>·<그림 1> 자동 번호, 원문에 있던 캡션 줄은 제목으로 흡수, 본문의 "표 3" 같은 참조 번호도 새 번호로
// 원문의 캡션 줄: <표 1> 제목 / 표 1. 제목 / Table 1. Title / Tab. 1: Title (그림·Figure·Fig. 도 같음)
const TABLE_CAP = /^\s*[<〈]?\s*(?:표|Table|Tab\.?)\s*(\d+)?\s*[>〉]?\s*[.:．]?\s*(.*)$/i;
const FIG_CAP = /^\s*[<〈]?\s*(?:그림|Figure|Fig\.?)\s*(\d+)?\s*[>〉]?\s*[.:．]?\s*(.*)$/i;
// 캡션 글자 모양: ko → <표 1> 제목, en → Table 1. Title
const label = (kind, n, title, style) => style === 'en' ? `${kind === 'table' ? 'Table' : 'Figure'} ${n}.` + (title ? ' ' + title : '') : `<${kind === 'table' ? '표' : '그림'} ${n}>` + (title ? ' ' + title : '');
const textOf = (b) => (b && b.runs ? b.runs.map(r => r.t).join('') : '');
function capInfo(b, re) {
  if (!b || b.type !== 'p' || b.quote) return null;
  const t = textOf(b).trim();
  if (!t || t.length > 80) return null;
  const m = re.exec(t);
  if (!m) return null;
  // "표는 …"처럼 문장인 경우는 제외: 번호나 꺾쇠가 있어야 캡션으로 봄
  if (!m[1] && !/^[<〈]/.test(t)) return null;
  return { old: m[1] ? +m[1] : null, title: (m[2] || '').trim() };
}

// 숫자 읽기의 받침에 맞춰 조사 고치기(1 일, 2 이, 3 삼 …)
function josa(n, j) {
  const d = n % 10, bat = d === 0 || [1, 3, 6, 7, 8].includes(d), rieul = [1, 7, 8].includes(d);
  const pair = { 을: ['을', '를'], 를: ['을', '를'], 이: ['이', '가'], 가: ['이', '가'], 은: ['은', '는'], 는: ['은', '는'], 과: ['과', '와'], 와: ['과', '와'] }[j];
  if (pair) return bat ? pair[0] : pair[1];
  if (j === '으로' || j === '로') return bat && !rieul ? '으로' : '로';
  return j;
}

export function applyCaptions(blocks, { tablePos = 'above', figurePos = 'below', style = 'ko' } = {}) {
  const out = [];
  const used = new Set();
  const maps = { 표: new Map(), 그림: new Map() };
  let nt = 0, nf = 0;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (used.has(i)) continue;
    if (b.type === 'table') {
      let info = capInfo(blocks[i - 1], TABLE_CAP);
      if (info && out.length && out[out.length - 1] === blocks[i - 1]) out.pop();
      else if (!info) { info = capInfo(blocks[i + 1], TABLE_CAP); if (info) used.add(i + 1); }
      const n = ++nt;
      if (info && info.old != null) maps.표.set(info.old, n);
      const cap = { type: 'caption', kind: 'table', runs: [{ t: label('table', n, info && info.title, style), b: true }] };
      if (tablePos === 'above') out.push(cap, b); else out.push(b, cap);
    } else if (b.type === 'img') {
      let info = capInfo(blocks[i + 1], FIG_CAP);
      if (info) used.add(i + 1);
      else { info = capInfo(blocks[i - 1], FIG_CAP); if (info && out.length && out[out.length - 1] === blocks[i - 1]) out.pop(); else info = info && null; }
      const n = ++nf;
      if (info && info.old != null) maps.그림.set(info.old, n);
      const cap = { type: 'caption', kind: 'figure', runs: [{ t: label('figure', n, info && info.title, style), b: true }] };
      if (figurePos === 'above') out.push(cap, b); else out.push(b, cap);
    } else out.push(b);
  }
  // 본문 참조 번호 고치기(바뀐 번호만)
  const changed = [...maps.표, ...maps.그림].some(([o, n]) => o !== n);
  if (changed) {
    const fix = (runs) => runs && runs.forEach(r => { if (!r.t) return;
      r.t = r.t.replace(/(표|그림)(\s*)(\d+)(을|를|이|가|은|는|과|와|으로|로)?/g, (all, k, sp, num, j) => { const m = maps[k].get(+num); return m != null ? k + sp + m + (j ? josa(m, j) : '') : all; });
      r.t = r.t.replace(/\b(Table|Tab\.|Figure|Fig\.)(\s*)(\d+)/g, (all, k, sp, num) => { const m = maps[/^T/.test(k) ? '표' : '그림'].get(+num); return m != null ? k + sp + m : all; });
    });
    for (const b of out) {
      if (b.type === 'caption') continue;
      if (b.runs) fix(b.runs);
      if (b.type === 'table') { b.header.forEach(fix); b.rows.forEach(r => r.forEach(fix)); }
    }
  }
  return out;
}
