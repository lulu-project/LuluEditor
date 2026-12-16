// 마크다운 → 파워포인트(PPTX). 템플릿 파일의 레이아웃(표지·구역·내용·제목만)을 그대로 쓰고 슬라이드만 새로 만든다.
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import DEFAULT_TEMPLATE from './pptx-template.pptx';

export const defaultTemplate = () => DEFAULT_TEMPLATE;
const xesc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const A = 'http://schemas.openxmlformats.org/drawingml/2006/main', P = 'http://schemas.openxmlformats.org/presentationml/2006/main', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const parse = (s) => new DOMParser().parseFromString(s, 'application/xml');

// 템플릿의 레이아웃 목록: [{ file, name, type, phs: [{type, idx, xfrm}] }]
export function readLayouts(bytes) {
  const z = unzipSync(bytes);
  const out = [];
  for (const f of Object.keys(z).filter(n => /^ppt\/slideLayouts\/slideLayout\d+\.xml$/.test(n)).sort((a, b) => +a.match(/(\d+)\.xml/)[1] - +b.match(/(\d+)\.xml/)[1])) {
    const d = parse(strFromU8(z[f]));
    const root = d.documentElement, cSld = root.getElementsByTagNameNS(P, 'cSld')[0];
    const phs = [...root.getElementsByTagNameNS(P, 'ph')].map(ph => {
      const sp = ph.closest ? ph.closest('sp') : null;
      const off = sp && sp.getElementsByTagNameNS(A, 'off')[0], ext = sp && sp.getElementsByTagNameNS(A, 'ext')[0];
      return { type: ph.getAttribute('type') || 'body', idx: ph.getAttribute('idx'), xfrm: off && ext ? { x: +off.getAttribute('x'), y: +off.getAttribute('y'), cx: +ext.getAttribute('cx'), cy: +ext.getAttribute('cy') } : null };
    });
    out.push({ file: f, name: (cSld && cSld.getAttribute('name')) || f.split('/').pop(), type: root.getAttribute('type') || 'cust', phs });
  }
  return out;
}
function masterXfrms(z) {
  const f = Object.keys(z).find(n => /^ppt\/slideMasters\/slideMaster\d+\.xml$/.test(n)); if (!f) return {};
  const d = parse(strFromU8(z[f])), out = {};
  for (const ph of d.getElementsByTagNameNS(P, 'ph')) { const sp = ph.closest('sp'); const off = sp && sp.getElementsByTagNameNS(A, 'off')[0], ext = sp && sp.getElementsByTagNameNS(A, 'ext')[0]; if (off && ext) out[ph.getAttribute('type') || 'body'] = { x: +off.getAttribute('x'), y: +off.getAttribute('y'), cx: +ext.getAttribute('cx'), cy: +ext.getAttribute('cy') }; }
  return out;
}
// 쓰임새별 레이아웃 고르기(설정에서 이름으로 고른 것이 있으면 그것)
export function pickLayouts(layouts, prefs = {}) {
  const by = (pred) => layouts.find(pred);
  const named = (k) => prefs[k] && layouts.find(l => l.name === prefs[k]);
  const hasTitle = (l) => l.phs.some(p => p.type === 'title' || p.type === 'ctrTitle');
  const hasBody = (l) => l.phs.some(p => (p.type === 'body' || p.type === 'obj') && p.idx);
  const content = named('content') || by(l => l.type === 'obj') || by(l => l.type === 'tx') || by(l => hasTitle(l) && hasBody(l)) || layouts[0];
  return {
    title: named('title') || by(l => l.type === 'title') || content,
    section: named('section') || by(l => l.type === 'secHead') || by(l => l.type === 'title') || content,
    content,
    titleOnly: named('titleOnly') || by(l => l.type === 'titleOnly') || content
  };
}
// ---------- 블록 → 슬라이드 설계 ----------
const runsText = (runs) => (runs || []).map(r => r.t).join('').replace(/\*\*(.+?)\*\*/g, '$1').replace(/^\*\*|\*\*$/g, '').replace(/\\([.\-#*_])/g, '$1');
export function planSlides(blocks, { split = 'h2', maxLines = 9, maxRows = 10 } = {}) {
  // 0이면 나누지 않음(발표 모드처럼 한 제목 = 한 장, 넘치면 글자를 줄여 맞춤)
  if (!maxLines) maxLines = Infinity; if (!maxRows) maxRows = Infinity;
  const slides = []; let cur = null, docTitle = null, sawTitle = false;
  const lvH = split === 'h1' ? 1 : 2;
  const weight = (it) => it.kind === 'gap' ? 0.4 : Math.max(1, Math.ceil(runsText(it.runs).length / (it.level ? 42 : 46)));
  const start = (title, kind = 'content') => { cur = { kind, title, items: [], weight: 0 }; slides.push(cur); return cur; };
  const ensure = () => cur && cur.kind === 'content' && !cur.table && !cur.image ? cur : start(cur ? contTitle(cur.title) : (docTitle || ''));
  const contTitle = (t) => t ? (/ \(계속\)$/.test(t) ? t : t + ' (계속)') : '';
  const addItem = (it) => { let s = ensure(); const w = weight(it); if (s.weight + w > maxLines && s.items.length) s = start(contTitle(s.title)); s.items.push(it); s.weight += w; };
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i];
    if (b.type === 'h') {
      const t = runsText(b.runs);
      if (!sawTitle && b.level === 1 && !slides.length) { sawTitle = true; docTitle = t; cur = { kind: 'title', title: t, subtitle: [] }; slides.push(cur); continue; }
      if (b.level < lvH) { start(t, 'section'); cur = null; docTitle = docTitle || t; continue; }
      if (b.level === lvH) { start(t); continue; }
      addItem({ kind: 'p', runs: (b.runs || []).map(r => ({ ...r, b: true })), level: 0, head: true });
      continue;
    }
    if (cur && cur.kind === 'title' && (b.type === 'p') && cur.subtitle.length < 2) { cur.subtitle.push(b.runs); continue; }
    if (b.type === 'hr') { cur = null; continue; }
    if (b.type === 'p') { addItem({ kind: 'p', runs: b.runs, level: b.quote ? 1 : 0, quote: !!b.quote }); continue; }
    if (b.type === 'li') { addItem({ kind: 'li', runs: [{ t: b.ordered ? `${b.num}. ` : '' }, ...(b.runs || [])], level: Math.min(4, b.level || 0), ordered: !!b.ordered }); continue; }
    if (b.type === 'code') { for (const ln of String(b.text).split('\n')) addItem({ kind: 'p', runs: [{ t: ln || ' ', code: true }], level: 0, code: true }); continue; }
    if (b.type === 'caption') { const nb = blocks[i + 1]; if (nb && (nb.type === 'table' || nb.type === 'img')) { nb._cap = runsText(b.runs); continue; } const pb = slides[slides.length - 1]; if (pb && (pb.table || pb.image)) { pb.caption = runsText(b.runs); continue; } addItem({ kind: 'p', runs: b.runs, level: 0 }); continue; }
    if (b.type === 'table') {
      const base = cur && cur.kind === 'content' ? cur.title : (docTitle || '');
      const rows = b.rows || [];
      for (let k = 0; k < Math.max(1, rows.length); k += maxRows) {
        const s = start(k === 0 && cur && cur.kind === 'content' && !cur.items.length && !cur.table ? base : contTitle(base), 'content');
        if (k === 0 && slides[slides.length - 2] === s) void 0;
        s.table = { header: b.header || [], rows: rows.slice(k, k + maxRows), align: b.align || [] }; s.caption = b._cap || null;
        if (slides.length >= 2) { const prev = slides[slides.length - 2]; if (prev.kind === 'content' && !prev.items.length && !prev.table && !prev.image) { slides.splice(slides.length - 2, 1); s.title = prev.title; } }
      }
      cur = null; continue;
    }
    if (b.type === 'img') {
      const base = cur && cur.kind === 'content' ? cur.title : (docTitle || '');
      const s = start(cur && cur.kind === 'content' && !cur.items.length ? base : contTitle(base), 'content'); s.image = b; s.caption = b._cap || null;
      if (slides.length >= 2) { const prev = slides[slides.length - 2]; if (prev.kind === 'content' && !prev.items.length && !prev.table && !prev.image) { slides.splice(slides.length - 2, 1); s.title = prev.title; } }
      cur = null; continue;
    }
  }
  return slides.filter(s => s.kind !== 'content' || s.items.length || s.table || s.image);
}
// ---------- XML 조각 ----------
const SIZE = { code: 1400 };
function runsXml(runs, { size, color, bold } = {}) {
  const out = [];
  for (const r of runs || []) {
    if (!r.t) continue;
    const attrs = [`lang="ko-KR"`, `altLang="en-US"`];
    if (size || r.code) attrs.push(`sz="${r.code ? SIZE.code : size}"`);
    if (r.b || bold) attrs.push('b="1"'); if (r.i) attrs.push('i="1"'); if (r.s) attrs.push('strike="sngStrike"'); if (r.u) attrs.push('u="sng"');
    let inner = '';
    const col = r.color || color;
    if (col) inner += `<a:solidFill><a:srgbClr val="${col.replace('#', '').toUpperCase()}"/></a:solidFill>`;
    if (r.hl) inner += `<a:highlight><a:srgbClr val="${r.hl.replace('#', '').toUpperCase()}"/></a:highlight>`;
    if (r.code) inner += '<a:latin typeface="Consolas"/><a:ea typeface="D2Coding"/>';
    const parts = String(r.t).split('\n');
    parts.forEach((t, k) => { if (k) out.push('<a:br><a:rPr lang="ko-KR"/></a:br>'); if (t) out.push(`<a:r><a:rPr ${attrs.join(' ')}>${inner}</a:rPr><a:t>${xesc(t)}</a:t></a:r>`); });
  }
  return out.join('');
}
const phSp = (id, ph, paras, extraBody = '') => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${ph.type} ${id}"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph${ph.type && ph.type !== 'body' && ph.type !== 'obj' ? ` type="${ph.type}"` : ph.type === 'body' && !ph.idx ? ' type="body"' : ''}${ph.idx ? ` idx="${ph.idx}"` : ''}/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr${extraBody}/><a:lstStyle/>${paras || '<a:p><a:endParaRPr lang="ko-KR"/></a:p>'}</p:txBody></p:sp>`;
function bodyParas(items) {
  return items.map(it => {
    const lvl = it.kind === 'li' ? Math.min(4, it.level) : (it.quote ? 1 : 0);
    const ppr = it.kind === 'li' && !it.ordered ? `<a:pPr lvl="${lvl}"/>` : `<a:pPr lvl="${lvl}" marL="${lvl * 457200}" indent="0"><a:buNone/></a:pPr>`;
    return `<a:p>${ppr}${runsXml(it.runs, { color: it.quote ? '#555555' : null })}</a:p>`;
  }).join('');
}
function tableXml(id, box, t) {
  const cols = Math.max(t.header.length, ...t.rows.map(r => r.length), 1);
  const rowH = 380000, w = Math.floor(box.cx / cols);
  const cell = (runs, head, al) => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:pPr algn="${al === 'right' ? 'r' : al === 'center' ? 'ctr' : 'l'}"/>${runsXml(runs, { size: 1400, bold: head }) || '<a:endParaRPr lang="ko-KR" sz="1400"/>'}</a:p></a:txBody><a:tcPr marL="91440" marR="91440" marT="45720" marB="45720">${['lnL', 'lnR', 'lnT', 'lnB'].map(l => `<a:${l} w="9525"><a:solidFill><a:schemeClr val="tx1"><a:lumMod val="50000"/><a:lumOff val="50000"/></a:schemeClr></a:solidFill></a:${l}>`).join('')}${head ? '<a:solidFill><a:schemeClr val="accent1"><a:lumMod val="20000"/><a:lumOff val="80000"/></a:schemeClr></a:solidFill>' : ''}</a:tcPr></a:tc>`;
  const rows = [t.header, ...t.rows].map((r, ri) => `<a:tr h="${rowH}">${Array.from({ length: cols }, (_, ci) => cell(r[ci] || [], ri === 0, t.align[ci])).join('')}</a:tr>`).join('');
  const cy = rowH * (t.rows.length + 1);
  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="표 ${id}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${box.x}" y="${box.y}"/><a:ext cx="${w * cols}" cy="${cy}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"/><a:tblGrid>${Array.from({ length: cols }, () => `<a:gridCol w="${w}"/>`).join('')}</a:tblGrid>${rows}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
}
const picXml = (id, rid, box, svgRid) => `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="그림 ${id}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}">${svgRid ? `<a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="${svgRid}"/></a:ext></a:extLst>` : ''}</a:blip><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="${box.x}" y="${box.y}"/><a:ext cx="${box.cx}" cy="${box.cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
const capXml = (id, box, text) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="캡션 ${id}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${box.x}" y="${box.y}"/><a:ext cx="${box.cx}" cy="320000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p><a:pPr algn="ctr"/>${runsXml([{ t: text, b: true }], { size: 1300 })}</a:p></p:txBody></p:sp>`;
const dataUrlBytes = (u) => { const m = /^data:([^;]+);base64,(.*)$/.exec(u || ''); if (!m) return null; const bin = atob(m[2]); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return { mime: m[1], bytes: a }; };
async function imgSize(url) { return new Promise((res) => { const im = new Image(); im.onload = () => res({ w: im.naturalWidth || 800, h: im.naturalHeight || 600 }); im.onerror = () => res({ w: 800, h: 600 }); im.src = url; }); }

// ---------- 만들기 ----------
export async function buildPptx(blocks, { template, prefs = {}, split = 'h2', maxLines = 9, maxRows = 10, imgUrl } = {}) {
  const tpl = template || DEFAULT_TEMPLATE;
  const z = unzipSync(tpl);
  const layouts = readLayouts(tpl), L = pickLayouts(layouts, prefs), mx = masterXfrms(z);
  const presName = 'ppt/presentation.xml', relName = 'ppt/_rels/presentation.xml.rels';
  let pres = strFromU8(z[presName]), rels = strFromU8(z[relName]), ct = strFromU8(z['[Content_Types].xml']);
  // 템플릿에 있던 슬라이드는 지움(레이아웃·마스터·테마는 그대로)
  const relDoc = parse(rels);
  for (const r of [...relDoc.documentElement.children]) {
    if (/\/slide$/.test(r.getAttribute('Type'))) {
      const target = 'ppt/' + r.getAttribute('Target').replace(/^\.?\//, '').replace(/^\/ppt\//, '');
      delete z[target]; delete z[target.replace('slides/', 'slides/_rels/') + '.rels'];
      ct = ct.replace(new RegExp(`<Override[^>]*PartName="/${target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*/>`), '');
      r.remove();
    }
  }
  for (const n of Object.keys(z)) if (/^ppt\/notesSlides\//.test(n)) delete z[n];
  ct = ct.replace(/<Override[^>]*PartName="\/ppt\/notesSlides\/[^"]*"[^>]*\/>/g, '');
  pres = pres.replace(/<p:sldIdLst>[\s\S]*?<\/p:sldIdLst>|<p:sldIdLst\/>/, '');
  let relIds = [...relDoc.documentElement.children].map(r => +String(r.getAttribute('Id')).replace(/\D/g, '') || 0);
  let nextRel = Math.max(0, ...relIds) + 1;
  const slidesPlan = planSlides(blocks, { split, maxLines, maxRows });
  const sldIds = []; let mediaN = 0;
  if (!/Extension="png"/i.test(ct)) ct = ct.replace('<Types ', '<Types ').replace(/(<Types[^>]*>)/, '$1<Default Extension="png" ContentType="image/png"/>');
  for (let i = 0; i < slidesPlan.length; i++) {
    const s = slidesPlan[i], n = i + 1;
    const lay = s.kind === 'title' ? L.title : s.kind === 'section' ? L.section : (s.table || s.image) ? L.titleOnly : L.content;
    const titlePh = lay.phs.find(p => p.type === 'ctrTitle') || lay.phs.find(p => p.type === 'title');
    const subPh = lay.phs.find(p => p.type === 'subTitle') || lay.phs.find(p => p.type === 'body' && p.idx);
    const bodyPh = lay.phs.find(p => (p.type === 'body' || p.type === 'obj') && p.idx);
    const box = (bodyPh && bodyPh.xfrm) || (lay.phs.find(p => p.type === 'body') || {}).xfrm || mx.body || { x: 838200, y: 1825625, cx: 10515600, cy: 4351338 };
    const tbox = (titlePh && titlePh.xfrm) || mx.title || { x: 838200, y: 365125, cx: 10515600, cy: 1325563 };
    let sp = '', id = 2; const srels = [`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/${lay.file.split('/').pop()}"/>`];
    if (titlePh) sp += phSp(id++, titlePh, `<a:p>${runsXml([{ t: s.title || '' }])}</a:p>`);
    if (s.kind === 'title' && subPh) sp += phSp(id++, subPh, (s.subtitle || []).map(r => `<a:p>${runsXml(r)}</a:p>`).join(''));
    if (s.kind === 'content' && s.items && s.items.length && bodyPh && !(s.table || s.image)) sp += phSp(id++, bodyPh, bodyParas(s.items));
    const area = { x: box.x, y: Math.max(box.y, tbox.y + tbox.cy + 120000), cx: box.cx, cy: box.cy };
    let y = area.y;
    if (s.caption) { sp += capXml(id++, { ...area, y }, s.caption); y += 360000; }
    if (s.table) sp += tableXml(id++, { ...area, y }, s.table);
    if (s.image) {
      const im = s.image;
      const d = im.png ? { bytes: im.png } : dataUrlBytes(im.src && /^data:/.test(im.src) ? im.src : (imgUrl ? await imgUrl(im) : null));
      if (d && d.bytes && d.bytes.length) {
        mediaN++; const media = `ppt/media/lulu_img${mediaN}.png`; z[media] = d.bytes;
        const { w, h } = im.w && im.h ? { w: im.w, h: im.h } : await imgSize(im.src); const maxW = area.cx, maxH = area.y + area.cy - y;
        const k = Math.min(maxW / w, maxH / h, 1.6 * 914400 / 96); const cx = Math.round(w * k), cy = Math.round(h * k);
        srels.push(`<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/lulu_img${mediaN}.png"/>`);
        let svgRid = null;
        if (im.svg) { z[`ppt/media/lulu_img${mediaN}.svg`] = strToU8(im.svg); srels.push(`<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/lulu_img${mediaN}.svg"/>`); svgRid = 'rId3'; if (!/Extension="svg"/i.test(ct)) ct = ct.replace(/(<Types[^>]*>)/, '$1<Default Extension="svg" ContentType="image/svg+xml"/>'); }
        sp += picXml(id++, 'rId2', { x: area.x + Math.round((maxW - cx) / 2), y, cx, cy }, svgRid);
      }
    }
    const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:sld xmlns:a="${A}" xmlns:r="${R}" xmlns:p="${P}"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${sp}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
    z[`ppt/slides/slide${n}.xml`] = strToU8(xml);
    z[`ppt/slides/_rels/slide${n}.xml.rels`] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${srels.join('')}</Relationships>`);
    ct = ct.replace('</Types>', `<Override PartName="/ppt/slides/slide${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/></Types>`);
    const rid = 'rId' + (nextRel++);
    const rel = relDoc.createElementNS('http://schemas.openxmlformats.org/package/2006/relationships', 'Relationship');
    rel.setAttribute('Id', rid); rel.setAttribute('Type', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide'); rel.setAttribute('Target', `slides/slide${n}.xml`);
    relDoc.documentElement.appendChild(rel);
    sldIds.push(`<p:sldId id="${256 + i}" r:id="${rid}"/>`);
  }
  // 슬라이드 목록은 sldMasterIdLst(와 notesMasterIdLst·handoutMasterIdLst) 뒤에
  const ins = `<p:sldIdLst>${sldIds.join('')}</p:sldIdLst>`;
  const after = /<\/p:handoutMasterIdLst>/.test(pres) ? '</p:handoutMasterIdLst>' : /<\/p:notesMasterIdLst>/.test(pres) ? '</p:notesMasterIdLst>' : '</p:sldMasterIdLst>';
  pres = pres.replace(after, after + ins);
  z[presName] = strToU8(pres);
  z[relName] = strToU8(new XMLSerializer().serializeToString(relDoc));
  z['[Content_Types].xml'] = strToU8(ct);
  if (z['docProps/app.xml']) z['docProps/app.xml'] = strToU8(strFromU8(z['docProps/app.xml']).replace(/<Slides>\d+<\/Slides>/, `<Slides>${slidesPlan.length}</Slides>`));
  return { bytes: zipSync(z, { level: 6 }), count: slidesPlan.length };
}
