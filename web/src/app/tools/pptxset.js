// PPTX 디자인·템플릿·나누기 설정. 기본은 ‘루루 기본’(발표 모드와 같은 모양), 원하면 내 템플릿(.pptx)
import { settings, saveSettings, idb } from '../store.js';
import { h, dialog, toast } from '../util.js';
import { exportFile } from '../core.js';
import { readLayouts, pickLayouts, defaultTemplate, buildPptx } from '../export/pptx.js';
import { buildLuluPptx, designOf, PPTX_DEFAULTS } from '../export/pptxdesign.js';

export async function pptxTemplate() {
  if (settings.pptxUseCustom) { const t = await idb.get('pptxTemplate').catch(() => null); if (t && t.bytes) return { bytes: new Uint8Array(t.bytes), name: t.name }; }
  return { bytes: defaultTemplate(), name: '기본 템플릿' };
}
export const pptxOpts = () => ({ split: settings.pptxSplit || 'h2', maxLines: settings.pptxMaxLines ?? 0, maxRows: settings.pptxMaxRows ?? 0, prefs: settings.pptxLayouts || {} });
export async function buildPptxNow(blocks) {
  if (settings.pptxUseCustom) { const tpl = await pptxTemplate(); if (tpl.name !== '기본 템플릿') { const r = await buildPptx(blocks, { template: tpl.bytes, ...pptxOpts() }); return { ...r, name: tpl.name }; } }
  const r = await buildLuluPptx(blocks, { settings, ...pptxOpts() });
  return { ...r, name: '루루 기본 디자인' };
}
export const pptxSummary = () => settings.pptxUseCustom ? '내 템플릿' : '루루 기본';
const ACCENTS = [['#0D5C6B', '청록'], ['#223C68', '남색'], ['#3264AF', '파랑'], ['#39754F', '초록'], ['#83512E', '갈색'], ['#7955A0', '보라'], ['#B64655', '빨강'], ['#333B42', '먹색']];
// 설정 모양을 그대로 그린 작은 미리 보기(표지·구역·내용)
function miniPreview() {
  const D = designOf(settings), wrap = h('div.px-mini');
  const ratio = D.size === '4x3' ? '4 / 3' : '16 / 9';
  const font = `"${D.font}", "Malgun Gothic", sans-serif`;
  const base = { aspectRatio: ratio, background: '#' + D.bgc, fontFamily: font };
  const num = (n, light) => D.numbers ? h('span.px-num', { style: { color: light ? '#fff' : '#' + D.sub } }, `${n} / 3`) : null;
  const foot = (light) => (D.footer || D.date) ? h('span.px-foot', { style: { color: light ? '#fff' : '#' + D.sub } }, [D.footer, D.date ? '2026.11.27' : ''].filter(Boolean).join(' · ')) : null;
  const al = D.align === 'center' ? 'center' : 'left';
  wrap.append(
    h('div.px-slide', { style: base }, D.band ? h('div.px-band', { style: { background: '#' + D.acc } }) : null, h('div.px-ttl', { style: { color: '#' + D.acc } }, '발표 제목'), h('div.px-sub', { style: { color: '#' + D.sub } }, '부제 · 2026년 11월')),
    h('div.px-slide', { style: { ...base, background: D.section === 'fill' ? '#' + D.acc : '#' + D.bgc } }, h('div.px-sec', { style: { color: D.section === 'fill' ? '#fff' : '#' + D.acc, textAlign: al } }, '구역 제목'), foot(D.section === 'fill'), num(2, D.section === 'fill')),
    h('div.px-slide', { style: base }, h('div.px-h', { style: { color: '#' + D.acc, textAlign: al, borderColor: '#' + D.acc } }, '내용 슬라이드 제목'),
      h('ul.px-ul', { style: { color: '#' + D.ink } }, h('li', '첫째 항목'), h('li', '둘째 항목'), h('li', h('span', { style: { color: '#' + D.acc } }, '강조'), ' 셋째 항목')), foot(false), num(3, false)));
  return wrap;
}
export async function pptxSettingsDialog() {
  const body = h('div.px-wrap');
  const look = () => ({ ...PPTX_DEFAULTS, ...(settings.pptxLook || {}) });
  const setLook = (k, v) => { settings.pptxLook = { ...look(), [k]: v }; saveSettings(); draw(); };
  const seg = (k, opts, cur, onSet) => h('div.seg', opts.map(([v, l]) => h('button.seg-btn', { type: 'button', role: 'radio', 'aria-checked': String(cur === v), onclick: () => onSet(v) }, l)));
  const draw = async () => {
    const L = look();
    const custom = await idb.get('pptxTemplate').catch(() => null);
    const designRow = h('div.mg-line', h('b', '디자인'), seg('d', [[false, '루루 기본 (발표 모드와 같은 모양)'], [true, custom ? `내 템플릿: ${custom.name}` : '내 템플릿(아직 없음)']], !!settings.pptxUseCustom, (v) => { if (v && !custom) { toast('먼저 ‘내 템플릿 넣기’로 .pptx를 넣으세요', { kind: 'warn' }); return; } settings.pptxUseCustom = v; saveSettings(); draw(); }));
    const parts = [designRow];
    if (!settings.pptxUseCustom) {
      parts.push(miniPreview(),
        h('div.mg-line', h('b', '강조색'), h('div.px-colors', ACCENTS.map(([c, n]) => h('button.px-color' + (L.accent.toUpperCase() === c ? '.on' : ''), { type: 'button', title: n, style: { background: c }, onclick: () => setLook('accent', c) })),
          h('input', { type: 'color', value: L.accent, title: '직접 고르기', onchange: (e) => setLook('accent', e.target.value.toUpperCase()) }))),
        h('div.mg-line', h('b', '바탕'), seg('bg', [['white', '흰색'], ['ivory', '아이보리'], ['dark', '어두운']], L.bg, (v) => setLook('bg', v))),
        h('div.mg-line', h('b', '글꼴'), seg('font', [['맑은 고딕', '맑은 고딕'], ['Pretendard', 'Pretendard'], ['나눔고딕', '나눔고딕'], ['Noto Sans KR', 'Noto Sans KR']], L.font, (v) => setLook('font', v))),
        h('div.mg-line', h('b', '크기'), seg('size', [['16x9', '16:9'], ['4x3', '4:3']], L.size, (v) => setLook('size', v)), h('b', ' 글자'), seg('scale', [['S', '작게'], ['M', '보통'], ['L', '크게']], L.scale, (v) => setLook('scale', v))),
        h('div.mg-line', h('b', '제목 정렬'), seg('align', [['left', '왼쪽'], ['center', '가운데']], L.align, (v) => setLook('align', v)), h('b', ' 구역 슬라이드'), seg('section', [['fill', '색 채움'], ['plain', '바탕색']], L.section, (v) => setLook('section', v))),
        h('div.mg-line', h('b', '꾸밈'), h('label.check', h('input', { type: 'checkbox', checked: L.band, onchange: (e) => setLook('band', e.target.checked) }), h('span', '표지 아래 색 띠')), h('label.check', h('input', { type: 'checkbox', checked: L.numbers, onchange: (e) => setLook('numbers', e.target.checked) }), h('span', '쪽 번호')), h('label.check', h('input', { type: 'checkbox', checked: L.date, onchange: (e) => setLook('date', e.target.checked) }), h('span', '날짜'))),
        h('label.pr-name', h('span', '바닥글'), h('input.field', { type: 'text', value: L.footer, placeholder: '예: 주식회사 아리드리 · 대외비', onchange: (e) => setLook('footer', e.target.value) })),
        h('p.muted.small', '이 디자인은 발표 모드(F5)에도 그대로 쓰입니다.'));
    } else {
      let layouts = []; try { layouts = readLayouts(new Uint8Array(custom.bytes)); } catch {}
      const auto = pickLayouts(layouts, {}), prefs = settings.pptxLayouts || {};
      const sel = (k, label) => h('label.pr-name', h('span', label), h('select.field', { onchange: (e) => { const p = { ...(settings.pptxLayouts || {}) }; if (e.target.value) p[k] = e.target.value; else delete p[k]; settings.pptxLayouts = p; saveSettings(); } }, h('option', { value: '' }, `자동 (${auto[k] ? auto[k].name : '없음'})`), layouts.map(l => h('option', { value: l.name, selected: prefs[k] === l.name }, l.name))));
      parts.push(h('div.dt-label', '쓰임새별 레이아웃'), sel('title', '표지'), sel('section', '구역 머리'), sel('content', '내용'), sel('titleOnly', '표·그림'));
    }
    parts.push(
      h('div.inline',
        h('button.btn.small', { type: 'button', onclick: () => { const inp = h('input', { type: 'file', accept: '.pptx,.potx', style: { display: 'none' } }); inp.onchange = async () => { const f = inp.files && inp.files[0]; inp.remove(); if (!f) return; const b = new Uint8Array(await f.arrayBuffer()); try { if (!readLayouts(b).length) throw new Error('레이아웃이 없습니다'); } catch (e) { toast('템플릿으로 쓸 수 없는 파일입니다: ' + e.message, { kind: 'error' }); return; } await idb.set('pptxTemplate', { name: f.name, bytes: b }); settings.pptxUseCustom = true; settings.pptxLayouts = {}; saveSettings(); toast(`‘${f.name}’을 내 템플릿으로 넣었습니다`, { kind: 'ok' }); draw(); }; document.body.append(inp); inp.click(); } }, '내 템플릿 넣기(.pptx)…'),
        h('button.btn.small', { type: 'button', onclick: () => exportFile('루루에디터_기본템플릿.pptx', new Blob([defaultTemplate()]), 'application/vnd.openxmlformats-officedocument.presentationml.presentation') }, '빈 템플릿 받기…'),
        custom ? h('button.btn.small', { type: 'button', onclick: async () => { await idb.set('pptxTemplate', null); settings.pptxUseCustom = false; settings.pptxLayouts = {}; saveSettings(); draw(); } }, '내 템플릿 지우기') : null),
      h('div.dt-label', '슬라이드 나누기'),
      h('div.mg-line', h('b', '새 슬라이드'), seg('split', [['h2', '## 제목마다 (# 은 구역)'], ['h1', '# 제목마다']], settings.pptxSplit || 'h2', (v) => { settings.pptxSplit = v; saveSettings(); draw(); })),
      h('div.mg-line', h('b', '한 장 분량'), seg('ml', [[0, '나누지 않음 (발표 모드처럼)'], [6, '6줄'], [9, '9줄'], [12, '12줄']], settings.pptxMaxLines ?? 0, (v) => { settings.pptxMaxLines = v; saveSettings(); draw(); })),
      h('div.mg-line', h('b', '표 한 장'), seg('mr', [[0, '나누지 않음'], [6, '6행'], [10, '10행'], [15, '15행']], settings.pptxMaxRows ?? 0, (v) => { settings.pptxMaxRows = v; saveSettings(); draw(); })),
      h('p.muted.small', '첫 # 제목은 표지(아래 문단 1~2줄은 부제), ##은 내용 슬라이드 제목, 그 뒤 #은 구역, ###은 굵은 줄, 표·그림·순서도는 한 장씩, --- 는 나누기. ‘나누지 않음’이면 발표 모드처럼 한 제목이 한 장이고, 넘치는 장은 글자를 줄여 맞춥니다. 줄 수를 고르면 넘칠 때 ‘(계속)’ 장으로 나눕니다.'));
    body.replaceChildren(...parts);
  };
  await draw();
  await dialog({ title: 'PPTX 디자인·나누기', className: 'px-dialog', body, buttons: [{ label: '닫기', value: true, primary: true }] });
}
