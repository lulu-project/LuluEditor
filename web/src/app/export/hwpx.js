// 마크다운 블록 → HWPX(한글) 파일
// 바탕: 한글 기본 빈 문서. 글자·문단 모양과 표 테두리를 추가하고, 그림은 BinData에 넣는다.
import { SKELETON } from './skeleton.js';
import { figureMm } from './pipeline.js';
import { makeZip } from './zip.js';
import { columnRatios } from './model.js';

const MM = 7200 / 25.4;           // HWPUNIT per mm (1 inch = 7200)
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const b64 = (s) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

// 한글 기본 문서에 들어 있는 문단 스타일 목록 [{id, name, paraPr, charPr}]
let STYLES = null;
export function listStyles() {
  if (STYLES) return STYLES;
  const h = SKELETON.find(f => f[0] === 'Contents/header.xml')[2];
  STYLES = [...h.matchAll(/<hh:style id="(\d+)" type="PARA" name="([^"]+)" engName="[^"]*" paraPrIDRef="(\d+)" charPrIDRef="(\d+)"/g)]
    .map(m => ({ id: +m[1], name: m[2], paraPr: +m[3], charPr: +m[4] }));
  return STYLES;
}
// 마크다운 요소 → 한글 스타일 이름을 고르는 항목
export const STYLE_KINDS = [
  ['h1', '제목 1', '# 제목'], ['h2', '제목 2', '## 제목'], ['h3', '제목 3', '### 제목'], ['h4', '제목 4~6', '#### 제목'],
  ['p', '본문 문단', '일반 글'],
  ['li1', '목록 1단계', '- 항목'], ['li2', '목록 2단계', '␣- 항목 (한 칸 이상 들여씀)'], ['li3', '목록 3단계 이상', '␣␣- 항목 (더 들여씀)'],
  ['quote', '인용', '> 인용'], ['code', '코드 블록', '``` 코드'],
  ['table', '표 안 글자', '| 칸 | 칸 |'], ['caption', '표·그림 캡션', '<표 1>']
];
export const DEFAULT_BULLETS = ['•', '◦', '▪'];

