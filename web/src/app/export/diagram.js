// 순서도(mermaid)와 글자 그림(상자 문자)을 PNG로 — 내보내기·구글독스 복사용
let mm = null, mmd = 0;
const svgCache = new Map();
export async function loadMermaid() {
  if (mm) return mm;
  if (!window.mermaid) {
    const src = window.__LULU_MERMAID_SRC;
    if (!src) throw new Error('순서도 그리기 도구가 없습니다');
    (0, eval)(src);
    window.__LULU_MERMAID_SRC = null;
  }
  mm = window.mermaid;
  mm.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'neutral', fontFamily: '"Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR","Noto Sans CJK KR",sans-serif', flowchart: { htmlLabels: false, useMaxWidth: false }, sequence: { useMaxWidth: false }, gantt: { useMaxWidth: false } });
  return mm;
}
export async function mermaidSvg(code) {
  if (svgCache.has(code)) return svgCache.get(code);
  const m = await loadMermaid();
  const { svg } = await m.render('lulu-mmd-' + (++mmd), code);
  svgCache.set(code, svg);
  return svg;
}
async function canvasPng(c) { const blob = await new Promise(r => c.toBlob(r, 'image/png')); return new Uint8Array(await blob.arrayBuffer()); }
// SVG → PNG: 그림의 본래 크기(px)를 읽고, 그 크기의 배율로 다시 그려 선명하게(비트맵을 늘리지 않음)
const UNIT = { px: 1, pt: 96 / 72, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96 };
function lenPx(v) { const m = /^\s*([\d.]+)\s*(px|pt|pc|mm|cm|in)?\s*$/i.exec(v || ''); return m ? parseFloat(m[1]) * (UNIT[(m[2] || 'px').toLowerCase()] || 1) : null; }
export async function svgToPng(svg, targetW = 1830) {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const el = doc.documentElement;
  if (!el || el.nodeName.toLowerCase() !== 'svg') throw new Error('SVG가 아닙니다');
  const vb = (el.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
  const hasVB = vb.length === 4 && vb.every(n => isFinite(n)) && vb[2] > 0 && vb[3] > 0;
  let w = lenPx(el.getAttribute('width')), hh = lenPx(el.getAttribute('height'));
  if (!w && !hh && hasVB) { w = vb[2]; hh = vb[3]; }
  else if (w && !hh) hh = hasVB ? w * vb[3] / vb[2] : w * 0.6;
  else if (!w && hh) w = hasVB ? hh * vb[2] / vb[3] : hh / 0.6;
  if (!w || !hh) { w = 800; hh = 600; }
  if (!hasVB) el.setAttribute('viewBox', `0 0 ${w} ${hh}`);
  el.setAttribute('preserveAspectRatio', el.getAttribute('preserveAspectRatio') || 'xMidYMid meet');
  const scale = Math.max(Math.min(1, 4000 / hh), Math.min(4, targetW / w, 4000 / hh));   // 긴 변 4000px 안
  const W = Math.round(w * scale), H = Math.round(hh * scale);
  el.setAttribute('width', W); el.setAttribute('height', H);   // 목표 크기로 직접 그림
  el.removeAttribute('style');
  if (!el.getAttribute('xmlns')) el.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const data = new XMLSerializer().serializeToString(el);
  const img = new Image();
  await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('그림으로 바꾸지 못했습니다')); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(data); });
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, W, H);
  return { png: await canvasPng(c), w: W, h: H, natW: w, natH: hh };
}
const TEXTFONT = '"Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR","Noto Sans CJK KR","Nanum Gothic",sans-serif';
const isWide = (c) => (c >= 0x1100 && c <= 0x115f) || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe30 && c <= 0xfe4f) || (c >= 0xff00 && c <= 0xff60) || (c >= 0xffe0 && c <= 0xffe6) || (c >= 0x1f300 && c <= 0x1faff);
// 상자 문자 → 선 연결 방향 [위, 아래, 왼쪽, 오른쪽], 굵기(1·2=겹선)
const BOXMAP = {};
const def = (chars, u, d, l, r, w = 1) => { for (const ch of chars) BOXMAP[ch] = [u, d, l, r, w]; };
def('─', 0, 0, 1, 1); def('━', 0, 0, 1, 1, 1.8); def('═', 0, 0, 1, 1, 2);
def('│', 1, 1, 0, 0); def('┃', 1, 1, 0, 0, 1.8); def('║', 1, 1, 0, 0, 2);
def('┌╭', 0, 1, 0, 1); def('┏', 0, 1, 0, 1, 1.8); def('╔', 0, 1, 0, 1, 2);
def('┐╮', 0, 1, 1, 0); def('┓', 0, 1, 1, 0, 1.8); def('╗', 0, 1, 1, 0, 2);
def('└╰', 1, 0, 0, 1); def('┗', 1, 0, 0, 1, 1.8); def('╚', 1, 0, 0, 1, 2);
def('┘╯', 1, 0, 1, 0); def('┛', 1, 0, 1, 0, 1.8); def('╝', 1, 0, 1, 0, 2);
def('├', 1, 1, 0, 1); def('┣', 1, 1, 0, 1, 1.8); def('╠', 1, 1, 0, 1, 2);
def('┤', 1, 1, 1, 0); def('┫', 1, 1, 1, 0, 1.8); def('╣', 1, 1, 1, 0, 2);
def('┬', 0, 1, 1, 1); def('┳', 0, 1, 1, 1, 1.8); def('╦', 0, 1, 1, 1, 2);
def('┴', 1, 0, 1, 1); def('┻', 1, 0, 1, 1, 1.8); def('╩', 1, 0, 1, 1, 2);
def('┼', 1, 1, 1, 1); def('╋', 1, 1, 1, 1, 1.8); def('╬', 1, 1, 1, 1, 2);
// 글자 그림을 칸(고정폭 격자)에 맞춰 그림: 한글 등 넓은 글자는 2칸, 상자 문자는 선으로
export async function asciiToPng(text) {
  const lines = text.replace(/\s+$/, '').split('\n').map(l => l.replace(/\t/g, '    '));
  const size = 16, cw = 9.6, lh = 24, pad = 18, scale = 2;
  const rows = lines.map(l => { const cells = []; for (const ch of l) { const c = ch.codePointAt(0); cells.push({ ch, n: isWide(c) ? 2 : 1 }); } return cells; });
  const cols = Math.max(4, ...rows.map(r => r.reduce((a, x) => a + x.n, 0)));
  const w = Math.ceil(cols * cw + pad * 2), hh = lines.length * lh + pad * 2;
  const c = document.createElement('canvas');
  c.width = w * scale; c.height = hh * scale;
  const ctx = c.getContext('2d');
  ctx.scale(scale, scale);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, hh);
  ctx.fillStyle = '#111111'; ctx.strokeStyle = '#222222'; ctx.lineCap = 'square';
  ctx.font = `${size}px ${TEXTFONT}`; ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
  rows.forEach((cells, ri) => {
    let col = 0;
    const y0 = pad + ri * lh, ym = y0 + lh / 2;
    for (const { ch, n } of cells) {
      const x0 = pad + col * cw, xm = x0 + cw * n / 2, x1 = x0 + cw * n;
      const bx = BOXMAP[ch];
      if (bx) {
        const [u, d, l, r, wt] = bx;
        const t = wt === 1.8 ? 2.4 : 1.4;
        const R = (v) => Math.round(v * scale) / scale;
        const box = (x, y, ww, h2) => { const ax = R(x), ay = R(y); ctx.fillRect(ax, ay, R(x + ww) - ax, R(y + h2) - ay); };
        const draw = (off) => {
          // 칸 경계를 살짝 넘겨 그려 선이 끊기지 않게
          if (l) box(x0 - 0.5, ym + off - t / 2, xm - x0 + t / 2 + 0.5, t);
          if (r) box(xm - t / 2, ym + off - t / 2, x1 - xm + t / 2 + 0.5, t);
          if (u) box(xm + off - t / 2, y0 - 0.5, t, ym - y0 + t / 2 + 0.5);
          if (d) box(xm + off - t / 2, ym - t / 2, t, y0 + lh - ym + t / 2 + 0.5);
        };
        ctx.fillStyle = '#222222';
        if (wt === 2) { draw(-1.6); draw(1.6); } else draw(0);
        ctx.fillStyle = '#111111';
      } else if (ch !== ' ') ctx.fillText(ch, xm, ym + 1);
      col += n;
    }
  });
  return { png: await canvasPng(c), w: c.width, h: c.height };
}
export async function renderDiagram(kind, code) {
  if (kind === 'svg') { const r = await svgToPng(code, 2400); return { ...r, svg: code }; }
  if (kind === 'mermaid') return svgToPng(await mermaidSvg(code));
  return asciiToPng(code);
}
export const pngDataUrl = (png) => { let s = ''; for (let i = 0; i < png.length; i += 0x8000) s += String.fromCharCode.apply(null, png.subarray(i, i + 0x8000)); return 'data:image/png;base64,' + btoa(s); };
