// HWPX 내보내기 ‘스타일 유형’: 마크다운 요소마다 한글 스타일 이름을 직접 적고(없는 이름이면 새로 만듦),
// 목록 단계별 기호와 표 테두리까지 묶어 ‘유형’으로 여러 개 저장한다. JSON 파일로 내보내고 불러올 수 있다.
import { settings, saveSettings } from './store.js';
import { h, dialog, toast, promptBox } from './util.js';
import { listStyles, STYLE_KINDS, DEFAULT_BULLETS } from './export/hwpx.js';
import { emit, exportFile } from './core.js';

export const BORDER_LABEL = { all: '전체 실선', horizontal: '가로선만', none: '선 없음' };
export const LINE_RULES = [['line', '엔터 한 번 = 한 문단', '줄마다 따로 문단. 빈 줄은 몇 개든 넣지 않음(문단 간격은 스타일로)'], ['md', '마크다운 표준', '붙은 줄은 띄어쓰기로 이어 한 문단, 빈 줄이 있어야 문단이 나뉨'], ['raw', '원문 모양 그대로', '줄마다 따로 문단, 빈 줄도 그 개수만큼 빈 문단으로']];
const RULE_LABEL = Object.fromEntries(LINE_RULES.map(([k, l]) => [k, l]));
const FORMAT = 'lulu-hwpx-style';
const uid = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const clean = (p) => ({
  id: p.id || uid(),
  name: String(p.name || '이름 없는 유형').slice(0, 60),
  styles: Object.fromEntries(Object.entries(p.styles || {}).filter(([k, v]) => STYLE_KINDS.some(x => x[0] === k) && typeof v === 'string' && v.trim()).map(([k, v]) => [k, v.trim().slice(0, 60)])),
  bullets: (Array.isArray(p.bullets) && p.bullets.length ? p.bullets : DEFAULT_BULLETS).slice(0, 3).map(b => String(b).slice(0, 4)),
  tableBorder: ['all', 'horizontal', 'none'].includes(p.tableBorder) ? p.tableBorder : 'all',
  lineRule: ['md', 'line', 'raw'].includes(p.lineRule) ? p.lineRule : 'line'
});

// 유형 목록(처음이면 예전 설정에서 옮겨 만듦)
export function profiles() {
  if (!Array.isArray(settings.hwpxProfiles) || !settings.hwpxProfiles.length) {
    const legacy = { ...(settings.hwpxStyleMap || {}) };
    if (legacy.li) { legacy.li1 = legacy.li2 = legacy.li3 = legacy.li; delete legacy.li; }
    settings.hwpxProfiles = [clean({ name: '기본 유형', styles: legacy, tableBorder: settings.tableBorder || 'all' })];
    settings.hwpxActive = settings.hwpxProfiles[0].id;
    saveSettings();
  }
  return settings.hwpxProfiles;
}
export function activeProfile() {
  const list = profiles();
  return list.find(p => p.id === settings.hwpxActive) || list[0];
}
export const hwpxStyleOpts = () => { const p = activeProfile(); return { styleMap: p.styles, bullets: p.bullets, tableBorder: p.tableBorder }; };
export const currentTableBorder = () => activeProfile().tableBorder || 'all';
export const currentBullets = () => activeProfile().bullets || DEFAULT_BULLETS;
export const currentLineRule = () => { const r = activeProfile().lineRule; return ['md', 'line', 'raw'].includes(r) ? r : 'line'; };
export function hwpxStyleSummary() {
  const p = activeProfile();
  const n = Object.keys(p.styles).length;
  return `유형: ${p.name} · ${RULE_LABEL[currentLineRule()]} · ${n ? `스타일 ${n}개` : '모두 바탕글'} · 표 ${BORDER_LABEL[p.tableBorder] || '전체 실선'}`;
}
const save = () => { saveSettings(); emit('settings'); };

