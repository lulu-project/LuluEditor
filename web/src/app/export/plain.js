// 마크다운이 아닌 일반 텍스트 문서를 내보내기용 블록으로
// 한국 보고서 체계(Ⅰ. → 1. → 가. → 1) …, ○·-·· 기호, ※ 주석), 탭·세로줄·상자 문자 표를 인식한다.
import { isAsciiDiagram } from './model.js';

// ---------- 내용 자동 인식 ----------
export function detectKind(text) {
  const lines = text.split('\n');
  let md = 0, plain = 0;
  let fence = false;
  for (const l of lines) {
    if (/^\s{0,3}(```|~~~)/.test(l)) { md += 2; fence = !fence; continue; }
    if (fence) continue;
    if (/^#{1,6}\s+\S/.test(l)) md += 2;
    if (/^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(l)) md += 3;      // 표 구분 줄
    if (/\*\*[^*\n]+\*\*/.test(l)) md += 1;
    if (/\[[^\]\n]+\]\([^)\s]+\)/.test(l)) md += 2;
    if (/^\s*>\s/.test(l)) md += 1;
    if (/^\s*[-*+]\s+\S/.test(l)) md += 0.5;
    if (/^\s*([ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]|[IVX]{1,4})\.\s*\S/.test(l) || /^\s*제\s*\d+\s*[장절편부]/.test(l)) plain += 2;
    if (/^\s*[가-하]\.\s+\S/.test(l) || /^\s*[가-하1-9]\)\s+\S/.test(l) || /^\s*\([가-하1-9]\)\s*\S/.test(l)) plain += 1;
    if (/^\s*[○●◎■□▪◦·∙※①-⑳]\s*\S/.test(l)) plain += 1;
    if (/\t\S.*\t?/.test(l) && l.split('\t').length >= 2) plain += 0.5;
  }
  return md >= 3 && md >= plain ? 'markdown' : 'plain';
}

// ---------- 일반 문서 해석 ----------
const HEAD_CLASSES = [
  ['roman', /^\s*((?:[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]|[IVX]{1,4})\.)\s*(\S.*)$/],
  ['chapter', /^\s*(제\s*\d+\s*[장편부])\s*(\S.*)?$/],
  ['num', /^\s*(\d{1,2}\.)\s+(\S.*)$/],
  ['numnum', /^\s*(\d{1,2}\.\d{1,2}\.?)\s+(\S.*)$/],
  ['ga', /^\s*([가-하]\.)\s+(\S.*)$/]
];
const LIST_CLASSES = [
  ['p1', /^(\s*)(\d{1,2}\))\s*(\S.*)$/],
  ['pga', /^(\s*)([가-하]\))\s*(\S.*)$/],
  ['pp1', /^(\s*)(\(\d{1,2}\))\s*(\S.*)$/],
  ['ppga', /^(\s*)(\([가-하]\))\s*(\S.*)$/],
  ['circ', /^(\s*)([①-⑳])\s*(\S.*)$/],
  ['o', /^(\s*)([○●◎◦])\s*(\S.*)$/],
  ['sq', /^(\s*)([■□▪▫◆◇])\s*(\S.*)$/],
  ['dash', /^(\s*)([-–—])\s+(\S.*)$/],
  ['dot', /^(\s*)([·∙•ㆍ*])\s*(\S.*)$/]
];
// 제목으로 보기에 알맞은 길이·모양(문장으로 끝나면 목록으로)
const looksTitle = (t) => t.length <= 45 && !/[다요음함됨임]\.?\s*$/.test(t) && !/[.?!:;,]$/.test(t.trim());

const BOX_BORDER = /^[\s─━═┌┐└┘├┤┬┴┼╔╗╚╝╠╣╦╩╬╞╡╤╧╪┏┓┗┛┣┫┳┻╋+\-=|:]+$/;
const BOX_ROW = /^\s*[│┃║|].*[│┃║|]\s*$/;

function splitBoxRow(l) {
  const s = l.trim().replace(/^[│┃║|]/, '').replace(/[│┃║|]$/, '');
  return s.split(/[│┃║|]/).map(c => c.trim());
}

// 상자 문자로 그린 표 → 행 목록(null이면 표가 아님)
function parseBoxTable(lines) {
  const content = lines.filter(l => !BOX_BORDER.test(l) || BOX_ROW.test(l));
  if (content.length < 2 || !content.every(l => BOX_ROW.test(l))) return null;
  const cols = splitBoxRow(content[0]).length;
  if (cols < 2) return null;
  // 테두리 줄로 나뉜 덩어리
  const segs = [];
  let cur = [];
  for (const l of lines) {
    if (BOX_ROW.test(l)) { const cells = splitBoxRow(l); if (cells.length !== cols) return null; cur.push(cells); }
    else if (cur.length) { segs.push(cur); cur = []; }
  }
  if (cur.length) segs.push(cur);
  // 행마다 구분선이 있으면 덩어리 = 한 행(여러 줄 칸), 아니면 머리 덩어리 뒤로는 줄마다 한 행
  const merge = (seg) => seg[0].map((_, i) => seg.map(r => r[i]).filter(Boolean).join('\n'));
  const rowSeparated = segs.length >= 3;
  const rows = [];
  segs.forEach((seg, k) => { if (k === 0 || rowSeparated) rows.push(merge(seg)); else seg.forEach(r => rows.push(r)); });
  return rows.length >= 2 ? rows : null;
}

const run = (t) => [{ t }];

export function plainBlocks(text, { renderDiagram = null, lineRule = 'md' } = {}) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  // 문서에 실제로 쓰인 제목 체계 → 제목 단계(h1부터 차례로)
  const present = [];
  for (const l of lines) for (const [k, re] of HEAD_CLASSES) {
    const m = re.exec(l);
    if (m && (k === 'roman' || k === 'chapter' || looksTitle(m[2] || '')) && !present.includes(k)) present.push(k);
  }
  const order = ['roman', 'chapter', 'num', 'numnum', 'ga'].filter(k => present.includes(k));
  const headLevel = (k) => Math.min(6, order.indexOf(k) + 1);
  const listOrder = [];
  const out = [];
  const pending = []; // 이미지로 바꿀 글자 그림
  let para = null;
  const flush = () => { if (para) { out.push({ type: 'p', runs: run(para.join(lineRule === 'md' ? ' ' : '\n')) }); para = null; } };
  let blankRun = 0;

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!l.trim()) { flush(); if (lineRule === 'raw' && out.length) out.push({ type: 'blank' }); continue; }

    // 상자 문자 덩어리(표 또는 그림)
    if (BOX_BORDER.test(l) && /[─━═┌┏╔]/.test(l) || BOX_ROW.test(l) && /[│┃║]/.test(l)) {
      let j = i;
      while (j < lines.length && lines[j].trim() && (/[─━═│┃║┌┐└┘├┤┬┴┼╔╗╚╝╠╣╦╩╬┏┓┗┛]/.test(lines[j]))) j++;
      const chunk = lines.slice(i, j);
      if (chunk.length >= 2) {
        flush();
        const rows = parseBoxTable(chunk);
        if (rows) out.push({ type: 'table', align: [], header: rows[0].map(run), rows: rows.slice(1).map(r => r.map(run)) });
        else { const blk = { type: 'diagram', text: chunk.join('\n') }; out.push(blk); pending.push(blk); }
        i = j - 1; continue;
      }
    }
    // 탭으로 나눈 표
    if (l.includes('\t') && l.split('\t').filter(s => s.trim()).length >= 2) {
      let j = i;
      while (j < lines.length && lines[j].includes('\t') && lines[j].trim()) j++;
      if (j - i >= 2) {
        flush();
        const rows = lines.slice(i, j).map(x => x.split('\t').map(c => c.trim()));
        const cols = Math.max(...rows.map(r => r.length));
        const norm = rows.map(r => Array.from({ length: cols }, (_, k) => r[k] || ''));
        out.push({ type: 'table', align: [], header: norm[0].map(run), rows: norm.slice(1).map(r => r.map(run)) });
        i = j - 1; continue;
      }
    }
    // 세로줄(|)로 나눈 표
    if ((l.match(/\|/g) || []).length >= 2) {
      let j = i;
      while (j < lines.length && (lines[j].match(/\|/g) || []).length >= 2) j++;
      if (j - i >= 2) {
        flush();
        const rows = lines.slice(i, j).filter(x => !/^\s*\|?[\s:\-|]+\|?\s*$/.test(x)).map(x => x.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim()));
        const cols = Math.max(...rows.map(r => r.length));
        const norm = rows.map(r => Array.from({ length: cols }, (_, k) => r[k] || ''));
        out.push({ type: 'table', align: [], header: norm[0].map(run), rows: norm.slice(1).map(r => r.map(run)) });
        i = j - 1; continue;
      }
    }
    // 글자 그림(+---+ 등)
    if (/^\s*[+|].*[-=]{3,}.*[+|]\s*$/.test(l)) {
      let j = i;
      while (j < lines.length && lines[j].trim()) j++;
      const chunk = lines.slice(i, j).join('\n');
      if (isAsciiDiagram(chunk)) { flush(); const blk = { type: 'diagram', text: chunk }; out.push(blk); pending.push(blk); i = j - 1; continue; }
    }
    // 제목
    let done = false;
    for (const [k, re] of HEAD_CLASSES) {
      const m = re.exec(l);
      if (!m || !order.includes(k)) continue;
      const rest = (m[2] || '').trim();
      if (k === 'roman' || k === 'chapter' || looksTitle(rest)) {
        flush();
        out.push({ type: 'h', level: headLevel(k), runs: run(l.trim()) });
        done = true;
      }
      break;
    }
    if (done) continue;
    // 번호·기호 목록(기호는 글자 그대로 둠)
    for (const [k, re] of [...LIST_CLASSES, ['num', /^(\s*)(\d{1,2}\.)\s+(\S.*)$/], ['ga', /^(\s*)([가-하]\.)\s+(\S.*)$/]]) {
      const m = re.exec(l);
      if (!m) continue;
      flush();
      if (!listOrder.includes(k)) listOrder.push(k);
      const indent = m[1].replace(/\t/g, '    ').length;
      const level = Math.min(4, Math.max(listOrder.indexOf(k), Math.floor(indent / 2)));
      out.push({ type: 'li', marker: m[2], level, runs: run(m[3]) });
      done = true;
      break;
    }
    if (done) continue;
    // ※ 주석
    if (/^\s*※/.test(l)) { flush(); out.push({ type: 'p', runs: run(l.trim()), note: true }); continue; }
    // 목록 항목의 이어지는 줄(들여쓴 줄)
    const last = out[out.length - 1];
    if (!para && last && last.type === 'li' && /^\s{2,}\S/.test(l)) { last.runs[0].t += '\n' + l.trim(); continue; }
    (para = para || []).push(l.replace(/\s+$/, ''));
  }
  flush();
  return { blocks: out, pending };
}

// 그림으로 바꿀 덩어리를 실제 PNG로
export async function finishDiagrams(res, renderDiagram) {
  for (const b of res.pending) {
    let img = null;
    if (renderDiagram) img = await renderDiagram('ascii', b.text).catch(() => null);
    if (img) Object.assign(b, { type: 'img', ...img, alt: '그림' });
    else Object.assign(b, { type: 'code', text: b.text });
  }
  return res.blocks;
}

// 일반 문서의 제목 줄(목차용): [{level, text, line, pos}]
export function plainHeadings(text) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const present = [];
  for (const l of lines) for (const [k, re] of HEAD_CLASSES) { const m = re.exec(l); if (m && (k === 'roman' || k === 'chapter' || looksTitle(m[2] || '')) && !present.includes(k)) present.push(k); }
  const order = ['roman', 'chapter', 'num', 'numnum', 'ga'].filter(k => present.includes(k));
  const out = []; let pos = 0;
  lines.forEach((l, i) => {
    for (const [k, re] of HEAD_CLASSES) {
      const m = re.exec(l);
      if (!m || !order.includes(k)) continue;
      if (k === 'roman' || k === 'chapter' || looksTitle((m[2] || '').trim())) out.push({ level: order.indexOf(k) + 1, text: l.trim(), line: i + 1, pos });
      break;
    }
    pos += l.length + 1;
  });
  return out;
}
