// AI 다듬기: 고른 글(없으면 문서 전체)에 저장해 둔 지시문을 적용 — OpenAI·Gemini(받아쓰기와 같은 키)
import { settings, saveSettings } from '../store.js';
import { h, dialog, toast } from '../util.js';
import { activeView } from '../core.js';
import { loadKeys, send } from '../dictation/cloud.js';
import { showDiff } from './diff.js';
import { saveJson, loadJson, uid } from './jsonio.js';

export const AI = {
  openai: { label: 'OpenAI', model: 'gpt-6-luna', models: ['gpt-6-luna', 'gpt-6.1-sol', 'gpt-5.6-luna'] },
  gemini: { label: 'Gemini', model: 'gemini-3.6-flash', models: ['gemini-3.6-flash', 'gemini-3.5-flash-lite'] }
};
const SYSTEM = '너는 한국어 문서 편집 도우미다. 요청한 작업을 한 결과 글만 출력한다. 앞뒤 설명, 인사, 따옴표, 마크다운 코드 블록을 붙이지 않는다. 원문에 없는 사실·숫자·고유명사를 지어내지 않는다. 원문의 줄바꿈 구조는 요청이 없으면 유지한다.';
export function prompts() {
  if (!Array.isArray(settings.aiPrompts) || !settings.aiPrompts.length) {
    settings.aiPrompts = [
      { id: 'ap-1', name: '맞춤법·띄어쓰기만', text: '맞춤법과 띄어쓰기만 고쳐라. 낱말·표현·문장 구조·내용은 바꾸지 마라.' },
      { id: 'ap-2', name: '개조식으로', text: '개조식으로 바꿔라. 항목마다 한 줄, 명사형 종결(~함·~됨·~필요), 문장 끝 마침표 없음.' },
      { id: 'ap-3', name: '명사형 종결로', text: '문장 끝을 명사형 종결(~임·~함·~됨) 또는 ‘~이다’로 바꿔라. ‘~합니다’ 종결을 쓰지 마라. 내용은 바꾸지 마라.' },
      { id: 'ap-4', name: '세 줄 요약', text: '핵심만 세 줄로 요약하라. 줄마다 한 문장, 명사형 종결.' },
      { id: 'ap-5', name: '쉬운 말로', text: '뜻은 그대로 두고 어려운 한자어·번역투를 쉬운 우리말로 바꿔라.' }
    ];
    saveSettings();
  }
  return settings.aiPrompts;
}
const provider = () => AI[settings.aiProvider] ? settings.aiProvider : 'openai';
const modelOf = (p) => (settings.aiModels || {})[p] || AI[p].model;

