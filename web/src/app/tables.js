// 엑셀·구글 시트에서 복사한 칸(탭 구분) → 마크다운 표, 마크다운 표 칸 맞춤 정리
const wide = (c) => (c >= 0x1100 && c <= 0x115f) || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe30 && c <= 0xfe4f) || (c >= 0xff00 && c <= 0xff60) || (c >= 0xffe0 && c <= 0xffe6);
export const dispWidth = (s) => { let w = 0; for (const ch of s) w += wide(ch.codePointAt(0)) ? 2 : 1; return w; };

// 탭 구분 글(엑셀 형식: 칸 안 줄바꿈은 "…"로 감쌈) → 행 목록, 표가 아니면 null
export function parseTSV(text) {
  text = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  if (!text.includes('\t')) return null;
  const rows = [];
  let row = [], cell = '', i = 0, q = false;
  while (i < text.length) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i += 2; continue; } q = false; i++; continue; }
      cell += ch; i++; continue;
    }
    if (ch === '"' && cell === '') { q = true; i++; continue; }
    if (ch === '\t') { row.push(cell); cell = ''; i++; continue; }
    if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; continue; }
    cell += ch; i++;
  }
  row.push(cell); rows.push(row);
  const cols = Math.max(...rows.map(r => r.length));
  if (rows.length < 2 || cols < 2) return null;
  // 대부분의 행이 같은 칸 수여야 표로 봄
  const same = rows.filter(r => r.length === cols).length;
  if (same < rows.length * 0.6) return null;
  return rows.map(r => Array.from({ length: cols }, (_, k) => (r[k] || '').trim()));
}

const escCell = (s) => s.replace(/\|/g, '\\|').replace(/\n/g, '<br>');

function build(rows, align) {
  const cols = rows[0].length;
  const w = Array.from({ length: cols }, (_, k) => Math.max(3, ...rows.map(r => dispWidth(r[k] || ''))));
  const pad = (s, k) => {
    const n = w[k] - dispWidth(s);
    if (align[k] === 'right') return ' '.repeat(n) + s;
    if (align[k] === 'center') { const l = n >> 1; return ' '.repeat(l) + s + ' '.repeat(n - l); }
    return s + ' '.repeat(n);
  };
  const line = (r) => '| ' + r.map((c, k) => pad(c, k)).join(' | ') + ' |';
  const sep = '| ' + w.map((n, k) => align[k] === 'center' ? ':' + '-'.repeat(n - 2) + ':' : align[k] === 'right' ? '-'.repeat(n - 1) + ':' : '-'.repeat(n)).join(' | ') + ' |';
  return [line(rows[0]), sep, ...rows.slice(1).map(line)].join('\n');
}

export function rowsToMarkdown(rows) {
  return build(rows.map(r => r.map(escCell)), rows[0].map(() => 'left'));
}

// 표 한 줄을 칸으로(\| 는 글자로)
function splitRow(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const cells = []; let cur = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && s[i + 1] === '|') { cur += '\\|'; i++; continue; }
    if (s[i] === '|') { cells.push(cur.trim()); cur = ''; continue; }
    cur += s[i];
  }
  cells.push(cur.trim());
  return cells;
}
export const isTableLine = (l) => /^\s*\|.*\|\s*$/.test(l) || (/\|/.test(l) && /^\s*[^|]+\|[^|]+/.test(l) && false);
const SEP = /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/;

// 마크다운 표 덩어리(줄 목록) → 칸을 맞춘 표 글
export function formatMarkdownTable(lines) {
  const sepIdx = lines.findIndex(l => SEP.test(l));
  if (sepIdx !== 1) return null;
  const head = splitRow(lines[0]);
  const align = splitRow(lines[1]).map(c => /^:-+:$/.test(c) ? 'center' : /^-+:$/.test(c) ? 'right' : 'left');
  const body = lines.slice(2).map(splitRow);
  const cols = Math.max(head.length, ...body.map(r => r.length));
  const norm = (r) => Array.from({ length: cols }, (_, k) => r[k] || '');
  while (align.length < cols) align.push('left');
  return build([norm(head), ...body.map(norm)], align);
}
