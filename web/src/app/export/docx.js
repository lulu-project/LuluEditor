import { unzipSync, strFromU8 } from 'fflate';
import { figureMm } from './pipeline.js';
// 마크다운 블록 → DOCX(워드) 파일 — A4, 본문 폭 = 표·그림 폭
import {
  Document, Packer, Paragraph, TextRun, HeadingLevel, Table, TableRow, TableCell, WidthType, BorderStyle,
  ImageRun, ExternalHyperlink, AlignmentType, LevelFormat, ShadingType, LineRuleType
} from 'docx';
import { columnRatios } from './model.js';

const twip = (mm) => Math.round(mm / 25.4 * 1440);
const FONT = { ascii: 'Malgun Gothic', hAnsi: 'Malgun Gothic', eastAsia: '맑은 고딕', cs: 'Malgun Gothic' };
const MONO = { ascii: 'Consolas', hAnsi: 'Consolas', eastAsia: '굴림체', cs: 'Consolas' };
const HL = [null, HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4, HeadingLevel.HEADING_5, HeadingLevel.HEADING_6];

function runs(list, base = {}) {
  const out = [];
  for (const r of list) {
    if (r.mathImg) { const m = r.mathImg; out.push(new ImageRun({ type: 'svg', data: new TextEncoder().encode(m.svg.replace(/width="[\d.]+ex"/, `width="${m.wPx.toFixed(1)}"`).replace(/height="[\d.]+ex"/, `height="${m.hPx.toFixed(1)}"`)), fallback: { type: 'png', data: m.png }, transformation: { width: Math.round(m.wPx * 1.05), height: Math.round(m.hPx * 1.05) } })); continue; }
    if (!r.t) continue;
    const parts = String(r.t).split('\n');
    const mk = (text, br) => new TextRun({ text, bold: base.bold || r.b, italics: r.i, strike: r.s, font: r.code ? MONO : undefined, size: base.size, color: r.color ? r.color.slice(1) : (r.link ? '1155CC' : base.color), underline: r.link || r.u ? {} : undefined, shading: r.hl ? { type: 'clear', color: 'auto', fill: r.hl.slice(1) } : undefined, break: br ? 1 : undefined });
    const trs = parts.map((t, k) => mk(t, k > 0));
    if (r.link && /^(https?:|mailto:)/i.test(r.link)) out.push(new ExternalHyperlink({ link: r.link, children: trs }));
    else out.push(...trs);
  }
  return out.length ? out : [new TextRun('')];
}

