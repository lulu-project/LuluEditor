// ‘루루 기본’ PPTX: 발표 모드와 같은 모양(표지 아래 띠, 색 채운 구역, 제목 + 밑줄 막대, 글머리·표·그림)을 도형으로 직접 그림
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import DEFAULT_TEMPLATE from './pptx-template.pptx';
import { planSlides, readLayouts } from './pptx.js';
import { fitBody } from '../tools/fit.js';

const escH = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
const runsHtml = (rs) => (rs || []).map(r => { let t = escH(r.t).replace(/\n/g, '<br>'); if (r.code) t = `<code>${t}</code>`; if (r.b) t = `<b>${t}</b>`; if (r.i) t = `<i>${t}</i>`; if (r.color) t = `<span style="color:${r.color}">${t}</span>`; return t; }).join('');
function itemsHtml(items) {
  let html = '', depth = -1; const stack = [];
  const close = (to) => { while (stack.length > to + 1) html += `</li></${stack.pop()}>`; };
  for (const it of items) {
    if (it.kind === 'li') {
      const lv = Math.min(4, it.level || 0), tag = it.ordered ? 'ol' : 'ul';
      if (stack.length - 1 < lv) { while (stack.length - 1 < lv) { html += `<${tag}><li>`; stack.push(tag); } }
      else { close(lv); html += '</li><li>'; }
      html += runsHtml(it.ordered ? (it.runs || []).slice(1) : it.runs); depth = lv;
    } else { close(-1); depth = -1; html += it.code ? `<pre>${runsHtml(it.runs)}</pre>` : it.quote ? `<blockquote>${runsHtml(it.runs)}</blockquote>` : `<p>${it.head ? '<b>' : ''}${runsHtml(it.runs)}${it.head ? '</b>' : ''}</p>`; }
  }
  close(-1); void depth;
  return html.replace(/^<\/li><li>/, '');
}
const tableHtml = (t) => `<table><tr>${t.header.map(c => `<th>${runsHtml(c)}</th>`).join('')}</tr>${t.rows.map(r => `<tr>${r.map(c => `<td>${runsHtml(c)}</td>`).join('')}</tr>`).join('')}</table>`;
// 발표 모드와 똑같은 틀(1280×720 또는 960×720)을 화면 밖에 그려 장마다 글자 배율을 잼
export function measureFits(plan, D) {
  if (typeof document === 'undefined') return plan.map(() => 1);
  const root = document.createElement('div'); root.className = 'pr-root pr-measure';
  root.style.cssText = 'position:fixed;left:-20000px;top:0;visibility:hidden;pointer-events:none;';
  for (const [k, v] of Object.entries({ '--pr-acc': '#' + D.acc, '--pr-bg': '#' + D.bgc, '--pr-ink': '#' + D.ink, '--pr-sub': '#' + D.sub, '--pr-soft': '#' + D.accSoft, '--pr-font': `"${D.font}", Pretendard, "Malgun Gothic", sans-serif`, '--pr-k': String(D.k), '--pr-align': D.align === 'center' ? 'center' : 'left' })) root.style.setProperty(k, v);
  const frame = document.createElement('div'); frame.className = 'pr-frame' + (D.size === '4x3' ? ' r43' : ''); frame.style.transform = 'none'; frame.style.left = '0'; frame.style.top = '0';
  const stage = document.createElement('div'); stage.className = 'pr-stage pr-content'; frame.append(stage); root.append(frame); document.body.append(root);
  const out = plan.map(s => {
    if (s.kind !== 'content' || s.image || !((s.items && s.items.length) || s.table)) return 1;
    stage.innerHTML = `<h2 class="pr-h">${escH(s.title || '')}</h2>${s.caption ? `<p class="pr-cap">${escH(s.caption)}</p>` : ''}<div class="pr-body">${s.table ? tableHtml(s.table) : itemsHtml(s.items)}</div>`;
    return fitBody(stage.querySelector('.pr-body'));
  });
  root.remove();
  return out;
}

