// 표기 흔들림 찾기: 같은 말이 띄어쓰기·붙임표·대소문자만 다르게 적힌 곳을 찾아 하나로 맞추기
import { settings, saveSettings } from '../store.js';
import { h, dialog, toast } from '../util.js';
import { activeView } from '../core.js';
import { uid } from './jsonio.js';

const PARTICLES = ['으로부터', '에서는', '에게서', '으로서', '으로써', '까지', '부터', '처럼', '보다', '에서', '에게', '으로', '하고', '은', '는', '이', '가', '을', '를', '의', '에', '와', '과', '로', '도', '만'];
// 낱말 끝 조사 떼기(영문·숫자 뒤에 붙은 조사는 늘, 한글 낱말은 남는 글자가 둘 이상일 때)
function stripParticle(w) {
  for (const p of PARTICLES) {
    if (!w.endsWith(p) || w.length <= p.length) continue;
    const stem = w.slice(0, -p.length), last = stem[stem.length - 1];
    if (/[A-Za-z0-9]/.test(last) || stem.replace(/[^가-힣]/g, '').length >= 2) return stem;
  }
  return w;
}
const norm = (s) => s.toLowerCase().replace(/[\s\-‐–·.・_]/g, '');
// 순수 함수: [{ forms: [{text, n}], key }] — 같은 말로 보이는데 적힌 모양이 둘 이상인 묶음
export function findVariants(text) {
  const clean = text.replace(/```[\s\S]*?```/g, ' ').replace(/https?:\/\/\S+/g, ' ');
  const tokRe = /[A-Za-z0-9가-힣]+(?:[-‐·.][A-Za-z0-9가-힣]+)*/g;
  const toks = []; let m;
  while ((m = tokRe.exec(clean))) { const t = stripParticle(m[0]); toks.push({ t, i: m.index, e: m.index + m[0].length, full: m[0] }); }
  const groups = new Map();
  const add = (form) => { if (form.replace(/[^A-Za-z0-9가-힣]/g, '').length < 3) return; const k = norm(form); if (/^\d+$/.test(k)) return; let g = groups.get(k); if (!g) groups.set(k, g = new Map()); g.set(form, (g.get(form) || 0) + 1); };
  toks.forEach((tk, j) => {
    add(tk.t);
    const nx = toks[j + 1];
    if (nx && tk.t === tk.full && clean.slice(tk.e, nx.i) === ' ') add(tk.t + ' ' + nx.t);   // 두 낱말 붙여 쓴 꼴과 비교(앞 낱말에 조사가 없을 때)
  });
  const out = [];
  for (const [key, g] of groups) {
    const forms = [...g.entries()].map(([text, n]) => ({ text, n }));
    if (forms.length < 2) continue;
    // 띄어 쓴 두 낱말 꼴은 붙여 쓴 꼴이 실제로 있을 때만
    if (forms.every(f => f.text.includes(' '))) continue;
    // 조사 차이만 있는 흔한 경우는 다른 열쇠라 여기 오지 않음. 대소문자만 다른 영어 낱말은 3자 이상만
    forms.sort((a, b) => b.n - a.n || a.text.length - b.text.length);
    out.push({ key, forms });
  }
  // 두 낱말 꼴이 한 번도 안 쓰인 묶음(붙여 쓴 꼴만 여러 모양)은 그대로 둠
  return out.filter(g => g.forms.reduce((a, f) => a + f.n, 0) >= 2).sort((a, b) => b.forms.reduce((x, f) => x + f.n, 0) - a.forms.reduce((x, f) => x + f.n, 0));
}
export async function variantsDialog() {
  const v = activeView(); if (!v) return;
  const text = v.state.doc.toString();
  const groups = findVariants(text);
  if (!groups.length) { toast('표기가 흔들리는 곳을 찾지 못했습니다'); return; }
  const pick = groups.map(g => ({ on: true, to: g.forms[0].text }));
  const rows = groups.map((g, i) => h('div.vr-row',
    h('input', { type: 'checkbox', checked: true, 'aria-label': '맞추기', onchange: (e) => { pick[i].on = e.target.checked; } }),
    h('div.vr-forms', g.forms.map(f => h('label.mg-radio', h('input', { type: 'radio', name: 'vr' + i, checked: f.text === pick[i].to, onchange: () => { pick[i].to = f.text; } }), h('span', h('code', f.text), h('small.muted', ` ${f.n}번`)))))));
  const r = await dialog({ title: `표기 흔들림 ${groups.length}가지`, className: 'vr-dialog',
    body: h('div.vr-wrap', h('p.muted.small', '같은 말이 띄어쓰기·붙임표·대소문자만 다르게 적힌 것들입니다. 맞출 모양(기본은 가장 많이 쓴 것)을 고르세요. 다른 뜻인 것은 체크를 끄면 그대로 둡니다.'), h('div.vr-list', rows)),
    buttons: [{ label: '닫기', value: false }, { label: '바꾸기 목록에 저장', value: 'save' }, { label: '모두 맞추기', value: 'apply', primary: true }] });
  if (!r) return;
  const pairs = [];
  groups.forEach((g, i) => { if (pick[i].on) for (const f of g.forms) if (f.text !== pick[i].to) pairs.push([f.text, pick[i].to]); });
  if (!pairs.length) return;
  if (r === 'save') {
    const lists = settings.replaceLists || (settings.replaceLists = []);
    let l = lists.find(x => x.name === '표기 통일'); if (!l) lists.push(l = { id: uid('rl'), name: '표기 통일', rows: [] });
    for (const [a, b] of pairs) if (!l.rows.some(x => x.find === a)) l.rows.push({ find: a, repl: b, regex: false, cs: true });
    saveSettings(); toast(`바꾸기 목록 ‘표기 통일’에 ${pairs.length}줄을 넣었습니다 (Alt+Shift+R)`, { kind: 'ok' });
    return;
  }
  // 긴 꼴부터 바꿔 짧은 꼴이 먼저 먹지 않게
  pairs.sort((a, b) => b[0].length - a[0].length);
  let out = text, n = 0;
  for (const [a, b] of pairs) { const re = new RegExp(`(?<![A-Za-z0-9가-힣])${a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9])`, 'g'); out = out.replace(re, () => { n++; return b; }); }
  if (out === text) return;
  v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: out }, userEvent: 'input' });
  toast(`${n}곳을 맞췄습니다 — Ctrl+Z로 되돌릴 수 있습니다`, { kind: 'ok' });
}