// 요청 만들기(순수 함수)·응답 읽기
export function buildAiRequest(p, key, model, instruction, text, base) {
  const user = `${instruction}\n\n[원문]\n${text}`;
  if (p === 'gemini') {
    const url = `${(base || 'https://generativelanguage.googleapis.com/v1beta').replace(/\/+$/, '')}/models/${encodeURIComponent(model)}:generateContent`;
    return { url, method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: new TextEncoder().encode(JSON.stringify({ system_instruction: { parts: [{ text: SYSTEM }] }, contents: [{ role: 'user', parts: [{ text: user }] }] })) };
  }
  const url = `${(base || 'https://api.openai.com/v1').replace(/\/+$/, '')}/chat/completions`;
  return { url, method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` }, body: new TextEncoder().encode(JSON.stringify({ model, messages: [{ role: 'system', content: SYSTEM }, { role: 'user', content: user }] })) };
}
export function readAiResponse(p, j) {
  let t = p === 'gemini' ? ((j.candidates || [])[0]?.content?.parts || []).map(x => x.text || '').join('') : (j.choices || [])[0]?.message?.content || '';
  t = String(t).replace(/^\s*```[a-z]*\n?|\n?```\s*$/g, '');
  return t.replace(/^\n+|\s+$/g, '');
}
async function runAi(instruction, text) {
  const p = provider(), keys = await loadKeys(p);
  if (!keys.key) throw new Error(`${AI[p].label} API 키가 없습니다 — 설정 > 파일 > 받아쓰기에서 넣거나 키 파일을 가져오세요`);
  const req = buildAiRequest(p, keys.key, modelOf(p), instruction, text, settings.aiTestUrl);
  const r = await send(req);
  let j = null; try { j = JSON.parse(r.text || '{}'); } catch {}
  if (r.status >= 400 || !j) { const m = j && (j.error && (j.error.message || j.error)); throw new Error((r.status === 401 || r.status === 403 ? 'API 키가 맞지 않거나 권한이 없습니다' : r.status === 429 ? '사용 한도·잔액이 부족하거나 요청이 많습니다' : `서비스 오류 ${r.status}`) + (m ? ` — ${String(m).slice(0, 140)}` : '')); }
  const out = readAiResponse(p, j);
  if (!out) throw new Error('빈 답이 왔습니다');
  return out;
}
// 지시문 고르기 → 실행 → 원문과 나란히 비교 → 바꾸기/아래에 넣기/복사
export async function aiPolish(anchor, popup) {
  const v = activeView(); if (!v) return;
  const s = v.state.selection.main;
  const whole = s.empty, from = whole ? 0 : s.from, to = whole ? v.state.doc.length : s.to;
  const text = v.state.sliceDoc(from, to);
  if (!text.trim()) { toast('다듬을 글이 없습니다', { kind: 'warn' }); return; }
  const pick = (instr, name) => go(instr, name);
  const list = prompts();
  const m = h('div.pop-menu', { role: 'menu' },
    h('div.pop-head', `AI 다듬기 — ${whole ? '문서 전체' : `고른 글 ${text.length}자`} · ${AI[provider()].label}`),
    ...list.map(pp => h('button.pop-item', { type: 'button', onclick: () => { m.remove(); pick(pp.text, pp.name); } }, h('span', pp.name))),
    h('div.menu-sep'),
    h('button.pop-item', { type: 'button', onclick: async () => { m.remove(); const ta = h('textarea.field', { rows: 3, placeholder: '예: 공문 투로 바꿔라 / 200자 이내로 줄여라' }); const ok = await dialog({ title: '직접 지시', body: ta, focusSel: 'textarea', buttons: [{ label: '취소', value: false }, { label: '실행', value: true, primary: true }] }); if (ok && ta.value.trim()) pick(ta.value.trim(), '직접 지시'); } }, h('span', '직접 지시…')),
    h('button.pop-item', { type: 'button', onclick: () => { m.remove(); managePrompts(); } }, h('span', '지시문·서비스 관리…')));
  popup(m, anchor || document.querySelector('.cm-cursor') || document.body);
  async function go(instr, name) {
    const p = provider();
    const ok = settings.sttConsent || {};
    if (!ok['ai-' + p]) {
      const yes = await dialog({ title: 'AI 다듬기 사용', body: h('div', h('p', `고른 글이 ${AI[p].label} 서버로 보내져 다듬어집니다. 요금은 서비스 기준으로 쓴 만큼 나옵니다.`), h('p', '공개 전 민감한 문서는 보내지 않도록 주의하세요.')), buttons: [{ label: '취소', value: false }, { label: '알겠습니다', value: true, primary: true }] });
      if (!yes) return; ok['ai-' + p] = true; settings.sttConsent = ok; saveSettings();
    }
    const busy = toast(`AI가 ‘${name}’ 하는 중…`, { ms: 60000 });
    let out;
    try { out = await runAi(instr, text); } catch (e) { busy && busy.remove && busy.remove(); document.querySelectorAll('.toast').forEach(t => { if (/하는 중…/.test(t.textContent)) t.remove(); }); toast('AI 다듬기 실패: ' + e.message, { kind: 'error', ms: 6000 }); return; }
    document.querySelectorAll('.toast').forEach(t => { if (/하는 중…/.test(t.textContent)) t.remove(); });
    const r = await showDiff(text, out, { title: `AI 다듬기 — ${name}`, left: '원문', right: 'AI 결과', buttons: [{ label: '닫기', value: false }, { label: '복사', value: 'copy' }, { label: '아래에 넣기', value: 'below' }, { label: '바꾸기', value: 'replace', primary: true }] });
    if (r === 'copy') { await navigator.clipboard.writeText(out); toast('결과를 복사했습니다'); }
    else if (r === 'below') { const at = to; v.dispatch({ changes: { from: at, insert: '\n\n' + out }, userEvent: 'input' }); }
    else if (r === 'replace') { if (v.state.sliceDoc(from, to) !== text) { toast('그사이 글이 바뀌어 바꾸지 않았습니다. ‘복사’를 쓰세요.', { kind: 'warn' }); return; } v.dispatch({ changes: { from, to, insert: out }, userEvent: 'input' }); toast('바꿨습니다 — Ctrl+Z로 원문', { ms: 1800 }); }
  }
}
export async function managePrompts() {
  const list = JSON.parse(JSON.stringify(prompts())); let cur = list[0];
  const body = h('div.ai-wrap');
  let prov = provider(); const models = { ...(settings.aiModels || {}) };
  const draw = () => {
    body.replaceChildren(
      h('div.inline', h('b', '서비스'), h('div.seg', Object.entries(AI).map(([k, a]) => h('button.seg-btn', { type: 'button', role: 'radio', 'aria-checked': String(prov === k), onclick: () => { prov = k; draw(); } }, a.label))),
        h('input.field', { type: 'text', list: 'ai-models', value: models[prov] || AI[prov].model, 'aria-label': '모델', style: { width: '210px' }, oninput: (e) => { models[prov] = e.target.value.trim(); } }), h('datalist#ai-models', AI[prov].models.map(m => h('option', { value: m })))),
      h('p.muted.small', '키는 받아쓰기에 넣은 OpenAI·Gemini 키를 그대로 씁니다.'),
      h('div.tp-two',
        h('div.tp-list', list.map(pp => h('button.tp-item' + (pp === cur ? '.on' : ''), { type: 'button', onclick: () => { cur = pp; draw(); } }, pp.name)),
          h('button.btn.small', { type: 'button', onclick: () => { const n = { id: uid('ap'), name: '새 지시문', text: '' }; list.push(n); cur = n; draw(); } }, '+ 새 지시문')),
        cur ? h('div.tpm-edit',
          h('label.pr-name', h('span', '이름'), h('input.field', { type: 'text', value: cur.name, oninput: (e) => { cur.name = e.target.value; } })),
          h('textarea.field.tpm-text', { rows: 8, oninput: (e) => { cur.text = e.target.value; } }, cur.text),
          h('div.inline', h('button.btn.small', { type: 'button', onclick: () => { const i = list.indexOf(cur); if (i > 0) { list.splice(i - 1, 0, list.splice(i, 1)[0]); draw(); } } }, '↑ 위로'), h('button.btn.small', { type: 'button', onclick: () => { list.splice(list.indexOf(cur), 1); cur = list[0]; draw(); } }, '지우기'),
            h('button.btn.small', { type: 'button', onclick: async () => { const it = await loadJson('lulu-ai-prompts'); if (it) { for (const x of it) list.push({ id: uid('ap'), name: String(x.name || '가져옴'), text: String(x.text || '') }); draw(); } } }, 'JSON 불러오기…'),
            h('button.btn.small', { type: 'button', onclick: () => saveJson('AI지시문.json', 'lulu-ai-prompts', list) }, 'JSON으로 저장…'))) : h('p.muted', '지시문이 없습니다')));
  };
  draw();
  const ok = await dialog({ title: 'AI 다듬기 — 지시문·서비스', className: 'tpm-dialog', body, buttons: [{ label: '취소', value: false }, { label: '저장', value: true, primary: true }] });
  if (!ok) return;
  settings.aiPrompts = list.filter(x => x.text.trim()).map(x => ({ ...x, name: x.name.trim() || '이름 없음' }));
  settings.aiProvider = prov; settings.aiModels = models; saveSettings();
}