export async function buildHwpx(blocks, { widthMm = 155, title = '', styleMap = {}, bullets = DEFAULT_BULLETS, tableBorder = 'all', useStyleShape = false, noOutlineNumber = true } = {}) {
  const files = new Map(SKELETON.map(([name, kind, data, store]) => [name, { name, data: kind === 'b64' ? b64(data) : data, store }]));
  let header = files.get('Contents/header.xml').data;
  let section = files.get('Contents/section0.xml').data;

  // ---------- 글자 모양(charPr) ----------
  const charBase = /<hh:charPr id="0"[\s\S]*?<\/hh:charPr>/.exec(header)[0];
  let charCount = +/<hh:charProperties itemCnt="(\d+)"/.exec(header)[1];
  const charMap = new Map();
  const newChars = [];
  function charPr({ size = 10, b = false, i = false, s = false, color = '#000000', font = 1, u = false, hl = null } = {}) {
    const key = [size, b, i, s, color, font, u, hl].join('|');
    if (charMap.has(key)) return charMap.get(key);
    const id = charCount++;
    let x = charBase.replace('id="0"', `id="${id}"`).replace('height="1000"', `height="${Math.round(size * 100)}"`).replace('textColor="#000000"', `textColor="${color}"`)
      .replace(/<hh:fontRef [^>]*\/>/, `<hh:fontRef hangul="${font}" latin="${font}" hanja="${font}" japanese="${font}" other="${font}" symbol="${font}" user="${font}"/>`);
    const flags = (i ? '<hh:italic/>' : '') + (b ? '<hh:bold/>' : '');
    x = x.replace(/(<hh:offset [^>]*\/>)/, `$1${flags}`);
    if (u) x = x.replace('<hh:underline type="NONE" shape="SOLID" color="#000000"/>', `<hh:underline type="BOTTOM" shape="SOLID" color="${color}"/>`);
    if (s) x = x.replace('<hh:strikeout shape="NONE" color="#000000"/>', '<hh:strikeout shape="SOLID" color="#000000"/>');
    if (hl) x = x.replace('shadeColor="none"', `shadeColor="${hl}"`);
    newChars.push(x);
    charMap.set(key, id);
    return id;
  }

  // ---------- 문단 모양(paraPr) ----------
  const paraBase = /<hh:paraPr id="0"[\s\S]*?<\/hh:paraPr>/.exec(header)[0];
  let paraCount = +/<hh:paraProperties itemCnt="(\d+)"/.exec(header)[1];
  const paraMap = new Map();
  const newParas = [];
  function paraPr({ align = 'JUSTIFY', left = 0, indent = 0, prev = 0, next = 0, line = 160, keepNext = false } = {}) {
    const key = [align, left, indent, prev, next, line, keepNext].join('|');
    if (paraMap.has(key)) return paraMap.get(key);
    const id = paraCount++;
    const margin = `<hh:margin><hc:intent value="${indent}" unit="HWPUNIT"/><hc:left value="${left}" unit="HWPUNIT"/><hc:right value="0" unit="HWPUNIT"/><hc:prev value="${prev}" unit="HWPUNIT"/><hc:next value="${next}" unit="HWPUNIT"/></hh:margin><hh:lineSpacing type="PERCENT" value="${line}" unit="HWPUNIT"/>`;
    const x = paraBase.replace('id="0"', `id="${id}"`).replace('horizontal="JUSTIFY"', `horizontal="${align}"`)
      .replace('keepWithNext="0"', `keepWithNext="${keepNext ? 1 : 0}"`)
      .replace(/<hh:margin>[\s\S]*?<\/hh:margin><hh:lineSpacing [^>]*\/>/g, margin);
    newParas.push(x);
    paraMap.set(key, id);
    return id;
  }

  // ---------- 스타일 지정 ----------
  const styles = listStyles();
  const byName = new Map(styles.map(x => [x.name, x]));
  const NORMAL = styles[0];
  const sty = (kind) => byName.get(styleMap[kind]) || NORMAL;          // (스타일 모양 모드용)
  // 이름으로 지정한 스타일: 한글 기본 문서에 없으면 새로 만들고, 있으면 정의를 루루 모양으로 바꿈
  let styleCount = +/<hh:styles itemCnt="(\d+)"/.exec(header)[1];
  const named = new Map();   // 이름 → { id, isNew, para, char }
  function S(kind, para, char) {
    const name = String(styleMap[kind] || '').trim();
    if (!name || name === '바탕글') return 0;
    let e = named.get(name);
    if (!e) {
      const old = byName.get(name);
      e = old ? { id: old.id, isNew: false, para, char } : { id: styleCount++, isNew: true, para, char };
      named.set(name, e);
    }
    return e.id;
  }
  const bulletOf = (lv) => (bullets && bullets.length ? bullets[Math.min(lv, bullets.length - 1)] : DEFAULT_BULLETS[Math.min(lv, 2)]) || '•';
  const liKind = (lv) => 'li' + Math.min(3, lv + 1);
  // 스타일 모양을 그대로 쓸 때: 스타일의 글자 모양에 굵게·기울임 등만 더한 복제본
  const charVar = new Map();
  function charFrom(baseId, { b = false, i = false, s: st = false, u = false, color = null } = {}) {
    if (!b && !i && !st && !u && !color) return baseId;
    const key = [baseId, b, i, st, u, color].join('|');
    if (charVar.has(key)) return charVar.get(key);
    const src = new RegExp(`<hh:charPr id="${baseId}"[\\s\\S]*?<\\/hh:charPr>`).exec(header)[0];
    const id = charCount++;
    let x = src.replace(`id="${baseId}"`, `id="${id}"`);
    if (color) x = x.replace(/textColor="[^"]*"/, `textColor="${color}"`);
    const flags = (i && !/<hh:italic\/>/.test(x) ? '<hh:italic/>' : '') + (b && !/<hh:bold\/>/.test(x) ? '<hh:bold/>' : '');
    if (flags) x = x.replace(/(<hh:offset [^>]*\/>)/, `$1${flags}`);
    if (u) x = x.replace(/<hh:underline type="NONE"/, '<hh:underline type="BOTTOM"');
    if (st) x = x.replace(/<hh:strikeout shape="NONE"/, '<hh:strikeout shape="SOLID"');
    newChars.push(x); charVar.set(key, id);
    return id;
  }
  // 스타일의 문단 모양: 개요 자동 번호를 끄거나 정렬만 바꾼 복제본
  const paraVar = new Map();
  function paraFrom(baseId, { align = null } = {}) {
    const src = new RegExp(`<hh:paraPr id="${baseId}"[\\s\\S]*?<\\/hh:paraPr>`).exec(header)[0];
    const outline = /<hh:heading type="(OUTLINE|NUMBER|BULLET)"/.test(src);
    const kill = noOutlineNumber && outline;
    if (!kill && !align) return baseId;
    const key = [baseId, kill, align].join('|');
    if (paraVar.has(key)) return paraVar.get(key);
    const id = paraCount++;
    let x = src.replace(`id="${baseId}"`, `id="${id}"`);
    if (kill) x = x.replace(/<hh:heading type="(OUTLINE|NUMBER|BULLET)"/, '<hh:heading type="NONE"');
    if (align) x = x.replace(/horizontal="[A-Z_]+"/, `horizontal="${align}"`);
    newParas.push(x); paraVar.set(key, id);
    return id;
  }
  // 스타일 모양 모드에서 글자 조각 → 스타일 글자 모양 기준
  const runsStyle = (runs, st, extra = {}) => {
    const parts = [];
    for (const r of runs) {
      if (!r.t) continue;
      const id = charFrom(st.charPr, { b: extra.b || r.b, i: r.i, s: r.s, u: !!r.link, color: r.link ? '#1155CC' : null });
      parts.push(`<hp:run charPrIDRef="${id}"><hp:t>${String(r.t).split('\n').map(esc).join('<hp:lineBreak/>')}</hp:t></hp:run>`);
    }
    if (!parts.length) parts.push(`<hp:run charPrIDRef="${st.charPr}"/>`);
    return parts.join('');
  };

  // ---------- 표 테두리(borderFill): 항상 실선 ----------
  let bfCount = +/<hh:borderFills itemCnt="(\d+)"/.exec(header)[1];
  const cellBf = ++bfCount;
  const headBf = ++bfCount;
  // 표 테두리: all = 전체 실선, horizontal = 가로선만, none = 선 없음 (선은 항상 가장 얇은 검은 실선 0.1mm)
  const showV = tableBorder === 'all', showH = tableBorder === 'all' || tableBorder === 'horizontal';
  const line = (side, on) => on ? `<hh:${side} type="SOLID" width="0.1 mm" color="#000000"/>` : `<hh:${side} type="NONE" width="0.1 mm" color="#000000"/>`;
  const bfXml = (id, fill) => `<hh:borderFill id="${id}" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0"><hh:slash type="NONE" Crooked="0" isCounter="0"/><hh:backSlash type="NONE" Crooked="0" isCounter="0"/>${line('leftBorder', showV)}${line('rightBorder', showV)}${line('topBorder', showH)}${line('bottomBorder', showH)}<hh:diagonal type="NONE" width="0.1 mm" color="#000000"/>${fill ? `<hc:fillBrush><hc:winBrush faceColor="${fill}" hatchColor="#999999" alpha="0"/></hc:fillBrush>` : ''}</hh:borderFill>`;

  // ---------- 본문 ----------
  const W = Math.round(widthMm * MM);
  let pid = 1, oid = 100;
  function makePic(png, w, hgt, alt) {
    binNo++;
    const binId = 'BIN' + String(binNo).padStart(4, '0');
    bins.push({ binId, data: png });
    const id = oid++;
    const b = { alt };
    return `<hp:pic textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" reverse="0" id="${id}" zOrder="0" numberingType="PICTURE" lock="0" dropcapstyle="None" href="" groupLevel="0" instid="${id}"><hp:offset x="0" y="0"/><hp:orgSz width="${w}" height="${hgt}"/><hp:curSz width="${w}" height="${hgt}"/><hp:flip horizontal="0" vertical="0"/><hp:rotationInfo angle="0" centerX="${w >> 1}" centerY="${hgt >> 1}" rotateimage="1"/><hp:renderingInfo><hc:transMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/><hc:scaMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/><hc:rotMatrix e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/></hp:renderingInfo><hp:imgRect><hc:pt0 x="0" y="0"/><hc:pt1 x="${w}" y="0"/><hc:pt2 x="${w}" y="${hgt}"/><hc:pt3 x="0" y="${hgt}"/></hp:imgRect><hp:imgClip left="0" right="${w}" top="0" bottom="${hgt}"/><hp:inMargin left="0" right="0" top="0" bottom="0"/><hp:imgDim dimwidth="${w}" dimheight="${hgt}"/><hc:img binaryItemIDRef="${binId}" bright="0" contrast="0" effect="REAL_PIC" alpha="0"/><hp:effects/><hp:sz width="${w}" height="${hgt}" widthRelTo="ABSOLUTE" heightRelTo="ABSOLUTE" protect="0"/><hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/><hp:outMargin left="0" right="0" top="0" bottom="0"/><hp:shapeComment>${esc(b.alt || '그림')}</hp:shapeComment></hp:pic>`;
  }
  const runsXml = (runs, base) => {
    const parts = [];
    for (const r of runs) {
      if (r.mathImg) { const m = r.mathImg; const w = Math.round(m.wPx * 1.05 * 75), hgt = Math.round(m.hPx * 1.05 * 75); parts.push(`<hp:run charPrIDRef="${charPr(base)}">${makePic(m.png, w, hgt, m.tex)}</hp:run>`); continue; }
      if (!r.t) continue;
      const id = charPr({ ...base, b: base.b || r.b, i: r.i, s: r.s, font: r.code ? 0 : base.font, color: r.color || (r.link ? '#1155CC' : base.color), u: !!r.link || !!r.u, hl: r.hl || null });
      const segs = String(r.t).split('\n');
      const inner = segs.map(esc).join('<hp:lineBreak/>');
      parts.push(`<hp:run charPrIDRef="${id}"><hp:t>${inner}</hp:t></hp:run>`);
    }
    if (!parts.length) parts.push(`<hp:run charPrIDRef="${charPr(base)}"/>`);
    return parts.join('');
  };
  const p = (para, style, inner) => `<hp:p id="${pid++}" paraPrIDRef="${para}" styleIDRef="${style}" pageBreak="0" columnBreak="0" merged="0">${inner}</hp:p>`;

  const BODY = { size: 10, font: 1 };
  const H = { 1: 16, 2: 14, 3: 12, 4: 11, 5: 10.5, 6: 10 };
  const out = [];
  let binNo = 0;
  const bins = [];

  for (const b of blocks) {
    const hk = (lv) => 'h' + Math.min(4, lv);
    if (useStyleShape && b.type !== 'table' && b.type !== 'img') {
      // 한글 스타일 모양 그대로: 문단·글자 모양은 스타일 것을 쓰고 굵게·기울임만 더함
      const kind = b.type === 'h' ? hk(b.level) : b.type === 'p' ? (b.quote ? 'quote' : 'p') : b.type === 'li' ? 'li' : b.type === 'code' ? 'code' : b.type === 'caption' ? 'caption' : 'p';
      const st = sty(kind);
      const para = paraFrom(st.paraPr, b.type === 'caption' || b.type === 'hr' ? { align: 'CENTER' } : {});
      if (b.type === 'code') b.text.split('\n').forEach(ln => out.push(p(para, st.id, runsStyle([{ t: ln || ' ' }], st))));
      else if (b.type === 'hr') out.push(p(para, st.id, runsStyle([{ t: '─'.repeat(30) }], st)));
      else if (b.type === 'li') {
        const marker = b.marker ? b.marker + ' ' : b.ordered ? `${b.num}. ` : ['• ', '◦ ', '▪ ', '- '][b.level % 4];
        out.push(p(para, st.id, runsStyle([{ t: '  '.repeat(b.level) + marker }, ...b.runs], st)));
      } else out.push(p(para, st.id, runsStyle(b.runs, st, { b: b.type === 'caption' })));
      continue;
    }
    if (b.type === 'h') {
      const base = { size: H[b.level] || 10, b: true, font: 0 };
      const pp = paraPr({ align: 'LEFT', prev: out.length ? (b.level <= 2 ? 800 : 600) : 0, next: 200, keepNext: true });
      out.push(p(pp, S(hk(b.level), pp, charPr(base)), runsXml(b.runs, base)));
    } else if (b.type === 'p') {
      const base = { ...BODY, color: b.quote ? '#444444' : '#000000' };
      const pp = paraPr({ left: b.quote ? 2000 : 0, next: 200 });
      out.push(p(pp, S(b.quote ? 'quote' : 'p', pp, charPr(base)), runsXml(b.runs, base)));
    } else if (b.type === 'li') {
      const marker = b.marker ? b.marker + ' ' : b.ordered ? `${b.num}. ` : bulletOf(b.level) + ' ';
      const left = 1200 + b.level * 1600 + (b.quote ? 2000 : 0);
      const pp = paraPr({ align: 'LEFT', left, indent: -1200, next: 0 });
      out.push(p(pp, S(liKind(b.level), pp, charPr(BODY)), runsXml([{ t: marker }, ...b.runs], BODY)));
    } else if (b.type === 'code') {
      const lines = b.text.split('\n');
      const base = { size: 9.5, font: 0, color: '#333333' };
      lines.forEach((ln, k) => { const pp = paraPr({ align: 'LEFT', left: 800, line: 130, next: k === lines.length - 1 ? 200 : 0 }); out.push(p(pp, S('code', pp, charPr(base)), runsXml([{ t: ln || ' ' }], base))); });
    } else if (b.type === 'caption') {
      const base = { size: 10, font: 0, b: true };
      const pp = paraPr({ align: 'CENTER', prev: b.kind === 'table' ? 200 : 0, next: b.kind === 'table' ? 100 : 200, keepNext: b.kind === 'table' });
      out.push(p(pp, S('caption', pp, charPr(base)), runsXml(b.runs, base)));
    } else if (b.type === 'blank') {
      const pp = paraPr({ next: 0 });
      out.push(p(pp, S('p', pp, charPr(BODY)), `<hp:run charPrIDRef="${charPr(BODY)}"/>`));
    } else if (b.type === 'hr') {
      const pp = paraPr({ align: 'CENTER', next: 200 });
      out.push(p(pp, S('p', pp, charPr(BODY)), runsXml([{ t: '─'.repeat(30) }], { size: 10, font: 0, color: '#999999' })));
    } else if (b.type === 'table') {
      const cols = b.header.length;
      const ratios = columnRatios(b.header, b.rows);
      const widths = ratios.map(r => Math.floor(W * r));
      widths[cols - 1] += W - widths.reduce((a, x) => a + x, 0);
      const rows = [b.header, ...b.rows];
      const rowH = 1700;
      let trs = '';
      rows.forEach((row, ri) => {
        let tcs = '';
        for (let ci = 0; ci < cols; ci++) {
          const cell = row[ci] || [];
          const al = (b.align && b.align[ci]) === 'center' ? 'CENTER' : (b.align && b.align[ci]) === 'right' ? 'RIGHT' : (ri === 0 ? 'CENTER' : 'LEFT');
          const tst = sty('table');
          const cbase = { size: 9.5, font: 1, b: ri === 0 };
          const cpp = useStyleShape ? 0 : paraPr({ align: al, line: 130 });
          const cp = useStyleShape
            ? `<hp:p paraPrIDRef="${paraFrom(tst.paraPr, { align: al })}" styleIDRef="${tst.id}" pageBreak="0" columnBreak="0" merged="0" id="${pid++}">${runsStyle(cell, tst, { b: ri === 0 })}</hp:p>`
            : `<hp:p paraPrIDRef="${cpp}" styleIDRef="${S('table', paraPr({ align: 'LEFT', line: 130 }), charPr({ size: 9.5, font: 1 }))}" pageBreak="0" columnBreak="0" merged="0" id="${pid++}">${runsXml(cell, cbase)}</hp:p>`;
          tcs += `<hp:tc name="" header="${ri === 0 ? 1 : 0}" hasMargin="0" protect="0" editable="0" dirty="1" borderFillIDRef="${ri === 0 ? headBf : cellBf}"><hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">${cp}</hp:subList><hp:cellAddr colAddr="${ci}" rowAddr="${ri}"/><hp:cellSpan colSpan="1" rowSpan="1"/><hp:cellSz width="${widths[ci]}" height="${rowH}"/><hp:cellMargin left="510" right="510" top="141" bottom="141"/></hp:tc>`;
        }
        trs += `<hp:tr>${tcs}</hp:tr>`;
      });
      const id = oid++;
      const tbl = `<hp:tbl id="${id}" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="1" rowCnt="${rows.length}" colCnt="${cols}" cellSpacing="0" borderFillIDRef="${cellBf}" noAdjust="0"><hp:sz width="${W}" widthRelTo="ABSOLUTE" height="${rowH * rows.length}" heightRelTo="ABSOLUTE" protect="0"/><hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/><hp:outMargin left="0" right="0" top="0" bottom="0"/><hp:inMargin left="510" right="510" top="141" bottom="141"/>${trs}</hp:tbl>`;
      out.push(p(paraPr({ align: 'LEFT', next: 200 }), 0, `<hp:run charPrIDRef="${charPr(BODY)}">${tbl}</hp:run>`));
    } else if (b.type === 'img') {
      const fm = figureMm(b, W / 283.465), w = b.math ? Math.min(W, Math.round(b.mathW * 1.15 * 75)) : Math.round(fm.wmm * 283.465), hgt = Math.round(w * (b.h / b.w));
      const pic = makePic(b.png, w, hgt, b.alt);
      out.push(p(paraPr({ align: 'CENTER', next: 200 }), 0, `<hp:run charPrIDRef="${charPr(BODY)}">${pic}</hp:run>`));
    }
  }

  // ---------- 쪽 여백: 본문 폭 = 표·그림 폭 ----------
  const pageW = +/<hp:pagePr [^>]*width="(\d+)"/.exec(section)[1];
  const side = Math.max(2835, Math.round((pageW - W) / 2));
  section = section.replace(/(<hp:margin [^>]*?)left="\d+" right="\d+"/, `$1left="${side}" right="${side}"`);
  // 첫 내용은 구역 설정이 든 첫 문단에 합침(맨 위에 빈 줄이 생기지 않게), 나머지는 뒤에 붙임
  if (out.length) {
    const m = /^<hp:p [^>]*paraPrIDRef="(\d+)" styleIDRef="(\d+)"[^>]*>([\s\S]*)<\/hp:p>$/.exec(out[0]);
    if (m) {
      const [, ppr, sty, inner] = m;
      section = section.replace(/(<hp:p id="0" )paraPrIDRef="\d+" styleIDRef="\d+"/, `$1paraPrIDRef="${ppr}" styleIDRef="${sty}"`)
        .replace(/<hp:run charPrIDRef="\d+"><hp:t\/><\/hp:run>/, inner)
        .replace(/<hp:linesegarray>[\s\S]*?<\/hp:linesegarray>/, '');
      out.shift();
    }
  }
  section = section.replace('</hs:sec>', out.join('') + '</hs:sec>');

  // ---------- 이름으로 지정한 스타일 정의 ----------
  const escA = (v) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  const added = [];
  for (const [name, e] of named) {
    if (e.isNew) added.push(`<hh:style id="${e.id}" type="PARA" name="${escA(name)}" engName="" paraPrIDRef="${e.para}" charPrIDRef="${e.char}" nextStyleIDRef="${e.id}" langID="1042" lockForm="0"/>`);
    else header = header.replace(new RegExp(`(<hh:style id="${e.id}" type="PARA" name="[^"]*" engName="[^"]*") paraPrIDRef="\\d+" charPrIDRef="\\d+"`), `$1 paraPrIDRef="${e.para}" charPrIDRef="${e.char}"`);
  }
  if (added.length) header = header.replace(/<hh:styles itemCnt="\d+">/, `<hh:styles itemCnt="${styleCount}">`).replace('</hh:styles>', added.join('') + '</hh:styles>');

  // ---------- header 갱신 ----------
  header = header.replace(/<hh:charProperties itemCnt="\d+">/, `<hh:charProperties itemCnt="${charCount}">`).replace('</hh:charProperties>', newChars.join('') + '</hh:charProperties>');
  header = header.replace(/<hh:paraProperties itemCnt="\d+">/, `<hh:paraProperties itemCnt="${paraCount}">`).replace('</hh:paraProperties>', newParas.join('') + '</hh:paraProperties>');
  header = header.replace(/<hh:borderFills itemCnt="\d+">/, `<hh:borderFills itemCnt="${bfCount}">`).replace('</hh:borderFills>', bfXml(cellBf) + bfXml(headBf, '#F2F2F2') + '</hh:borderFills>');
  if (bins.length) {
    const list = `<hh:binDataList itemCnt="${bins.length}">${bins.map((x, k) => `<hh:binItem id="${k}" Type="Embedding" BinData="${x.binId}.png" Format="png"/>`).join('')}</hh:binDataList>`;
    header = header.replace('</hh:refList>', list + '</hh:refList>');
  }
  files.get('Contents/header.xml').data = header;
  files.get('Contents/section0.xml').data = section;

  // content.hpf: 제목·그림 목록
  let hpf = files.get('Contents/content.hpf').data;
  if (title) hpf = hpf.replace('<opf:title/>', `<opf:title>${esc(title)}</opf:title>`);
  const nowIso = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  hpf = hpf.replace(/(name="CreatedDate" content="text">)[^<]*/, `$1${nowIso}`).replace(/(name="ModifiedDate" content="text">)[^<]*/, `$1${nowIso}`);
  if (bins.length) hpf = hpf.replace('</opf:manifest>', bins.map(x => `<opf:item id="${x.binId}" href="BinData/${x.binId}.png" media-type="image/png" isEmbeded="1"/>`).join('') + '</opf:manifest>');
  files.get('Contents/content.hpf').data = hpf;

  // 미리보기 글자
  const prv = blocks.map(b => b.runs ? b.runs.map(r => r.t).join('') : b.type === 'code' ? b.text : '').filter(Boolean).join('\r\n').slice(0, 1000);
  files.get('Preview/PrvText.txt').data = prv;

  const entries = [...files.values()].map(f => ({ name: f.name, data: f.data, store: f.store }));
  for (const x of bins) entries.push({ name: `BinData/${x.binId}.png`, data: x.data, store: false });
  return makeZip(entries);
}
