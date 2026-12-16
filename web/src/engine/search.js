// 루루에디터 검색·치환 엔진
// 편집기 내부 텍스트는 줄바꿈이 항상 "\n" 하나로 통일되어 있다(파일의 LF/CRLF/CR은 저장 시 복원).
// 따라서 모든 모드에서 줄바꿈은 논리적 줄바꿈 "\n"으로 찾는다.

export const MODES = { NORMAL: 'normal', EXTENDED: 'extended', REGEX: 'regex' };

const WORD_CHAR = '[\\p{L}\\p{N}_]';

export function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

// 입력창에서 붙여넣은 실제 줄바꿈(\r\n, \r)을 \n으로 통일
export function normalizeNewlines(s) {
  return s.replace(/\r\n?/g, '\n');
}

// 확장 문자 해석: \n \r \r\n \t \\  (그 외 역슬래시는 그대로 둠)
export function parseExtended(s) {
  s = normalizeNewlines(s);
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c !== '\\' || i === s.length - 1) { out += c; continue; }
    const n = s[i + 1];
    if (n === 'r' && s[i + 2] === '\\' && s[i + 3] === 'n') { out += '\n'; i += 3; continue; }
    if (n === 'n' || n === 'r') { out += '\n'; i++; continue; }
    if (n === 't') { out += '\t'; i++; continue; }
    if (n === '\\') { out += '\\'; i++; continue; }
    out += c; // 알 수 없는 이스케이프는 문자 그대로
  }
  return out;
}

// 정규표현식 안의 \r 계열을 편집기 내부 줄바꿈(\n)에 맞게 바꾼다.
//  \r\n → \n,  \r? / \r* → (삭제),  그 외 \r → \n
export function adaptRegexLinebreaks(p) {
  p = normalizeNewlines(p); // 입력창에 실제 줄바꿈을 넣은 경우
  let out = '';
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === '\\' && i + 1 < p.length) {
      const n = p[i + 1];
      if (n === 'r') {
        if (p[i + 2] === '\\' && p[i + 3] === 'n') { out += '\\n'; i += 3; continue; }
        if (p[i + 2] === '?' || p[i + 2] === '*') { i += 2; continue; }
        out += '\\n'; i++; continue;
      }
      out += c + n; i++; continue;
    }
    out += c;
  }
  return out;
}

// 검색 조건으로 RegExp를 만든다. 오류 시 {error}
export function buildMatcher(query, opts = {}) {
  const mode = opts.mode || MODES.NORMAL;
  if (query == null || query === '') return { error: null, empty: true };
  let src;
  if (mode === MODES.REGEX) src = adaptRegexLinebreaks(query);
  else if (mode === MODES.EXTENDED) src = escapeRegExp(parseExtended(query));
  else src = escapeRegExp(normalizeNewlines(query));

  const base = 'g' + (opts.caseSensitive ? '' : 'i') + (mode === MODES.REGEX ? 'm' : '');
  const tries = [];
  if (opts.wholeWord) {
    tries.push([`(?<!${WORD_CHAR})(?:${src})(?!${WORD_CHAR})`, base + 'u']);
    tries.push([`\\b(?:${src})\\b`, base]);
  } else {
    tries.push([src, base + 'u']);
    tries.push([src, base]);
  }
  let firstErr = null;
  for (const [s, f] of tries) {
    try { return { re: new RegExp(s, f), mode }; }
    catch (e) { if (!firstErr) firstErr = e; }
  }
  return { error: humanRegexError(firstErr) };
}

function humanRegexError(e) {
  const m = String(e && e.message || e);
  if (/Unterminated group|Unmatched/.test(m)) return '괄호 짝이 맞지 않습니다';
  if (/Nothing to repeat/.test(m)) return '반복 기호(* + ? {})  앞에 대상이 없습니다';
  if (/Unterminated character class/.test(m)) return '[ ] 짝이 맞지 않습니다';
  if (/Invalid escape/.test(m)) return '잘못된 역슬래시 표현이 있습니다';
  return '정규표현식 오류: ' + m.replace(/^Invalid regular expression: /, '');
}

// text 안에서 [from, to) 범위의 일치 항목을 모두 찾는다.
// 반환: [{from, to, m}]  (m = exec 결과, 치환 시 그룹 참조용)
export function findAll(text, re, from = 0, to = text.length, limit = 200000) {
  const out = [];
  re.lastIndex = from;
  let m;
  while ((m = re.exec(text)) !== null) {
    const s = m.index, e = s + m[0].length;
    if (s > to || e > to) break;
    out.push({ from: s, to: e, m });
    if (out.length >= limit) break;
    if (e === s) {
      // 빈 일치: 다음 위치로 한 칸(서로게이트 쌍이면 두 칸) 이동
      const code = text.charCodeAt(e);
      re.lastIndex = e + (code >= 0xd800 && code <= 0xdbff ? 2 : 1);
      if (re.lastIndex > text.length) break;
    }
  }
  return out;
}