// 워드 템플릿(.docx·.dotx): 스타일(styles.xml)과 쪽 설정(용지·여백)을 가져옴
export function readDocxTemplate(bytes) {
  const z = unzipSync(bytes);
  const styles = z['word/styles.xml'] ? strFromU8(z['word/styles.xml']) : null;
  if (!styles) throw new Error('워드 서식 파일이 아닙니다(styles.xml 없음)');
  const doc = z['word/document.xml'] ? strFromU8(z['word/document.xml']) : '';
  const num = (re) => { const m = re.exec(doc); return m ? +m[1] : null; };
  const page = { w: num(/<w:pgSz[^>]*w:w="(\d+)"/), h: num(/<w:pgSz[^>]*w:h="(\d+)"/), top: num(/<w:pgMar[^>]*w:top="(-?\d+)"/), bottom: num(/<w:pgMar[^>]*w:bottom="(-?\d+)"/), left: num(/<w:pgMar[^>]*w:left="(\d+)"/), right: num(/<w:pgMar[^>]*w:right="(\d+)"/), header: num(/<w:pgMar[^>]*w:header="(\d+)"/), footer: num(/<w:pgMar[^>]*w:footer="(\d+)"/), land: /w:orient="landscape"/.test(doc) };
  // 스타일 이름 → 아이디(한국어 워드는 아이디가 '1','2'처럼 바뀌어 있음)
  const ids = {};
  for (const m of styles.matchAll(/<w:style\b[^>]*w:type="paragraph"[^>]*w:styleId="([^"]+)"[^>]*>[\s\S]*?<w:name w:val="([^"]+)"/g)) ids[m[2].toLowerCase()] = m[1];
  for (const m of styles.matchAll(/<w:style\b[^>]*w:styleId="([^"]+)"[^>]*w:type="paragraph"[^>]*>[\s\S]*?<w:name w:val="([^"]+)"/g)) ids[m[2].toLowerCase()] = ids[m[2].toLowerCase()] || m[1];
  const heading = [null, 1, 2, 3, 4, 5, 6].map(n => n && (ids['heading ' + n] || ids['제목 ' + n]));
  return { styles, page, heading, caption: ids['caption'] || ids['캡션'] || null, title: ids['title'] || ids['제목'] || null };
}
export async function buildDocx(blocks, { widthMm = 155, title = '', tableBorder = 'all', bullets = ['•', '◦', '▪'], template = null } = {}) {
  const tpl = template ? readDocxTemplate(template) : null;
  const pageW = 210, side = Math.max(10, (pageW - widthMm) / 2);
  const tplWidthMm = tpl && tpl.page.w ? (tpl.page.w - (tpl.page.left || 1440) - (tpl.page.right || 1440)) / 56.692 : null;
  const W = twip(tplWidthMm ? Math.min(widthMm, tplWidthMm) : widthMm);
  const children = [];
  let lastListId = null;
  let tableJustEnded = false;
  const gap = () => { const v = tableJustEnded ? 160 : undefined; tableJustEnded = false; return v; };
  for (const b of blocks) {
    if (b.type === 'h') { gap(); const lv = Math.min(6, b.level); children.push(new Paragraph({ ...(tpl && tpl.heading[lv] ? { style: tpl.heading[lv] } : { heading: HL[lv] }), children: runs(b.runs), keepNext: true })); }
    else if (b.type === 'p') children.push(new Paragraph({ children: runs(b.runs, { color: b.quote ? '444444' : undefined }), indent: b.quote ? { left: 720 } : undefined, spacing: { before: gap(), after: 120 } }));
    else if (b.type === 'li' && b.marker) {
      const left = 400 + b.level * 400 + 300;
      children.push(new Paragraph({ children: [new TextRun(b.marker + ' '), ...runs(b.runs)], indent: { left, hanging: 300 }, spacing: { after: 60 } }));
    } else if (b.type === 'li') {
      lastListId = b.listId;
      children.push(new Paragraph({ children: runs(b.runs), numbering: { reference: b.ordered ? 'lulu-num' : 'lulu-bullet', level: Math.min(b.level, 5), instance: b.ordered ? b.listId : undefined }, spacing: { after: 60 } }));
    } else if (b.type === 'code') {
      const lines = b.text.split('\n');
      lines.forEach((ln, k) => children.push(new Paragraph({ children: [new TextRun({ text: ln || ' ', font: MONO, size: 19, color: '333333' })], indent: { left: 360 }, spacing: { after: k === lines.length - 1 ? 160 : 0, line: 260, lineRule: LineRuleType.AUTO }, shading: { type: ShadingType.CLEAR, fill: 'F5F5F5', color: 'auto' } })));
    } else if (b.type === 'caption') children.push(new Paragraph({ alignment: AlignmentType.CENTER, keepNext: b.kind === 'table', spacing: { before: b.kind === 'table' ? gap() || 120 : 0, after: b.kind === 'table' ? 60 : 160 }, children: runs(b.runs) }));
    else if (b.type === 'blank') children.push(new Paragraph({ children: [] }));
    else if (b.type === 'hr') children.push(new Paragraph({ children: [], border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: '999999', space: 1 } }, spacing: { after: 200 } }));
    else if (b.type === 'table') {
      const cols = b.header.length;
      const ratios = columnRatios(b.header, b.rows);
      const widths = ratios.map(r => Math.floor(W * r));
      widths[cols - 1] += W - widths.reduce((a, x) => a + x, 0);
      // 표 테두리: 가장 얇은 검은 실선(1/4pt), 가로선만 또는 선 없음 선택
      const on = { style: BorderStyle.SINGLE, size: 2, color: '000000' }, off = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
      const H = tableBorder === 'none' ? off : on, V = tableBorder === 'all' ? on : off;
      const borders = { top: H, bottom: H, left: V, right: V, insideHorizontal: H, insideVertical: V };
      const al = (ci, head) => { const a = b.align && b.align[ci]; return a === 'center' || (head && !a) ? AlignmentType.CENTER : a === 'right' ? AlignmentType.RIGHT : AlignmentType.LEFT; };
      const row = (cells, head) => new TableRow({
        tableHeader: head,
        children: Array.from({ length: cols }, (_, ci) => new TableCell({
          width: { size: widths[ci], type: WidthType.DXA },
          shading: head ? { type: ShadingType.CLEAR, fill: 'F2F2F2', color: 'auto' } : undefined,
          margins: { top: 60, bottom: 60, left: 100, right: 100 },
          children: [new Paragraph({ alignment: al(ci, head), children: runs(cells[ci] || [], { bold: head, size: 19 }) })]
        }))
      });
      children.push(new Table({ width: { size: W, type: WidthType.DXA }, columnWidths: widths, borders, rows: [row(b.header, true), ...b.rows.map(r => row(r, false))] }));
      // 표 바로 뒤에 또 표가 올 때만 사이에 문단을 둠(워드에서 두 표가 붙어 하나가 되는 것을 막음)
      const nx = blocks[blocks.indexOf(b) + 1];
      if (!nx || nx.type === 'table') children.push(new Paragraph({ children: [], spacing: { after: 0 } }));
      else tableJustEnded = true;
    } else if (b.type === 'img') {
      const px = b.math ? widthMm / 25.4 * 96 : figureMm(b, tplWidthMm ? Math.min(widthMm, tplWidthMm) : widthMm).wmm / 25.4 * 96;
      children.push(new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 160 }, children: [new ImageRun({ ...(b.svg ? { type: 'svg', data: new TextEncoder().encode(b.math ? b.svg.replace(/width="[\d.]+ex"/, `width="${(b.mathW * 1.15).toFixed(1)}"`).replace(/height="[\d.]+ex"/, `height="${(b.mathH * 1.15).toFixed(1)}"`) : b.svg), fallback: { type: 'png', data: b.png } } : { type: 'png', data: b.png }), transformation: { width: Math.round(b.math ? Math.min(px, b.mathW * 1.15) : px), height: Math.round((b.math ? Math.min(px, b.mathW * 1.15) : px) * b.h / b.w) }, altText: { title: b.alt || '그림', description: b.alt || '그림', name: b.alt || '그림' } })] }));
    }
  }
  void lastListId;
  const levels = (fmt, texts) => texts.map((text, i) => ({ level: i, format: fmt, text, alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 400 + i * 400, hanging: 300 } } } }));
  const pageProps = tpl && tpl.page.w ? { size: { width: tpl.page.w, height: tpl.page.h, ...(tpl.page.land ? { orientation: 'landscape' } : {}) }, margin: { left: tpl.page.left ?? 1440, right: tpl.page.right ?? 1440, top: tpl.page.top ?? 1440, bottom: tpl.page.bottom ?? 1440, ...(tpl.page.header != null ? { header: tpl.page.header } : {}), ...(tpl.page.footer != null ? { footer: tpl.page.footer } : {}) } } : null;
  const doc = new Document({
    creator: '루루에디터', title,
    ...(tpl ? { externalStyles: tpl.styles } : {}),
    styles: tpl ? undefined : {
      default: { document: { run: { font: FONT, size: 20 }, paragraph: { spacing: { line: 300, lineRule: LineRuleType.AUTO } } } },
      paragraphStyles: [1, 2, 3, 4, 5, 6].map(l => ({ id: 'Heading' + l, name: 'Heading ' + l, basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, bold: true, color: '000000', size: [0, 32, 28, 24, 22, 21, 20][l] }, paragraph: { spacing: { before: l <= 2 ? 280 : 200, after: 120 }, keepNext: true } }))
    },
    numbering: {
      config: [
        { reference: 'lulu-bullet', levels: levels(LevelFormat.BULLET, [0, 1, 2, 2, 2, 2].map(i => (bullets[Math.min(i, bullets.length - 1)] || '•'))) },
        { reference: 'lulu-num', levels: levels(LevelFormat.DECIMAL, ['%1.', '%2.', '%3.', '%4.', '%5.', '%6.']) }
      ]
    },
    sections: [{ properties: { page: pageProps || { size: { width: twip(210), height: twip(297) }, margin: { left: twip(side), right: twip(side), top: twip(25), bottom: twip(25) } } }, children }]
  });
  const blob = await Packer.toBlob(doc);
  return new Uint8Array(await blob.arrayBuffer());
}
