import { BUILTIN, contrastReport, deriveVars, contrast } from '../src/app/themes.js';
let bad=0;
for (const th of BUILTIN) {
  const rep = contrastReport(th.tokens);
  const fails = rep.filter(r=>!r.ok);
  const v = deriveVars(th.tokens).vars;
  const extra = [['ink-3/bg', contrast(v['--ink-3'], v['--bg']), 3], ['md-head/bg', contrast(v['--md-head'], v['--bg']),4.5], ['warn-ink/warn-bg', contrast(v['--warn-ink'], v['--warn-bg']),4.5], ['info', contrast(v['--info-ink'], v['--info-bg']),4.5], ['text/hover', contrast(th.tokens.text, v['--hover']),4.5], ['border-strong', contrast(v['--border-strong'], v['--bg']),3], ['text2/surface', contrast(th.tokens.text2, v['--surface']),4.5], ['sel≠match', th.tokens.selBg!==th.tokens.match?9:0,1]].filter(x=>x[1]<x[2]-0.005);
  bad += fails.length + extra.length;
  console.log(th.name.padEnd(14), fails.length+extra.length ? 'FAIL '+[...fails.map(f=>f.label+' '+f.ratio.toFixed(2)), ...extra.map(e=>e[0]+' '+e[1].toFixed(2))].join(', ') : 'ok', ' text', contrast(th.tokens.text, th.tokens.editorBg).toFixed(1), 'sel', contrast(th.tokens.selText, th.tokens.selBg).toFixed(1), 'match', contrast(th.tokens.text, th.tokens.match).toFixed(1));
}
console.log(bad ? bad+' contrast failures' : 'all themes pass');

// 구문 강조 색 대비
let sbad = 0;
for (const th of BUILTIN) { const v = deriveVars(th.tokens).vars; for (const k of Object.keys(v).filter(k => k.startsWith('--syn-'))) { const need = k === '--syn-mark' ? 3 : 4.5; const r = contrast(v[k], th.tokens.editorBg); if (r < need) { sbad++; console.log('SYN FAIL', th.name, k, r.toFixed(2)); } } }
console.log(sbad ? sbad + ' syntax color failures' : 'syntax colors pass');
process.exit(bad||sbad?1:0);