const A = 'http://schemas.openxmlformats.org/drawingml/2006/main', P = 'http://schemas.openxmlformats.org/presentationml/2006/main', R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const xesc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const hex = (c) => String(c || '#000000').replace('#', '').toUpperCase().slice(0, 6);
const mix = (a, b, t) => { const p = (x) => [0, 2, 4].map(i => parseInt(hex(x).slice(i, i + 2), 16)); const x = p(a), y = p(b); return x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('').toUpperCase(); };

export const PPTX_DEFAULTS = { accent: '#0D5C6B', bg: 'white', font: '맑은 고딕', size: '16x9', align: 'left', scale: 'M', section: 'fill', numbers: true, footer: '', date: false, band: true };
export function designOf(settings) {
  const d = { ...PPTX_DEFAULTS, ...(settings.pptxLook || {}) };
  const dark = d.bg === 'dark';
  const bg = d.bg === 'dark' ? '#131D22' : d.bg === 'ivory' ? '#FBF8F1' : '#FFFFFF';
  const ink = dark ? '#E6EDF1' : '#1F2933', sub = dark ? '#A9B6BF' : '#5B6670';
  const k = d.scale === 'S' ? 0.9 : d.scale === 'L' ? 1.12 : 1;
  return { ...d, dark, bgc: hex(bg), ink: hex(ink), sub: hex(sub), acc: hex(d.accent), accSoft: mix(d.accent, bg, dark ? 0.72 : 0.84), line: dark ? '3B4A52' : 'A9B4BC', k, W: d.size === '4x3' ? 9144000 : 12192000, H: 6858000 };
}
function rPr(r, D, { size, color, bold, italic } = {}) {
  const a = ['lang="ko-KR"', 'altLang="en-US"'];
  const sz = r.code ? Math.round((size || 2000) * 0.85) : size; if (sz) a.push(`sz="${sz}"`);
  if (r.b || bold) a.push('b="1"'); if (r.i || italic) a.push('i="1"'); if (r.s) a.push('strike="sngStrike"'); if (r.u) a.push('u="sng"');
  const col = r.color ? hex(r.color) : r.link ? D.acc : color;
  let inner = col ? `<a:solidFill><a:srgbClr val="${col}"/></a:solidFill>` : '';
  if (r.hl) inner += `<a:highlight><a:srgbClr val="${hex(r.hl)}"/></a:highlight>`;
  const face = r.code ? 'D2Coding' : D.font;
  inner += `<a:latin typeface="${xesc(r.code ? 'Consolas' : face)}"/><a:ea typeface="${xesc(face)}"/>`;
  return `<a:rPr ${a.join(' ')}>${inner}</a:rPr>`;
}
const runs = (list, D, o) => (list || []).map(r => { if (!r.t) return ''; return String(r.t).split('\n').map((t, i) => (i ? `<a:br>${rPr({}, D, o)}</a:br>` : '') + (t ? `<a:r>${rPr(r, D, o)}<a:t>${xesc(t)}</a:t></a:r>` : '')).join(''); }).join('');
const box = (id, name, x, y, w, h, body, { fill, anchor = 't', autofit = false, ins = 0 } = {}) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${xesc(name)}"/><p:cNvSpPr${body ? ' txBox="1"' : ''}/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${Math.round(x)}" y="${Math.round(y)}"/><a:ext cx="${Math.round(w)}" cy="${Math.round(h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${fill ? `<a:solidFill><a:srgbClr val="${fill}"/></a:solidFill>` : '<a:noFill/>'}<a:ln><a:noFill/></a:ln></p:spPr>${body ? `<p:txBody><a:bodyPr wrap="square" lIns="${ins}" tIns="${ins}" rIns="${ins}" bIns="${ins}" anchor="${anchor}">${autofit ? '<a:normAutofit/>' : '<a:noAutofit/>'}</a:bodyPr><a:lstStyle/>${body}</p:txBody>` : ''}</p:sp>`;
const para = (inner, { align = 'l', ppr = '', after = 0 } = {}) => `<a:p><a:pPr algn="${align}"${ppr ? '' : ''}>${after ? `<a:spcAft><a:spcPts val="${after}"/></a:spcAft>` : ''}${ppr}</a:pPr>${inner}</a:p>`;
function bodyXml(items, D) {
  const base = Math.round(2100 * D.k);
  return items.map(it => {
    const lvl = Math.min(4, it.level || 0);
    if (it.kind === 'li') {
      const mar = Math.round(342900 * (lvl + 1) * Math.max(0.6, D.k)), size = Math.max(700, Math.round(base * (1 - lvl * 0.08)));
      const bu = it.ordered ? `<a:buFont typeface="+mj-lt"/><a:buAutoNum type="arabicPeriod"/>` : `<a:buFont typeface="Arial"/><a:buChar char="${['•', '–', '▪', '·', '·'][lvl]}"/>`;
      const r = it.ordered ? (it.runs || []).slice(1) : it.runs;
      return `<a:p><a:pPr marL="${mar}" indent="-285750"><a:lnSpc><a:spcPct val="122000"/></a:lnSpc><a:spcBef><a:spcPts val="${Math.round(500 * D.k)}"/></a:spcBef><a:buClr><a:srgbClr val="${D.acc}"/></a:buClr><a:buSzPct val="100000"/>${bu}</a:pPr>${runs(r, D, { size, color: D.ink })}</a:p>`;
    }
    const color = it.quote ? D.sub : D.ink, size = it.code ? Math.round(base * 0.8) : base;
    return `<a:p><a:pPr marL="${it.quote ? 228600 : 0}" indent="0"><a:lnSpc><a:spcPct val="122000"/></a:lnSpc><a:spcBef><a:spcPts val="${Math.round((it.head ? 900 : 600) * D.k)}"/></a:spcBef><a:buNone/></a:pPr>${runs(it.runs, D, { size, color, bold: it.head, italic: it.quote })}</a:p>`;
  }).join('');
}
function tableXml(id, x, y, w, t, D) {
  const cols = Math.max(t.header.length, ...t.rows.map(r => r.length), 1), rowH = Math.round(400000 * D.k), cw = Math.floor(w / cols);
  const size = Math.round(1500 * D.k);
  const ln = (k) => `<a:${k} w="9525"><a:solidFill><a:srgbClr val="${D.line}"/></a:solidFill></a:${k}>`;
  const cell = (rr, head, al, zebra) => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:pPr algn="${al === 'right' ? 'r' : al === 'center' ? 'ctr' : 'l'}"/>${runs(rr, D, { size, color: head ? D.ink : D.ink, bold: head }) || `<a:endParaRPr lang="ko-KR" sz="${size}"/>`}</a:p></a:txBody><a:tcPr marL="108000" marR="108000" marT="54000" marB="54000" anchor="ctr">${ln('lnL')}${ln('lnR')}${ln('lnT')}${ln('lnB')}${head ? `<a:solidFill><a:srgbClr val="${D.accSoft}"/></a:solidFill>` : zebra ? `<a:solidFill><a:srgbClr val="${mix('#' + D.accSoft, '#' + D.bgc, 0.6)}"/></a:solidFill>` : `<a:solidFill><a:srgbClr val="${D.bgc}"/></a:solidFill>`}</a:tcPr></a:tc>`;
  const rows = [t.header, ...t.rows].map((r, ri) => `<a:tr h="${rowH}">${Array.from({ length: cols }, (_, ci) => cell(r[ci] || [], ri === 0, t.align[ci], ri > 0 && ri % 2 === 0)).join('')}</a:tr>`).join('');
  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="표 ${id}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${Math.round(x)}" y="${Math.round(y)}"/><a:ext cx="${cw * cols}" cy="${rowH * (t.rows.length + 1)}"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1" bandRow="1"/><a:tblGrid>${Array.from({ length: cols }, () => `<a:gridCol w="${cw}"/>`).join('')}</a:tblGrid>${rows}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
}
const pic = (id, rid, x, y, w, h, svgRid) => `<p:pic><p:nvPicPr><p:cNvPr id="${id}" name="그림 ${id}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="${rid}">${svgRid ? `<a:extLst><a:ext uri="{96DAC541-7B7A-43D3-8B79-37D633B846F1}"><asvg:svgBlip xmlns:asvg="http://schemas.microsoft.com/office/drawing/2016/SVG/main" r:embed="${svgRid}"/></a:ext></a:extLst>` : ''}</a:blip><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="${Math.round(x)}" y="${Math.round(y)}"/><a:ext cx="${Math.round(w)}" cy="${Math.round(h)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;

export async function buildLuluPptx(blocks, { settings, split = 'h2', maxLines = 9, maxRows = 10 } = {}) {
  const D = designOf(settings);
  const z = unzipSync(DEFAULT_TEMPLATE);
  const layouts = readLayouts(DEFAULT_TEMPLATE); const blank = layouts.find(l => l.type === 'blank') || layouts[layouts.length - 1];
  let pres = strFromU8(z['ppt/presentation.xml']), rels = strFromU8(z['ppt/_rels/presentation.xml.rels']), ct = strFromU8(z['[Content_Types].xml']);
  pres = pres.replace(/<p:sldSz[^>]*\/>/, `<p:sldSz cx="${D.W}" cy="${D.H}"${D.size === '4x3' ? ' type="screen4x3"' : ''}/>`).replace(/<p:sldIdLst>[\s\S]*?<\/p:sldIdLst>|<p:sldIdLst\/>/, '');
  if (!/Extension="png"/i.test(ct)) ct = ct.replace(/(<Types[^>]*>)/, '$1<Default Extension="png" ContentType="image/png"/>');
  const plan = planSlides(blocks, { split, maxLines, maxRows });
  const fits = measureFits(plan, D);
  const { W, H } = D, mx = W * 0.056, cw = W - mx * 2;
  const al = D.align === 'center' ? 'ctr' : 'l';
  const today = new Date(), dateText = `${today.getFullYear()}.${String(today.getMonth() + 1).padStart(2, '0')}.${String(today.getDate()).padStart(2, '0')}`;
  const relIds = [...rels.matchAll(/Id="rId(\d+)"/g)].map(m => +m[1]); let nextRel = Math.max(0, ...relIds) + 1;
  const sldIds = []; let media = 0;
  for (let i = 0; i < plan.length; i++) {
    const s = plan[i], n = i + 1; let sp = '', id = 2; const srels = [`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/${blank.file.split('/').pop()}"/>`];
    let bg = D.bgc;
    const footer = (onDark) => {
      const col = onDark ? 'FFFFFF' : D.sub; let x = '';
      const left = [D.footer, D.date ? dateText : ''].filter(Boolean).join('   ·   ');
      if (left) x += box(id++, '바닥글', mx, H * 0.925, cw * 0.7, H * 0.05, para(runs([{ t: left }], D, { size: 1100, color: col })), { anchor: 'ctr' });
      if (D.numbers) x += box(id++, '쪽 번호', mx + cw * 0.7, H * 0.925, cw * 0.3, H * 0.05, para(runs([{ t: `${n} / ${plan.length}` }], D, { size: 1100, color: col }), { align: 'r' }), { anchor: 'ctr' });
      return x;
    };
    if (s.kind === 'title') {
      if (D.band) sp += box(id++, '아래 띠', 0, H * 0.82, W, H * 0.18, '', { fill: D.acc });
      sp += box(id++, '제목', mx, H * 0.26, cw, H * 0.22, para(runs([{ t: s.title }], D, { size: Math.round(4400 * D.k), color: D.acc, bold: true }), { align: 'ctr' }), { anchor: 'b' });
      const sub = (s.subtitle || []).map(r => para(runs(r, D, { size: Math.round(2000 * D.k), color: D.sub }), { align: 'ctr' })).join('');
      if (sub) sp += box(id++, '부제', mx, H * 0.5, cw, H * 0.22, sub, { anchor: 't' });
    } else if (s.kind === 'section') {
      const fill = D.section === 'fill';
      if (fill) bg = D.acc;
      sp += box(id++, '구역 제목', mx, H * 0.36, cw, H * 0.2, para(runs([{ t: s.title }], D, { size: Math.round(4400 * D.k), color: fill ? 'FFFFFF' : D.acc, bold: true }), { align: al }), { anchor: 'ctr' });
      if (!fill) sp += box(id++, '구역 막대', D.align === 'center' ? W / 2 - W * 0.06 : mx, H * 0.58, W * 0.12, 57150, '', { fill: D.acc });
      sp += footer(fill);
    } else {
      sp += box(id++, '제목', mx, H * 0.06, cw, H * 0.12, para(runs([{ t: s.title || '' }], D, { size: Math.round(3200 * D.k), color: D.acc, bold: true }), { align: al }), { anchor: 'b' });
      sp += box(id++, '제목 밑줄', mx, H * 0.195, cw, 38100, '', { fill: D.acc });
      let y = H * 0.24; const bottom = H * 0.9;
      if (s.caption) { sp += box(id++, '캡션', mx, y, cw, H * 0.06, para(runs([{ t: s.caption, b: true }], D, { size: Math.round(1500 * D.k), color: D.sub }), { align: 'ctr' }), { anchor: 'ctr' }); y += H * 0.065; }
      if (s.table) { const need = 400000 * D.k * (s.table.rows.length + 1), room = bottom - y, kk = Math.min(fits[i] || 1, room / need); sp += tableXml(id++, mx, y, cw, s.table, kk < 1 ? { ...D, k: D.k * Math.max(0.3, kk) } : D); }
      else if (s.image) {
        const im = s.image;
        if (im.png && im.png.length) {
          media++; z[`ppt/media/lulu_d${media}.png`] = im.png;
          srels.push(`<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/lulu_d${media}.png"/>`);
          let svgRid = null;
          if (im.svg) { z[`ppt/media/lulu_d${media}.svg`] = strToU8(im.svg); srels.push(`<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/lulu_d${media}.svg"/>`); svgRid = 'rId3'; if (!/Extension="svg"/i.test(ct)) ct = ct.replace(/(<Types[^>]*>)/, '$1<Default Extension="svg" ContentType="image/svg+xml"/>'); }
          const maxW = cw, maxH = bottom - y; const k = Math.min(maxW / im.w, maxH / im.h, im.math ? 914400 / 96 * 2.2 : Infinity);
          const w = im.w * k, h = im.h * k;
          sp += pic(id++, 'rId2', mx + (maxW - w) / 2, y + (maxH - h) / 2, w, h, svgRid);
        }
      } else if (s.items && s.items.length) {
        const fitK = fits[i] || 1;   // 발표 모드와 같은 방식으로 잰 배율
        sp += box(id++, '내용', mx, y, cw, bottom - y, bodyXml(s.items, { ...D, k: D.k * fitK }), { autofit: true });
      }
      sp += footer(false);
    }
    const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:sld xmlns:a="${A}" xmlns:r="${R}" xmlns:p="${P}"><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="${bg}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${sp}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
    z[`ppt/slides/slide${n}.xml`] = strToU8(xml);
    z[`ppt/slides/_rels/slide${n}.xml.rels`] = strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${srels.join('')}</Relationships>`);
    ct = ct.replace('</Types>', `<Override PartName="/ppt/slides/slide${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/></Types>`);
    const rid = 'rId' + (nextRel++);
    rels = rels.replace('</Relationships>', `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${n}.xml"/></Relationships>`);
    sldIds.push(`<p:sldId id="${256 + i}" r:id="${rid}"/>`);
  }
  const after = /<\/p:handoutMasterIdLst>/.test(pres) ? '</p:handoutMasterIdLst>' : /<\/p:notesMasterIdLst>/.test(pres) ? '</p:notesMasterIdLst>' : '</p:sldMasterIdLst>';
  pres = pres.replace(after, after + `<p:sldIdLst>${sldIds.join('')}</p:sldIdLst>`);
  z['ppt/presentation.xml'] = strToU8(pres); z['ppt/_rels/presentation.xml.rels'] = strToU8(rels); z['[Content_Types].xml'] = strToU8(ct);
  if (z['docProps/app.xml']) z['docProps/app.xml'] = strToU8(strFromU8(z['docProps/app.xml']).replace(/<Slides>\d+<\/Slides>/, `<Slides>${plan.length}</Slides>`));
  return { bytes: zipSync(z, { level: 6 }), count: plan.length };
}