// ---------- JSON ----------
function toJson(list) {
  return JSON.stringify({ format: FORMAT, version: 1, profiles: list.map(({ name, styles, bullets, tableBorder, lineRule }) => ({ name, styles, bullets, tableBorder, lineRule })) }, null, 2);
}
export function parseProfilesJson(text) {
  const j = JSON.parse(text);
  const arr = Array.isArray(j) ? j : Array.isArray(j.profiles) ? j.profiles : (j.styles ? [j] : null);
  if (!arr || !arr.length) throw new Error('루루 HWPX 스타일 유형 파일이 아닙니다');
  return arr.map(p => clean({ ...p, id: null }));
}
function uniqueName(name) {
  const names = new Set(profiles().map(p => p.name));
  if (!names.has(name)) return name;
  let k = 2; while (names.has(`${name} (${k})`)) k++;
  return `${name} (${k})`;
}
export function importProfiles(list) {
  const added = list.map(p => ({ ...p, id: uid(), name: uniqueName(p.name) }));
  settings.hwpxProfiles = [...profiles(), ...added];
  settings.hwpxActive = added[0].id;
  save();
  return added;
}
const fileName = (s) => s.replace(/[\\/:*?"<>|]+/g, '_');

// ---------- 창 ----------
export function openHwpxStyles() {
  const body = h('div.hs-wrap');
  const pickFile = () => new Promise((resolve) => {
    const inp = h('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' } });
    inp.onchange = async () => { const f = inp.files && inp.files[0]; inp.remove(); resolve(f ? await f.text() : null); };
    document.body.append(inp); inp.click();
  });
  const draw = () => {
    const list = profiles(); const cur = activeProfile();
    const known = [...new Set([...listStyles().map(s => s.name), ...list.flatMap(p => Object.values(p.styles))])];
    const set = (k, v) => { v = v.trim(); if (v && v !== '바탕글') cur.styles[k] = v; else delete cur.styles[k]; save(); };
    const rows = STYLE_KINDS.map(([k, label, ex]) => {
      const li = /^li[123]$/.test(k), lv = li ? +k[2] - 1 : -1;
      return h('tr',
        h('th', label), h('td', h('code', ex)),
        h('td', h('input.field', { type: 'text', list: 'hs-names', value: cur.styles[k] || '', placeholder: '바탕글', 'aria-label': label + ' 스타일 이름', oninput: (e) => set(k, e.target.value) })),
        h('td', li ? h('input.field.hs-bullet', { type: 'text', value: cur.bullets[lv] ?? DEFAULT_BULLETS[lv], 'aria-label': label + ' 기호', title: '이 단계 목록 앞에 붙일 기호(번호 목록은 번호 그대로)', oninput: (e) => { cur.bullets[lv] = e.target.value; save(); } }) : null));
    });
    body.replaceChildren(
      // 유형 고르기·관리
      h('div.hs-prof',
        h('label', { for: 'hs-prof-sel' }, '유형'),
        h('select.field#hs-prof-sel', { onchange: (e) => { settings.hwpxActive = e.target.value; save(); draw(); } }, list.map(p => h('option', { value: p.id, selected: p.id === cur.id }, p.name))),
        h('button.btn.small', { type: 'button', onclick: async () => { const n = await promptBox('새 유형', '유형 이름', `유형 ${list.length + 1}`); if (!n) return; const p = clean({ name: uniqueName(n.trim()) }); settings.hwpxProfiles = [...list, p]; settings.hwpxActive = p.id; save(); draw(); } }, '새 유형'),
        h('button.btn.small', { type: 'button', onclick: () => { const p = clean({ ...JSON.parse(JSON.stringify(cur)), id: null, name: uniqueName(cur.name + ' 복사본') }); settings.hwpxProfiles = [...list, p]; settings.hwpxActive = p.id; save(); draw(); } }, '복제'),
        h('button.btn.small', { type: 'button', onclick: async () => { const n = await promptBox('유형 이름 바꾸기', '새 이름', cur.name); if (!n || !n.trim()) return; cur.name = n.trim() === cur.name ? cur.name : uniqueName(n.trim()); save(); draw(); } }, '이름 바꾸기'),
        h('button.btn.small', { type: 'button', disabled: list.length < 2, title: list.length < 2 ? '유형이 하나뿐이면 지울 수 없습니다' : '', onclick: async () => {
          const ok = await dialog({ title: '유형 지우기', body: h('p', `‘${cur.name}’ 유형을 지울까요?`), buttons: [{ label: '취소', value: false }, { label: '지우기', value: true, primary: true }] });
          if (!ok) return; settings.hwpxProfiles = list.filter(p => p.id !== cur.id); settings.hwpxActive = settings.hwpxProfiles[0].id; save(); draw();
        } }, '지우기')),
      h('div.hs-prof.hs-io',
        h('button.btn.small', { type: 'button', onclick: async () => {
          const t = await pickFile(); if (t == null) return;
          try { const added = importProfiles(parseProfilesJson(t)); toast(`유형 ${added.length}개를 불러왔습니다: ${added.map(p => p.name).join(', ')}`, { kind: 'ok' }); draw(); }
          catch (e) { toast('불러오지 못했습니다: ' + e.message, { kind: 'error' }); }
        } }, 'JSON 불러오기…'),
        h('button.btn.small', { type: 'button', onclick: () => exportFile(`HWPX스타일_${fileName(cur.name)}.json`, toJson([cur]), 'application/json') }, '이 유형 JSON으로 저장…'),
        h('button.btn.small', { type: 'button', onclick: () => exportFile('HWPX스타일_전체유형.json', toJson(list), 'application/json') }, '전체 유형 JSON으로 저장…')),
      h('p.muted', '스타일 이름을 직접 적습니다. 비워 두면 ‘바탕글’입니다. 한글 기본 문서에 없는 이름이면 그 이름의 스타일을 새로 만들어 붙이므로, 쓰시는 서식 파일과 같은 이름을 적어 두면 붙여 넣을 때 그 서식의 스타일로 맞춰집니다.'),
      h('div.hs-section', h('b', '줄 나눔 규칙'), h('small.muted', ' — HWPX·워드·구글독스용 복사와 마크다운 미리보기에 같이 적용')),
      h('div.hs-rules', { role: 'radiogroup', 'aria-label': '줄 나눔 규칙' }, LINE_RULES.map(([v, label, desc]) => {
        const on = (cur.lineRule || 'line') === v;
        return h('button.hs-rule' + (on ? '.on' : ''), { type: 'button', role: 'radio', 'aria-checked': String(on), onclick: () => { cur.lineRule = v; save(); draw(); } },
          h('b', label + (v === 'line' ? ' (추천)' : '')), h('small', desc));
      })),
      h('datalist#hs-names', known.map(n => h('option', { value: n }))),
      h('table.hs-table', h('thead', h('tr', h('th', '요소'), h('th', '마크다운'), h('th', '스타일 이름'), h('th', '기호'))), h('tbody', rows)),
      h('p.muted.small', '목록 단계는 실제로 들여 쓴 칸 수로 나눕니다: ‘- ’는 1단계, 한 칸이라도 더 들여 쓴 ‘ - ’는 2단계, 그보다 더 들여 쓰면 3단계. 번호 목록(1. 2.)은 번호를 그대로 둡니다.'),
      h('div.hs-section', h('b', '표 테두리'), h('small.muted', ' — HWPX·워드·구글독스용 복사 공통, 선은 가장 얇은 검은 실선')),
      h('div.hs-borders', { role: 'radiogroup', 'aria-label': '표 테두리' }, ['all', 'horizontal', 'none'].map(v => {
        const on = (cur.tableBorder || 'all') === v;
        const cell = (r, c) => h('i', { style: { borderTop: v !== 'none' ? '1px solid currentColor' : '1px dashed transparent', borderBottom: v !== 'none' && r === 1 ? '1px solid currentColor' : '0', borderLeft: v === 'all' ? '1px solid currentColor' : '0', borderRight: v === 'all' && c === 2 ? '1px solid currentColor' : '0' } });
        return h('button.hs-border' + (on ? '.on' : ''), { type: 'button', role: 'radio', 'aria-checked': String(on), onclick: () => { cur.tableBorder = v; save(); draw(); } },
          h('span.hs-mini', [0, 1].map(r => [0, 1, 2].map(c => cell(r, c)))), h('span', BORDER_LABEL[v]));
      })));
  };
  draw();
  return dialog({ title: 'HWPX 스타일 유형', body, className: 'hs-dialog', buttons: [{ label: '닫기', value: true, primary: true }] })
    .then(() => toast(hwpxStyleSummary(), { ms: 2500 }));
}
