// 수식: $…$(글줄 안), $$…$$(따로 한 줄) — MathJax로 SVG를 만들어 미리보기·PDF·HWPX·워드·PPTX에 넣음
import { mathjax } from 'mathjax-full/js/mathjax.js';
import { TeX } from 'mathjax-full/js/input/tex.js';
import { SVG } from 'mathjax-full/js/output/svg.js';
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js';
import 'mathjax-full/js/input/tex/base/BaseConfiguration.js';
import { settings } from '../store.js';
import 'mathjax-full/js/input/tex/ams/AmsConfiguration.js';
import 'mathjax-full/js/input/tex/newcommand/NewcommandConfiguration.js';
import 'mathjax-full/js/input/tex/noundefined/NoUndefinedConfiguration.js';
import 'mathjax-full/js/input/tex/boldsymbol/BoldsymbolConfiguration.js';

let doc = null, adaptor = null;
const cache = new Map();
function init() {
  if (doc) return;
  adaptor = liteAdaptor(); RegisterHTMLHandler(adaptor);
  doc = mathjax.document('', { InputJax: new TeX({ packages: ['base', 'ams', 'newcommand', 'noundefined', 'boldsymbol'] }), OutputJax: new SVG({ fontCache: 'none' }) });
}
// TeX → { svg, wEx, hEx, vEx } (실패하면 null)
export function texToSvg(tex, display = false) {
  const key = (display ? 'D:' : 'I:') + tex;
  if (cache.has(key)) return cache.get(key);
  let r = null;
  try {
    init();
    const node = doc.convert(tex, { display });
    let svg = adaptor.innerHTML(node);
    if (/data-mjx-error|merror/.test(svg)) throw new Error('수식 오류');
    const w = parseFloat((/width="([\d.]+)ex"/.exec(svg) || [])[1] || '1'), h = parseFloat((/height="([\d.]+)ex"/.exec(svg) || [])[1] || '1'), v = parseFloat((/vertical-align:\s*(-?[\d.]+)ex/.exec(svg) || [])[1] || '0');
    svg = svg.replace('<svg ', '<svg color="#000000" ');
    r = { svg, wEx: w, hEx: h, vEx: v };
  } catch { r = null; }
  cache.set(key, r);
  return r;
}
export const mathEnabled = (settings) => settings.math !== false;
// 마크다운 해석기 확장: $$…$$(블록), $…$(글줄 안). $5 같은 돈 표기는 건드리지 않게 $ 다음·앞이 빈칸이면 수식 아님
export const mathExtension = {
  extensions: [
    { name: 'mathBlock', level: 'block', start: (src) => { const i = src.indexOf('$$'); return i < 0 ? undefined : i; },
      tokenizer(src) { if (settings.math === false) return; const m = /^\$\$([\s\S]+?)\$\$[ \t]*(?:\n|$)/.exec(src); if (m) return { type: 'mathBlock', raw: m[0], tex: m[1].trim() }; },
      renderer(t) { const r = texToSvg(t.tex, true); return r ? `<div class="math-block">${r.svg}</div>` : `<pre class="math-err">$$${escH(t.tex)}$$</pre>`; } },
    { name: 'mathInline', level: 'inline', start: (src) => { const i = src.indexOf('$'); return i < 0 ? undefined : i; },
      tokenizer(src) { if (settings.math === false) return; const m = /^\$(?!\$)(?=\S)((?:\\\$|[^$\n])+?)(?<=\S)\$(?!\d)/.exec(src); if (m) return { type: 'mathInline', raw: m[0], tex: m[1] }; },
      renderer(t) { const r = texToSvg(t.tex, false); return r ? `<span class="math-inline">${r.svg}</span>` : escH(t.raw); } }
  ]
};
const escH = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