// pos 이후(포함) 첫 일치. wrap=true면 처음부터 다시
export function findNext(text, re, pos, { wrap = true, from = 0, to = text.length } = {}) {
  re.lastIndex = Math.max(pos, from);
  let m = re.exec(text);
  if (m && m.index === pos && m[0].length === 0 && pos < to) { re.lastIndex = pos + 1; m = re.exec(text); }
  if (m && m.index + m[0].length <= to) return { from: m.index, to: m.index + m[0].length, m, wrapped: false };
  if (!wrap) return null;
  re.lastIndex = from;
  m = re.exec(text);
  if (m && m.index + m[0].length <= to) return { from: m.index, to: m.index + m[0].length, m, wrapped: true };
  return null;
}

// pos 앞에서 시작하는 마지막 일치
export function findPrev(text, re, pos, { wrap = true, from = 0, to = text.length } = {}) {
  const all = findAll(text, re, from, to);
  if (!all.length) return null;
  let best = null;
  for (const r of all) { if (r.from < pos) best = r; else break; }
  if (best) return { ...best, wrapped: false };
  if (!wrap) return null;
  return { ...all[all.length - 1], wrapped: true };
}

// 치환 문자열 해석
//  일반 모드: 그대로(여러 줄 가능)
//  확장 모드: \n \t \\ 해석
//  정규식 모드: $1..$99, $&, $0, $<이름>, ${이름}, $$, \1..\9, \n \t \\
export function compileReplacement(repl, mode) {
  repl = normalizeNewlines(repl || '');
  if (mode === MODES.NORMAL) return () => repl;
  if (mode === MODES.EXTENDED) { const r = parseExtended(repl); return () => r; }
  // 정규식 모드 토큰화
  const parts = [];
  let lit = '';
  const pushLit = () => { if (lit) { parts.push(lit); lit = ''; } };
  for (let i = 0; i < repl.length; i++) {
    const c = repl[i];
    if (c === '\\' && i + 1 < repl.length) {
      const n = repl[i + 1];
      if (n === 'n' || n === 'r') { lit += '\n'; if (n === 'r' && repl[i + 2] === '\\' && repl[i + 3] === 'n') i += 2; i++; continue; }
      if (n === 't') { lit += '\t'; i++; continue; }
      if (n === '\\') { lit += '\\'; i++; continue; }
      if (/[0-9]/.test(n)) { pushLit(); parts.push({ g: +n }); i++; continue; }
      lit += c; continue;
    }
    if (c === '$' && i + 1 < repl.length) {
      const n = repl[i + 1];
      if (n === '$') { lit += '$'; i++; continue; }
      if (n === '&') { pushLit(); parts.push({ g: 0 }); i++; continue; }
      if (/[0-9]/.test(n)) {
        pushLit();
        const two = repl.slice(i + 1, i + 3);
        if (/^[0-9]{2}$/.test(two)) { parts.push({ g2: +two, g1: +n }); i += 2; }
        else { parts.push({ g: +n }); i++; }
        continue;
      }
      if (n === '<' || n === '{') {
        const close = n === '<' ? '>' : '}';
        const end = repl.indexOf(close, i + 2);
        if (end > 0) { pushLit(); parts.push({ name: repl.slice(i + 2, end) }); i = end; continue; }
      }
    }
    lit += c;
  }
  pushLit();
  return (m) => {
    let s = '';
    for (const p of parts) {
      if (typeof p === 'string') s += p;
      else if (p.name != null) s += (m.groups && m.groups[p.name]) || '';
      else if (p.g2 != null) {
        if (p.g2 < m.length) s += m[p.g2] || '';
        else s += (m[p.g1] || '') + String(p.g2 % 10);
      } else s += m[p.g] || '';
    }
    return s;
  };
}

// 범위 안의 모든 치환 변경 목록을 만든다
export function planReplaceAll(text, re, repl, mode, from = 0, to = text.length) {
  const fn = compileReplacement(repl, mode);
  const hits = findAll(text, re, from, to);
  return hits.map(h => ({ from: h.from, to: h.to, insert: fn(h.m), before: h.m[0] }));
}

// 변경 목록을 문자열에 적용(테스트·폴더 치환용)
export function applyChanges(text, changes) {
  let out = '', pos = 0;
  for (const c of changes) { out += text.slice(pos, c.from) + c.insert; pos = c.to; }
  return out + text.slice(pos);
}

// 줄 번호(1부터)와 줄 텍스트를 빠르게 얻기 위한 색인
export function lineIndex(text) {
  const starts = [0];
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  return {
    starts,
    lineAt(pos) {
      let lo = 0, hi = starts.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= pos) lo = mid; else hi = mid - 1; }
      const from = starts[lo];
      const nl = text.indexOf('\n', from);
      return { number: lo + 1, from, to: nl === -1 ? text.length : nl };
    }
  };
}

// 검색 결과 목록용 항목(파일 내)
export function resultRows(text, hits, max = 5000) {
  const idx = lineIndex(text);
  const rows = [];
  for (const h of hits.slice(0, max)) {
    const ln = idx.lineAt(h.from);
    const endLine = idx.lineAt(h.to);
    const lineText = text.slice(ln.from, ln.to);
    rows.push({
      from: h.from, to: h.to, line: ln.number, col: h.from - ln.from + 1,
      text: lineText,
      hlFrom: h.from - ln.from,
      hlTo: Math.min(h.to, ln.to) - ln.from,
      multiline: endLine.number !== ln.number,
      lines: endLine.number - ln.number + 1
    });
  }
  return rows;
}
