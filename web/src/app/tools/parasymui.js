// 문단기호 설정 창
import { settings, saveSettings } from '../store.js';
import { h, dialog } from '../util.js';
import { SYM_SETS, currentSet, indentUnit } from './parasym.js';

export async function paraSymDialog() {
  const body = h('div.ps-wrap');
  const seg = (opts, cur, on) => h('div.seg', opts.map(([v, l]) => h('button.seg-btn', { type: 'button', role: 'radio', 'aria-checked': String(cur === v), onclick: () => { on(v); draw(); } }, l)));
  const draw = () => {
    const set = currentSet(), u = indentUnit();
    const sample = set.levels.slice(0, 4).map((t, i) => h('div.ps-line', ' '.repeat(i * u) + t + ' ' + ['큰 항목', '중간 항목', '작은 항목', '세부 내용'][i]));
    body.replaceChildren(
      h('div.mg-line', h('b', '기호 묶음'), seg([...Object.entries(SYM_SETS).map(([k, v]) => [k, v.name]), ['custom', '사용자 지정']], settings.paraSymSet || 'gaejo', (v) => { settings.paraSymSet = v; saveSettings(); })),
      (settings.paraSymSet === 'custom') ? h('label.pr-name', h('span', '단계별 기호'), h('input.field', { type: 'text', value: settings.paraSymCustom || '◆ ▶ - ·', placeholder: '빈칸으로 나눠 단계 순서대로 — 예: ◆ ▶ - ·', onchange: (e) => { settings.paraSymCustom = e.target.value; saveSettings(); draw(); } })) : null,
      h('div.mg-line', h('b', '한 단계 들여쓰기'), seg([[1, '빈칸 1'], [2, '빈칸 2'], [4, '빈칸 4']], u, (v) => { settings.paraIndentUnit = +v; saveSettings(); })),
      h('label.check', h('input', { type: 'checkbox', checked: settings.paraSymAuto !== false, onchange: (e) => { settings.paraSymAuto = e.target.checked; saveSettings(); } }), h('span', 'Enter로 같은 기호 이어 쓰기, Tab·Shift+Tab으로 단계 바꾸기')),
      h('pre.ps-sample', ...sample),
      h('p.muted.small', 'Alt+Shift+O: 고른 줄에 문단기호 넣기/빼기 (들여쓴 만큼 단계가 정해짐). 기호 줄 끝에서 Enter를 누르면 같은 기호가 이어지고(번호는 다음 번호), 빈 항목에서 Enter를 누르면 한 단계 위로 나옵니다. 이미 적힌 □○-·①… 같은 기호 줄은 묶음과 상관없이 알아봅니다.'));
  };
  draw();
  await dialog({ title: '문단기호', className: 'ps-dialog', body, buttons: [{ label: '닫기', value: true, primary: true }] });
}
