import { TOKENS, CATS, contrastReport, suggestFix, isHex, buildTokens, contrast, deriveVars } from './themes.js';
import { allThemes, themeById, customThemes, saveCustomThemes, chooseTheme, currentTheme, effectiveThemeId, setPreviewTokens, applySettings, applyTheme, presetInstalled, WIDTH_MODES, LINE_CHARS, DENSITIES } from './appearance.js';
import { settings, saveSettings, DEFAULTS, FONT_PRESETS, TOOL_ORDER, ls } from './store.js';
import { MODELS, MODEL_ORDER, modelKeyOf, isModelReady } from './dictation/models.js';
import { PROVIDERS, PROVIDER_ORDER, loadKeys, saveKeys, cloudConfig, cloudTranscribe } from './dictation/cloud.js';
import { RT, RT_ORDER, rtConfig, rtOpen } from './dictation/realtime.js';
import { printColorPicker, captionPicker } from './preview.js';
const import_captionPicker = () => captionPicker();
const import_printColorPicker = () => printColorPicker();
import { commands, runCommand, setSetting, keysOf, rebuildKeyMap, registerCommand } from './commands.js';
import { favorites, saveFavorites, clearHistory, loadFavorite, applyFindDefaults, F } from './find.js';
import { emit, activeDoc, newUntitled, getBackups, reconfigureAll } from './core.js';
import { TOOLS } from './ui.js';
import { h, dialog, toast, keyLabel, keyName, isMac, promptBox, confirmBox, fmtNum, debounce, uid } from './util.js';
import { icon } from './icons.js';
import { TOKEN_KINDS } from './syntax.js';

const VERSION = '0.18.1';
let shell = null, content = null, current = 'appearance';
const SECTIONS = [
  ['appearance', '외관', 'palette'], ['edit', '편집', 'type'], ['find', '찾기·바꾸기', 'search'], ['file', '파일', 'file'], ['keys', '단축키', 'keyboard']
];

// ---------- 공용 조각 ----------
const row = (label, control, hint) => h('div.set-row', h('div.set-label', h('span', label), hint ? h('small', hint) : null), h('div.set-control', control));
const seg = (options, value, onPick, label) => h('div.seg', { role: 'radiogroup', 'aria-label': label },
  options.map(([v, l]) => h('button.seg-btn', { type: 'button', role: 'radio', 'aria-checked': String(String(value) === String(v)), onclick: () => { onPick(v); rerender(); } }, l)));
const toggle = (key, label, { reconfig = true, hint } = {}) => h('label.switch-row', h('span', label, hint ? h('small', hint) : null),
  h('input.switch', { type: 'checkbox', role: 'switch', checked: !!settings[key], onchange: (e) => setSetting(key, e.target.checked, { reconfig }) }));
const select = (key, options, { conv = (x) => x, reconfig = false, after } = {}) => h('select.field', { 'aria-label': key, onchange: (e) => { setSetting(key, conv(e.target.value), { reconfig }); if (after) after(); } },
  options.map(([v, l]) => h('option', { value: String(v), selected: String(settings[key]) === String(v) }, l)));
const section = (title, ...kids) => h('section.set-sec', h('h3', title), ...kids);
function rerender() { if (content) renderSection(current); }

// 실시간 전사 설정 줄들
function rtRows() {
  const pv = RT[settings.rtProvider] ? settings.rtProvider : 'openai';
  const R = RT[pv];
  const nat = window.luluNative;
  const status = h('span.muted.stt-status', nat ? '' : '웹판에서는 실시간 받아쓰기를 쓸 수 없습니다. 설치판에서 쓰세요.');
  const keyBox = h('div.stt-keys');
  (async () => {
    const k = await loadKeys(R.keyStore);
    const i = h('input.field', { type: 'password', value: k.key || '', placeholder: R.keyHint, autocomplete: 'off', spellcheck: 'false', 'aria-label': '실시간 API 키' });
    let t; i.addEventListener('input', () => { clearTimeout(t); t = setTimeout(async () => { k.key = i.value.trim(); const r = await saveKeys(R.keyStore, k); status.textContent = r && r.encrypted ? '키를 운영체제 암호 저장소로 암호화해 보관했습니다' : '키를 이 ' + (nat ? '컴퓨터' : '브라우저') + '에 보관했습니다'; }, 400); });
    const eye = h('button.btn.small', { type: 'button', onclick: () => { i.type = i.type === 'password' ? 'text' : 'password'; eye.textContent = i.type === 'password' ? '보기' : '숨기기'; } }, '보기');
    keyBox.replaceChildren(h('div.inline.stt-key', i, eye));
  })();
  const testBtn = h('button.btn.small', { type: 'button', disabled: !nat, onclick: async () => {
    testBtn.disabled = true; status.textContent = '연결 시험 중…';
    try {
      const cfg = await rtConfig(settings);
      if (!cfg.key) throw new Error('키를 먼저 넣어 주세요');
      const res = await new Promise((resolve) => {
        let s2 = null, done = false;
        const end = (v) => { if (done) return; done = true; if (s2) s2.stop(); resolve(v); };
        rtOpen(cfg, (ev) => { if (ev.type === 'ready') end({ ok: true }); else if (ev.type === 'error' && ev.fatal) end({ ok: false, msg: ev.message }); })
          .then((x) => { s2 = x; if (done) x.stop(); else { const z = new Int16Array(1600); for (let k = 0; k < 3; k++) x.audio(z); } })
          .catch((e) => end({ ok: false, msg: e.message || String(e) }));
        setTimeout(() => end({ ok: false, msg: '응답이 없습니다(8초) — 인터넷 연결이나 키를 확인하세요' }), 8000);
      });
      status.textContent = res.ok ? '연결됨 — 실시간 받아쓰기를 쓸 수 있습니다' : '연결 실패: ' + res.msg;
    } catch (e) { status.textContent = '연결 실패: ' + e.message; }
    testBtn.disabled = false;
  } }, '연결 시험');
  return [
    row('서비스', h('select.field', { 'aria-label': '실시간 음성 인식 서비스', onchange: (e) => { setSetting('rtProvider', e.target.value); rerender(); } }, RT_ORDER.map(k => h('option', { value: k, selected: k === pv }, RT[k].label))),
      { openai: '말하는 도중에 글자가 나오고, 말을 멈추면 문장이 확정됩니다. 문장 단위 OpenAI와 같은 키를 씁니다.', gemini: '말하는 도중의 글자를 바로 보여 주고, 쉼에서 다듬은 문장으로 확정합니다. 한 번 연결은 약 10분이며 끊기면 자동으로 다시 잇습니다.', clova: '한국어에 강하고 단어 단위로 바로 들어옵니다. 네이버 클라우드 CLOVA Speech의 Basic(장문 인식) 플랜이 있어야 하며, 무료 플랜은 실시간을 지원하지 않습니다.' }[pv]),
    row('키', keyBox),
    R.models.length ? row('모델', h('div.inline', h('input.field', { type: 'text', list: 'rt-models', value: (settings.rtModels || {})[pv] || R.model, 'aria-label': '실시간 모델', oninput: (e) => { settings.rtModels = { ...(settings.rtModels || {}), [pv]: e.target.value.trim() }; saveSettings(); } }), h('datalist#rt-models', R.models.map(m => h('option', { value: m }))))) : null,
    pv === 'openai' ? row('반응 속도', seg([['minimal', '가장 빠름'], ['low', '빠름'], ['medium', '보통'], ['high', '정확하게']], settings.rtDelay || 'low', (v) => setSetting('rtDelay', v), '반응 속도'), '빠를수록 글자가 일찍 나오고, 정확하게를 고르면 조금 늦게 나오지만 덜 틀립니다.') : null,
    pv === 'gemini' ? row('글 다듬기', seg([['SMART', '군말 빼고 다듬기'], ['VERBATIM', '말한 그대로']], settings.rtMode || 'SMART', (v) => setSetting('rtMode', v), '글 다듬기'), '다듬기는 "음, 어" 같은 군말과 말 더듬은 부분을 빼고 숫자·목록을 정리해 줍니다.') : null,
    row('용어 힌트', h('textarea.field.stt-prompt', { rows: 2, placeholder: '예: 기술가치평가, 로보틱스연구소, 정션메드, NRL', 'aria-label': '용어 힌트', oninput: (e) => { settings.sttPrompt = e.target.value; saveSettings(); } }, settings.sttPrompt || ''), '쉼표로 적은 고유명사·전문용어를 더 잘 알아듣게 합니다(세 서비스 모두).'),
    row('', h('div.inline', testBtn, status))
  ].filter(Boolean);
}

// 외부 음성 인식 API 설정 줄들
function cloudRows() {
  const pv = PROVIDERS[settings.sttProvider] ? settings.sttProvider : 'openai';
  const P = PROVIDERS[pv];
  const keyBox = h('div.stt-keys');
  const status = h('span.muted.stt-status');
  const nat = window.luluNative;
  (async () => {
    const k = await loadKeys(pv);
    const inp = (field, label, ph) => {
      const i = h('input.field', { type: 'password', value: k[field] || '', placeholder: ph, autocomplete: 'off', spellcheck: 'false', 'aria-label': label });
      let t; i.addEventListener('input', () => { clearTimeout(t); t = setTimeout(async () => { k[field] = i.value.trim(); const r = await saveKeys(pv, k); status.textContent = r && r.encrypted ? '키를 운영체제 암호 저장소로 암호화해 보관했습니다' : '키를 이 ' + (nat ? '컴퓨터' : '브라우저') + '에 보관했습니다'; }, 400); });
      const eye = h('button.btn.small', { type: 'button', onclick: () => { i.type = i.type === 'password' ? 'text' : 'password'; eye.textContent = i.type === 'password' ? '보기' : '숨기기'; } }, '보기');
      return h('div.inline.stt-key', P.twoKeys ? h('span.stt-key-label', label) : null, i, eye);
    };
    keyBox.replaceChildren(...(P.twoKeys ? [inp('keyId', 'Client ID', 'Client ID'), inp('key', 'Client Secret', 'Client Secret')] : [inp('key', 'API 키', P.keyHint)]));
  })();
  const models = settings.sttModels || {};
  const testBtn = h('button.btn.small', { type: 'button', onclick: async () => {
    testBtn.disabled = true; status.textContent = '연결 시험 중…';
    try {
      const cfg = await cloudConfig(settings);
      if (!cfg.key) throw new Error('API 키를 먼저 넣어 주세요');
      const a = new Float32Array(16000); for (let i = 0; i < a.length; i++) a[i] = (Math.random() * 2 - 1) * 0.002;
      const t = await cloudTranscribe(cfg, a, { lang: 'korean' });
      status.textContent = `연결됨 — 서비스가 응답했습니다${t ? ` (“${t.slice(0, 30)}”)` : ''}`;
    } catch (e) { status.textContent = '연결 실패: ' + e.message; }
    testBtn.disabled = false;
  } }, '연결 시험');
  return [
    row('서비스', h('select.field', { 'aria-label': '음성 인식 서비스', onchange: (e) => { setSetting('sttProvider', e.target.value); rerender(); } }, PROVIDER_ORDER.map(k => h('option', { value: k, selected: k === pv }, PROVIDERS[k].label + (PROVIDERS[k].web === false && !nat ? ' — 설치판 전용' : '')))),
      { openai: '한국어가 잘 되고 문장부호까지 넣어 줍니다. gpt-4o-mini-transcribe가 값이 싸고 빠릅니다.', groq: 'Whisper large-v3-turbo를 매우 빠르게 돌려 줍니다. 값이 싼 편입니다.', google: 'Google Cloud 콘솔에서 Speech-to-Text API를 켜고 API 키를 만들어 넣습니다.', clova: '네이버 클라우드 콘솔의 CLOVA Speech Recognition(CSR) Client ID·Secret을 넣습니다. 설치판에서만 됩니다.', custom: 'OpenAI와 같은 방식(/audio/transcriptions)을 쓰는 다른 서비스 주소를 넣습니다.' }[pv]),
    row(P.twoKeys ? '키' : 'API 키', keyBox),
    pv === 'custom' ? row('주소', h('input.field', { type: 'url', value: settings.sttBase || '', placeholder: 'https://…/v1', 'aria-label': '서비스 주소', oninput: (e) => { settings.sttBase = e.target.value.trim(); saveSettings(); } })) : null,
    P.models.length || pv === 'custom' ? row('모델', h('div.inline', h('input.field', { type: 'text', list: 'stt-models', value: models[pv] || P.model, 'aria-label': '모델', oninput: (e) => { settings.sttModels = { ...(settings.sttModels || {}), [pv]: e.target.value.trim() }; saveSettings(); } }), h('datalist#stt-models', P.models.map(m => h('option', { value: m }))))) : null,
    row('용어 힌트', h('textarea.field.stt-prompt', { rows: 2, placeholder: '예: 기술가치평가, 로보틱스연구소, 정션메드, NRL', 'aria-label': '용어 힌트', oninput: (e) => { settings.sttPrompt = e.target.value; saveSettings(); } }, settings.sttPrompt || ''), '자주 나오는 고유명사·전문용어를 쉼표로 적으면 더 정확히 받아 적습니다(OpenAI·Groq·Google).'),
    row('', h('div.inline', testBtn, status))
  ].filter(Boolean);
}

// 받아쓰기 엔진 고르기: 4종 라디오 + 내려받은 용량·지우기
function modelPicker() {
  const sizes = {};
  const box = h('div.model-list', { role: 'radiogroup', 'aria-label': '받아쓰기 엔진' });
  const draw = () => {
    const cur = modelKeyOf(settings);
    box.replaceChildren(...MODEL_ORDER.map(k => {
      const M = MODELS[k];
      const have = sizes[M.id];
      const ready = isModelReady(settings, k) || have > 0;
      const dots = (n) => '●'.repeat(n) + '○'.repeat(5 - n);
      return h('div.model-item' + (cur === k ? '.on' : ''),
        h('button.model-pick', { type: 'button', role: 'radio', 'aria-checked': String(cur === k), onclick: () => { setSetting('dictationModel', k); draw(); } },
          h('span.model-radio'),
          h('span.model-body',
            h('span.model-name', M.label, h('em', ' ' + M.size), k === 'base' ? h('b.model-badge', '기본') : null, ready ? h('b.model-badge.ok', '받음') : null),
            h('span.model-desc', M.desc),
            h('span.model-meter', h('span', '속도 ' + dots(M.speed)), h('span', '정확도 ' + dots(M.acc))))),
        ready && window.luluNative && window.luluNative.modelDelete ? h('button.btn.small.model-del', { type: 'button', title: '내려받은 엔진 파일 지우기', onclick: async () => { await window.luluNative.modelDelete(M.id); const ok = settings.dictationModelsOk || {}; delete ok[k]; if (k === 'turbo') settings.dictationModelOk = false; settings.dictationModelsOk = ok; saveSettings(); sizes[M.id] = 0; draw(); toast(`‘${M.label}’ 엔진을 지웠습니다 — 다음에 쓸 때 다시 내려받습니다`); } }, have ? `지우기 (${have > 1073741824 ? (have / 1073741824).toFixed(1) + 'GB' : Math.round(have / 1048576) + 'MB'})` : '지우기') : null);
    }));
  };
  draw();
  if (window.luluNative && window.luluNative.modelSizes) window.luluNative.modelSizes().then(o => { Object.assign(sizes, o); draw(); }).catch(() => {});
  return box;
}

export function openSettings(sec = 'appearance') {
  current = sec;
  const nav = h('nav.set-nav', { 'aria-label': '설정 분류' }, SECTIONS.map(([id, label, ic], i) =>
    h('button.set-nav-btn', { type: 'button', 'data-sec': id, 'aria-current': id === current ? 'page' : null, onclick: () => { current = id; nav.querySelectorAll('button').forEach(b => b.setAttribute('aria-current', b.dataset.sec === id ? 'page' : 'false')); renderSection(id); content.scrollTop = 0; } },
      icon(ic, 16), h('span', `${'①②③④⑤'[i]} ${label}`))));
  content = h('div.set-content');
  shell = h('div.set-shell', nav, content);
  renderSection(current);
  dialog({ title: '설정', body: shell, wide: true, className: 'settings', focusSel: '.set-nav-btn[aria-current="page"]', buttons: [{ label: '닫기', value: true, primary: true }] }).then(() => { setPreviewTokens(null); shell = content = null; });
}

function renderSection(id) {
  const build = { appearance: secAppearance, edit: secEdit, find: secFind, file: secFile, keys: secKeys }[id];
  content.replaceChildren(build());
}

// ================= ① 외관 =================
function themeCard(t) {
  const tk = t.tokens;
  const active = currentTheme().id === t.id;
  const fav = settings.favThemes.includes(t.id);
  const preview = h('div.tp', { style: { background: tk.editorBg, color: tk.text, borderColor: tk.border } },
    h('div.tp-bar', { style: { background: tk.toolbarBg, borderColor: tk.border } }, h('i', { style: { background: tk.accent } })),
    h('div.tp-body',
      h('div.tp-line', h('b', { style: { color: tk.text2 } }, '1'), h('span', '기술가치평가 보고서')),
      h('div.tp-line.cur', { style: { background: tk.activeLine } }, h('b', { style: { color: tk.text2 } }, '2'), h('span', '시장 ', h('mark', { style: { background: tk.selBg, color: tk.selText } }, '규모와 성장'), '률')),
      h('div.tp-line', h('b', { style: { color: tk.text2 } }, '3'), h('span', h('mark', { style: { background: tk.match, color: contrast(tk.text, tk.match) >= 4.5 ? tk.text : '#000' } }, '평가'), ' 기준일')),
      h('div.tp-line', h('b', { style: { color: tk.text2 } }, '4'), h('span', { style: { color: tk.accent } }, '# 결론'))));
  const card = h('div.theme-card' + (active ? '.active' : ''),
    h('button.tc-main', { type: 'button', 'aria-pressed': String(active), title: t.name + (t.mood ? ' — ' + t.mood : ''), onclick: () => { chooseTheme(t.id); emit('settings'); rerender(); } },
      preview,
      h('span.tc-name', t.name, active ? h('span.tc-badge', icon('check', 12), '사용 중') : null),
      t.mood ? h('span.tc-mood', t.mood) : null),
    h('button.tc-star' + (fav ? '.on' : ''), { type: 'button', title: fav ? '즐겨찾기 해제' : '즐겨찾기', 'aria-label': (fav ? '즐겨찾기 해제: ' : '즐겨찾기: ') + t.name, 'aria-pressed': String(fav), onclick: () => {
      settings.favThemes = fav ? settings.favThemes.filter(x => x !== t.id) : [...settings.favThemes, t.id]; saveSettings(); rerender(); } }, icon('star', 14)),
    t.cat === 'custom' ? h('button.tc-edit', { type: 'button', title: '편집', 'aria-label': t.name + ' 편집', onclick: () => openThemeEditor(t.id) }, icon('settings', 14)) : null);
  return card;
}

function secAppearance() {
  const list = allThemes();
  const favs = list.filter(t => settings.favThemes.includes(t.id));
  const lightOpts = list.filter(t => t.cat !== 'dark' && !(t.cat !== 'light' && isDark(t))).map(t => [t.id, t.name]);
  const darkOpts = list.filter(t => isDark(t)).map(t => [t.id, t.name]);
  const grid = (items) => h('div.theme-grid', items.map(themeCard));
  return h('div',
    section('컬러 테마',
      row('테마 적용 방식', seg([['light', '라이트 모드 고정'], ['dark', '다크 모드 고정'], ['system', '시스템 설정에 따라 자동']], settings.themeMode, (v) => { setSetting('themeMode', v); }, '테마 적용 방식')),
      row('라이트일 때', select('lightTheme', lightOpts, { after: () => { applyTheme(); emit('settings'); rerender(); } })),
      row('다크일 때', select('darkTheme', darkOpts, { after: () => { applyTheme(); emit('settings'); rerender(); } })),
      favs.length ? [h('h4', '즐겨찾는 테마'), grid(favs)] : null,
      CATS.map(([cat, label]) => {
        const items = list.filter(t => t.cat === cat);
        if (cat === 'custom') return [h('h4', label), items.length ? grid(items) : null,
          h('div.inline', h('button.btn', { type: 'button', onclick: () => duplicateTheme() }, icon('palette', 15), h('span', '현재 테마 복제해서 만들기')),
            h('span.muted', '복제한 뒤 색을 하나씩 바꾸고 대비를 확인할 수 있습니다.'))];
        return items.length ? [h('h4', label), grid(items)] : null;
      })),
    section('화면 밀도',
      row('단추·탭·메뉴 간격', seg(Object.entries(DENSITIES), settings.density, (v) => setSetting('density', v), '화면 밀도'), '본문 글자 크기와 행간은 ‘편집’에서 따로 정합니다.')),
    section('도구 막대',
      toggle('toolbar', '도구 막대 표시', { reconfig: false }),
      row('단추 표시 방식', seg([['auto', '자동 (자주 쓰는 기능만 글자)'], ['icon', '아이콘만'], ['both', '아이콘과 글자']], settings.toolbarLabels, (v) => setSetting('toolbarLabels', v), '단추 표시 방식')),
      row('아이콘 모양', seg([['duo', '두 톤 (기본)'], ['line', '선 (예전)']], settings.iconStyle || 'duo', (v) => { setSetting('iconStyle', v); location.reload(); }, '아이콘 모양')),
      toolbarEditor()),
    section('상태 표시줄', toggle('statusBar', '상태 표시줄 표시', { reconfig: false })));
}
const isDark = (t) => contrast(t.tokens.editorBg, '#000000') < 4.6;

function toolbarEditor() {
  const listEl = h('div.tool-edit', { role: 'list' });
  const order = settings.toolbarOrder;
  order.forEach((id, i) => {
    const t = TOOLS[id]; if (!t) return;
    const shown = !settings.toolbarHidden.includes(id);
    listEl.append(h('div.tool-edit-row', { role: 'listitem' },
      h('label.check', h('input', { type: 'checkbox', checked: shown, onchange: (e) => { settings.toolbarHidden = e.target.checked ? settings.toolbarHidden.filter(x => x !== id) : [...settings.toolbarHidden, id]; saveSettings(); emit('settings'); } }), icon(t.icon, 16), h('span', t.label)),
      h('span.muted.small', t.right ? '오른쪽' : ''),
      h('button.icon.small', { type: 'button', title: '앞으로', 'aria-label': t.label + ' 앞으로', disabled: i === 0, onclick: () => move(i, -1) }, icon('up', 14)),
      h('button.icon.small', { type: 'button', title: '뒤로', 'aria-label': t.label + ' 뒤로', disabled: i === order.length - 1, onclick: () => move(i, 1) }, icon('down', 14))));
  });
  function move(i, d) { const o = [...settings.toolbarOrder]; [o[i], o[i + d]] = [o[i + d], o[i]]; settings.toolbarOrder = o; saveSettings(); emit('settings'); rerender(); }
  return h('div', listEl, h('button.btn.small', { type: 'button', onclick: () => { settings.toolbarOrder = [...TOOL_ORDER]; settings.toolbarHidden = [...DEFAULTS.toolbarHidden]; settings.toolbarLabels = 'auto'; saveSettings(); applySettings(); emit('settings'); rerender(); } }, '기본 배치 복원'));
}

// ---------- 사용자 정의 테마 ----------
function duplicateTheme() {
  const base = currentTheme();
  const t = { id: 'custom-' + uid(), name: base.name + ' 사본', base: base.id, tokens: { ...base.tokens } };
  customThemes.push(t); saveCustomThemes();
  openThemeEditor(t.id);
}
function openThemeEditor(id) {
  const t = customThemes.find(x => x.id === id);
  if (!t) return;
  const draft = { ...t.tokens };
  const nameIn = h('input.field', { type: 'text', value: t.name, 'aria-label': '테마 이름' });
  const report = h('div.contrast-report');
  const fields = h('div.token-grid');
  const live = () => { setPreviewTokens(draft); renderReport(); };
  const tokenRow = ([key, label]) => {
    const color = h('input.color', { type: 'color', value: draft[key].slice(0, 7), 'aria-label': label + ' 색' });
    const hex = h('input.field.hex', { type: 'text', value: draft[key], maxlength: 7, spellcheck: false, 'aria-label': label + ' HEX' });
    color.addEventListener('input', () => { draft[key] = color.value.toUpperCase(); hex.value = draft[key]; hex.classList.remove('bad'); live(); });
    hex.addEventListener('input', () => { const v = hex.value.trim(); if (isHex(v)) { draft[key] = (v.startsWith('#') ? v : '#' + v).toUpperCase(); color.value = draft[key].length === 7 ? draft[key] : color.value; hex.classList.remove('bad'); live(); } else hex.classList.add('bad'); });
    return h('label.token-row', { 'data-token': key }, color, h('span.token-label', label), hex);
  };
  const renderFields = () => fields.replaceChildren(...TOKENS.map(tokenRow));
  function renderReport() {
    const rows = contrastReport(draft);
    const fails = rows.filter(r => !r.ok);
    report.replaceChildren(
      h('div.report-head', fails.length ? h('span.bad', icon('alert', 15), ` 대비 기준 미달 ${fails.length}개`) : h('span.good', icon('check', 15), ' 모든 항목이 WCAG AA 대비 기준을 충족합니다')),
      h('table.contrast', h('tbody', rows.map(r => h('tr' + (r.ok ? '' : '.fail'),
        h('td', h('span.chip', { style: { background: r.bg, color: r.fg } }, '가A')),
        h('td', r.label),
        h('td.num', r.ratio.toFixed(2) + ':1'),
        h('td', r.ok ? h('span.good', icon('check', 13), ' 통과') : h('span.bad', icon('alert', 13), ` ${r.need}:1 필요`)),
        h('td', r.ok ? null : h('button.btn.small', { type: 'button', onclick: () => { draft[r.key] = suggestFix(draft, r); renderFields(); live(); } }, '추천 색 적용')))))));
  }
  renderFields(); live();
  const body = h('div.theme-editor',
    h('div.inline', h('span', '이름'), nameIn),
    h('p.muted', '색을 바꾸면 화면 전체에 바로 미리 보입니다. 저장하지 않고 닫으면 원래대로 돌아갑니다.'),
    h('div.te-cols', fields, report));
  dialog({
    title: '사용자 정의 테마', body, wide: true, className: 'theme-dialog',
    // 편집 창 자체는 원래 색을 유지해서 미리보기 중에도 읽을 수 있게
    onOpen: (box) => { const fixed = deriveVars(currentTheme().tokens).vars; for (const [k, v] of Object.entries(fixed)) box.style.setProperty(k, v); box.style.color = fixed['--ink']; box.parentElement.classList.add('see-through'); },
    buttons: [
      { label: '삭제', value: 'delete', danger: true },
      { label: '기본값 복원', value: 'reset' },
      { label: '취소', value: null },
      { label: '저장하고 적용', value: 'save', primary: true }
    ]
  }).then(async (r) => {
    setPreviewTokens(null);
    if (r === 'save') {
      t.name = nameIn.value.trim() || t.name; t.tokens = { ...draft }; saveCustomThemes(); chooseTheme(t.id); toast(`‘${t.name}’ 테마를 저장했습니다`, { kind: 'ok' });
    } else if (r === 'reset') {
      const base = themeById(t.base);
      t.tokens = { ...(base ? base.tokens : buildTokens({ bg: '#FFFFFF', text: '#202733', accent: '#3468D8' })) }; saveCustomThemes(); openThemeEditor(t.id); return;
    } else if (r === 'delete') {
      if (await confirmBox('테마 삭제', `‘${t.name}’ 테마를 삭제할까요?`, '삭제', true)) {
        customThemes.splice(customThemes.indexOf(t), 1); saveCustomThemes();
        settings.favThemes = settings.favThemes.filter(x => x !== t.id);
        if (settings.lightTheme === t.id) settings.lightTheme = 'pure-white';
        if (settings.darkTheme === t.id) settings.darkTheme = 'slate-dark';
        saveSettings();
      }
    }
    applyTheme(); emit('settings');
    if (content) rerender(); else openSettings('appearance');
  });
}

// ================= ② 편집 =================
function fontOptions(group) {
  return Object.entries(FONT_PRESETS).filter(([, p]) => p.group === group).map(([k, p]) => [k, p.label + (presetInstalled(k) ? '' : ' (설치 안 됨 — 대체 글꼴)')]).concat([['custom', '직접 입력…']]);
}
function secEdit() {
  const custom = h('input.field', { type: 'text', value: settings.customFont, placeholder: '설치된 글꼴 이름 (예: 나눔바른고딕)', oninput: debounce((e) => setSetting('customFont', e.target.value.trim()), 300) });
  const localBtn = window.queryLocalFonts ? h('button.btn.small', { type: 'button', onclick: async () => {
    try {
      const fonts = await window.queryLocalFonts();
      const fams = [...new Set(fonts.map(f => f.family))].sort((a, b) => a.localeCompare(b, 'ko'));
      const sel = h('select.field', { size: 12, 'aria-label': '설치된 글꼴' }, fams.map(f => h('option', { value: f, style: { fontFamily: `"${f}"` } }, f)));
      const pick = await dialog({ title: '설치된 글꼴', body: sel, buttons: [{ label: '취소', value: null }, { label: '사용', value: () => sel.value, primary: true }] });
      if (pick) { setSetting('customFont', pick); if (settings.fontMode === 'mono') setSetting('monoFont', 'custom'); else setSetting('docFont', 'custom'); rerender(); }
    } catch { toast('글꼴 목록을 읽을 수 없습니다. 이름을 직접 입력하세요.', { kind: 'warn' }); }
  } }, '설치된 글꼴 목록에서 고르기') : null;
  const sizeOut = h('output', settings.fontSize + 'px');
  const lhOut = h('output', String(settings.lineHeight));
  const sample = h('div.font-sample', h('p', '본 평가는 정밀 가공 기술의 경제적 가치를 산정하기 위한 것이다. 평가 기준일은 2026년 10월 13일이며, 시장 규모는 연평균 8.4% 성장하고 있다.'), h('p', 'The quick brown fox jumps over the lazy dog. 0123456789 Il1| O0'));
  return h('div',
    section('글꼴',
      row('사용할 글꼴', seg([['doc', '문서 작성용 (가변폭)'], ['mono', '정렬·구조 확인용 (고정폭)']], settings.fontMode, (v) => setSetting('fontMode', v), '글꼴 종류'), '탭·공백 정렬이나 고정폭 데이터는 고정폭을 권장합니다. ' + keyLabel('Alt-Shift-KeyM') + '로 바로 전환합니다.'),
      row('문서 작성용', select('docFont', fontOptions('doc'), { after: rerender })),
      row('고정폭', select('monoFont', fontOptions('mono'), { after: rerender })),
      (settings.docFont === 'custom' || settings.monoFont === 'custom') ? row('직접 입력한 글꼴', h('div.inline', custom, localBtn)) : (localBtn ? row('다른 글꼴', localBtn) : null),
      sample),
    section('글자 크기와 행간',
      row('글자 크기', h('div.inline', h('input', { type: 'range', min: 11, max: 36, step: 1, value: settings.fontSize, 'aria-label': '글자 크기', oninput: (e) => { sizeOut.textContent = e.target.value + 'px'; setSetting('fontSize', +e.target.value); } }), sizeOut), '11~24px. 확대 비율(' + settings.zoom + '%)은 상태 표시줄에서 따로 조절합니다.'),
      row('행간 프리셋', seg([[1.35, '촘촘하게 1.35'], [1.5, '표준 1.5'], [1.65, '편안하게 1.65'], [1.8, '넉넉하게 1.8']], settings.lineHeight, (v) => setSetting('lineHeight', +v), '행간')),
      row('행간 직접 조절', h('div.inline', h('input', { type: 'range', min: 1.2, max: 2.4, step: 0.05, value: settings.lineHeight, 'aria-label': '행간', oninput: (e) => { lhOut.textContent = e.target.value; setSetting('lineHeight', +e.target.value); } }), lhOut), '한국어 장문은 1.6~1.7을 권장합니다.')),
    section('편집 너비',
      row('너비', seg(Object.entries(WIDTH_MODES).map(([k, v]) => [k, v.label]), settings.widthMode, (v) => setSetting('widthMode', v), '편집 너비'), '편안한 읽기: 줄 번호와 본문을 함께 가운데에, 한 줄 글자 수만큼의 폭으로. 창에 맞춤: 창 너비에 한 줄 글자 수가 꼭 차도록 글자 크기를 자동으로 키우거나 줄임(창 크기를 바꾸면 따라감). 전체 너비: 창 전체를 씀. 상태 표시줄을 클릭해도 바뀝니다.'),
      row('한 줄 글자 수', seg(LINE_CHARS.map(n => [n, n + '자']), settings.lineChars || 50, (v) => setSetting('lineChars', +v), '한 줄 글자 수'), '편안한 읽기와 창에 맞춤에서 한 줄에 들어갈 한글 글자 수입니다. 창에 맞춤에서 글자 수를 줄이면 글자가 커집니다.'),
      row('긴 줄 안내선', seg([[0, '끔'], [80, '80자'], [100, '100자'], [120, '120자']], settings.guideColumn, (v) => setSetting('guideColumn', +v), '긴 줄 안내선'), '고정폭 글꼴에서 가장 정확합니다.')),
    section('표시',
      h('div.switch-grid',
        toggle('wrap', '자동 줄바꿈'), toggle('lineNumbers', '줄 번호'), toggle('math', '수식 쓰기: $…$ · $$…$$ (미리보기·PDF·HWPX·워드)', { reconfig: false }), toggle('paraClickCopy', '줄 번호를 누르면 고르고 바로 복사', { reconfig: false, hint: '누르기: 단락(빈 줄 사이). 제목 줄을 누르면 그 장 전체. Ctrl+누르기: 제목 아래 본문만. Alt+누르기: 한 줄. Shift+누르기: 늘려 고르기. 끄면 고르기만 합니다.' }), toggle('activeLine', '현재 줄 강조'),
        toggle('showWhitespace', '공백·탭 문자 표시'), toggle('showEol', '줄 끝 문자 표시'), toggle('indentGuides', '들여쓰기 안내선'),
        toggle('mdHighlight', '마크다운·HTML 구문 강조'), toggle('spellcheck', '맞춤법 밑줄 (브라우저)')),
      h('p.muted', '표시 설정은 화면에만 적용되며 파일 내용은 바뀌지 않습니다.'),
      toggle('looseHeading', '띄어쓰기 없는 #도 제목으로 보기', { hint: '마크다운 표준은 # 뒤에 한 칸을 띄어야 제목이지만, #제목처럼 붙여 써도 제목으로 봅니다' }),
      row('태그별 강조', h('div.syn-chips', TOKEN_KINDS.map(([k, label]) => { const on = !(settings.synOff || []).includes(k); return h('button.syn-chip', { type: 'button', 'aria-pressed': String(on), onclick: () => { setSetting('synOff', on ? [...(settings.synOff || []), k] : settings.synOff.filter(x => x !== k)); rerender(); } }, h('span.syn-sample.tok.tok-' + k, label)); })), '마크다운·HTML 문서에서 종류마다 강조를 켜고 끕니다.'),
      row('탭 크기', select('tabSize', [[2, '2칸'], [4, '4칸'], [8, '8칸']], { conv: Number, reconfig: true }))));
}

// ================= ③ 찾기·바꾸기 =================
function secFind() {
  return h('div',
    section('기본 검색 옵션',
      toggle('findRemember', '마지막에 쓴 검색 옵션 기억', { reconfig: false, hint: '끄면 아래 기본값으로 시작합니다' }),
      row('기본 검색 방식', select('findDefaultMode', [['normal', '기본 (입력한 그대로)'], ['extended', '확장 문자 (\\n \\t 해석)'], ['regex', '정규표현식']], { after: () => { applyFindDefaults(); } })),
      toggle('findDefaultCase', '대소문자 구분을 기본으로', { reconfig: false }),
      toggle('findDefaultWord', '전체 단어 일치를 기본으로', { reconfig: false })),
    section('검색 결과 표시',
      row('강조 방식', seg([['fill', '배경 채우기'], ['outline', '테두리'], ['underline', '굵은 밑줄']], settings.matchStyle, (v) => setSetting('matchStyle', v), '강조 방식'), '선택 영역과 다른 색으로 표시되며, 현재 결과는 더 진하게 구분됩니다.'),
      h('div.match-sample', { 'data-style': settings.matchStyle }, '본 ', h('span.s-match', '평가'), '는 정밀 가공 기술의 ', h('span.s-cur', '평가'), ' 결과이며 ', h('span.s-sel', '선택한 글자'), '와 구분됩니다.'),
      toggle('resultsAutoOpen', '‘목록’을 누르면 결과 패널 자동으로 열기', { reconfig: false })),
    section('바꾸기',
      toggle('previewBeforeReplaceAll', '모두 바꾸기 전에 항상 미리보기', { reconfig: false, hint: '꺼져 있어도 ‘변경 미리보기’ 단추로 언제든 확인할 수 있습니다' })),
    section('즐겨찾기와 기록',
      h('div.inline', h('button.btn', { type: 'button', onclick: () => runCommand('favorites') }, icon('star', 15), h('span', '검색 즐겨찾기 관리')), h('button.btn', { type: 'button', onclick: () => clearHistory() }, '검색 기록 지우기'))));
}

// ================= ④ 파일 =================
function secFile() {
  const d = activeDoc();
  return h('div',
    section('새 파일',
      row('기본 인코딩', select('newFileEncoding', [['utf-8', 'UTF-8 (권장)'], ['utf-8-bom', 'UTF-8 BOM'], ['euc-kr', 'EUC-KR (CP949)']]), '열어서 수정하는 기존 파일은 원래 인코딩을 그대로 유지합니다.'),
      row('줄바꿈 형식', select('newFileEol', [['LF', 'LF (macOS·리눅스)'], ['CRLF', 'CRLF (Windows)']]))),
    section('받아쓰기',
      row('받아쓰는 곳', seg([['local', '이 컴퓨터 (무료)'], ['cloud', '외부 API · 문장 단위'], ['realtime', '외부 API · 실시간']], settings.dictationSource || 'local', (v) => setSetting('dictationSource', v), '받아쓰는 곳'),
        { local: '음성이 컴퓨터 밖으로 나가지 않습니다. 느리면 더 가벼운 엔진을 고르거나 외부 API를 쓰세요.', cloud: '말을 멈출 때마다 그 문장의 음성을 서비스로 보내 글자로 받습니다. 쓴 만큼 요금이 나옵니다.', realtime: '말하는 동안 소리를 계속 보내고, 말하는 대로 글자가 바로 나옵니다. 켜 둔 시간만큼 요금이 나옵니다(설치판 전용).' }[settings.dictationSource || 'local']),
      ...((settings.dictationSource || 'local') === 'realtime' ? rtRows() : (settings.dictationSource || 'local') === 'cloud' ? cloudRows() : [
        row('엔진', modelPicker(), '작을수록 빠르고 가볍지만 한국어 정확도는 낮아집니다. 반응이 느리면 한 단계 작은 엔진을 고르세요. 엔진을 바꾸면 처음 한 번 내려받습니다.'),
        toggle('dictationGPU', '정밀 엔진은 그래픽 처리 장치(GPU)로 실행', { hint: '정밀 엔진에만 해당합니다. 끄면 CPU로만 실행합니다(매우 느림). 나머지 엔진은 항상 CPU로 실행합니다.' })]),
      (settings.dictationSource || 'local') !== 'local' ? row('키 옮기기', h('div.inline', h('button.btn.small', { type: 'button', onclick: () => import('./keyfile-ui.js').then(m => m.exportKeysDialog()) }, '암호 걸어 내보내기…'), h('button.btn.small', { type: 'button', onclick: () => import('./keyfile-ui.js').then(async m => { if (await m.importKeysDialog()) rerender(); }) }, '키 파일 가져오기…')), '여러 컴퓨터에 설치할 때 키를 암호로 잠근 파일(.lulukey) 하나로 옮깁니다. 이 파일은 끌어다 놓거나 ‘열기’로 열어도 됩니다.') : null,
      row('언어', seg([['korean', '한국어'], ['english', '영어'], ['auto', '자동 감지']], settings.dictationLang || 'korean', (v) => setSetting('dictationLang', v), '받아쓰기 언어')),
      row('문장 나누는 쉼', seg([[500, '0.5초'], [700, '0.7초'], [1000, '1초'], [1500, '1.5초']], settings.dictationSilenceMs || 700, (v) => setSetting('dictationSilenceMs', +v), '쉼 길이'), '말을 이만큼 멈추면 그때까지 말한 것을 받아 적어 넣습니다. 외부 API는 0.5초로 짧게 잡으면 더 빨리 들어옵니다.'),
      row('한 번에 넣는 최대 길이', seg([[6, '6초'], [10, '10초'], [15, '15초'], [25, '25초']], settings.dictationMaxSec || 10, (v) => setSetting('dictationMaxSec', +v), '최대 길이'), '쉬지 않고 길게 말해도 이 시간이 되면 그 끝 1.5초 안의 가장 조용한 곳에서 잘라 먼저 넣습니다. 짧을수록 빨리 들어오고, 길수록 문장이 매끄럽습니다.'),
      (settings.dictationSource || 'local') !== 'realtime' ? row('말하는 중 미리 보기', seg([[0, '끄기'], [1500, '1.5초마다'], [2000, '2초마다'], [3000, '3초마다']], settings.dictationPreview ?? ((settings.dictationSource || 'local') === 'cloud' ? 0 : 2000), (v) => setSetting('dictationPreview', +v), '미리 보기'), (settings.dictationSource || 'local') === 'cloud' ? '말하는 동안 지금까지의 말을 미리 받아 커서 자리에 흐리게 보여 줍니다. 외부 API는 미리 볼 때마다 요금이 더 나오므로 기본은 꺼져 있습니다.' : '말하는 동안 지금까지의 말을 미리 받아 커서 자리에 흐리게 보여 줍니다(음성 키보드처럼). 확정되면 진한 글자로 바뀝니다. 컴퓨터가 느리면 3초나 끄기로.') : null),
    section('내보내기 (HWPX·DOCX·구글독스용 복사)',
      window.luluNative ? toggle('openAfterExport', 'HWPX·워드·PDF로 저장한 뒤 바로 열기', { reconfig: false, hint: '저장이 끝나면 한글·PDF 보기·워드처럼 그 파일 종류의 기본 프로그램으로 바로 엽니다. 내보내기 단추 창에서도 켜고 끌 수 있습니다.' }) : null,
      row('PDF·인쇄 색', h('div', import_printColorPicker()), 'PDF로 저장·인쇄·여러 문서 묶기·메일머지 PDF에 쓰는 색입니다. ‘미리보기 색’은 지금 테마의 제목·표·인용 색을 흰 바탕에 그대로 씁니다(어두운 테마일 때는 짝이 되는 밝은 테마 색).'),
      row('표·그림 캡션', h('div', import_captionPicker()), '내보낼 때 표·그림에 자동으로 붙는 번호 캡션입니다. 원문에 있던 “표 1. 제목”, “Figure 2. Title” 같은 줄은 캡션 제목으로 씁니다. ‘넣지 않음’이면 자동 캡션 없이 원문 그대로 나갑니다.'),
      row('캡션 위치', h('div.inline', h('span.muted', '표'), seg([['above', '위'], ['below', '아래']], settings.captionTablePos || 'above', (v) => setSetting('captionTablePos', v), '표 캡션 위치'), h('span.muted', '그림'), seg([['above', '위'], ['below', '아래']], settings.captionFigurePos || 'below', (v) => setSetting('captionFigurePos', v), '그림 캡션 위치'))),
      row('HWPX 스타일 유형', h('div.inline', h('button.btn.small', { type: 'button', onclick: () => import('./hwpxstyles.js').then(m => m.openHwpxStyles()) }, '스타일 유형…'), h('span.muted', '제목·본문·목록 단계·표마다 한글 스타일 이름과 목록 기호를 정해 유형으로 저장. JSON으로 내보내고 불러올 수 있음')), ),
      row('표·그림 너비', h('div.inline', h('input.field.num', { type: 'number', min: 80, max: 260, step: 1, value: settings.exportWidthMm || 155, oninput: (e) => { const n = +e.target.value; if (n >= 80 && n <= 260) setSetting('exportWidthMm', n); } }), h('span.muted', 'mm')), 'A4 기준 본문 폭과 같게 맞춥니다. 기본 155mm(좌우 여백 27.5mm).')),
    section('저장과 백업',
      row('자동 저장', select('autoSave', [[0, '끔'], [30, '입력을 멈추고 30초 뒤'], [60, '입력을 멈추고 1분 뒤'], [300, '입력을 멈추고 5분 뒤']], { conv: Number }), '디스크 파일과 연결된 문서만 저장합니다. 다른 프로그램이 바꾼 파일은 자동 저장하지 않습니다.'),
      toggle('backupOnSave', '저장할 때 이전 내용 백업', { reconfig: false, hint: '파일마다 최근 5개를 이 브라우저의 복구 저장소에 보관합니다' }),
      d ? h('button.btn.small', { type: 'button', onclick: () => runCommand('backups') }, `‘${d.name}’의 이전 저장본 보기`) : null),
    section('복원과 보호',
      toggle('restoreLast', '다시 열 때 마지막에 연 문서 복원', { reconfig: false, hint: '꺼도 저장하지 않은 내용은 항상 복구합니다' }),
      toggle('autoReloadClean', '다른 프로그램이 바꾼 파일 자동으로 다시 불러오기', { reconfig: false, hint: '저장하지 않은 변경이 있으면 덮어쓰지 않고 알려 드립니다' }),
      toggle('warnOnClose', '창을 닫을 때 저장하지 않은 문서가 있으면 경고', { reconfig: false })));
}

// ================= ⑤ 단축키 =================
const RESERVED = window.luluNative ? (isMac ? ['Mod-KeyQ', 'Mod-KeyH', 'Mod-KeyM'] : ['Alt-F4']) : isMac ? ['Mod-KeyQ', 'Mod-KeyH', 'Mod-KeyM', 'Mod-KeyN', 'Mod-KeyT', 'Mod-KeyW', 'Mod-Shift-KeyN', 'Mod-Shift-KeyT', 'Mod-Shift-KeyW', 'Mod-Tab'] : ['Mod-KeyN', 'Mod-KeyT', 'Mod-KeyW', 'Mod-Shift-KeyN', 'Mod-Shift-KeyT', 'Mod-Shift-KeyW', 'Mod-Tab', 'Mod-Shift-Tab', 'Alt-F4'];
const KEY_GROUPS = [
  ['파일', ['new', 'open', 'openFolder', 'save', 'saveAs', 'saveAll', 'close', 'nextTab', 'prevTab']],
  ['편집', ['dupLine', 'delLine', 'lineUp', 'lineDown', 'paraUp', 'paraDown', 'paraJoin']],
  ['찾기·이동', ['find', 'replace', 'findNext', 'findPrev', 'findInFiles', 'findAll', 'gotoLine', 'bmToggle', 'bmNamed', 'bmNext', 'bmPrev']],
  ['선택', ['selLine', 'selPara', 'selExpand', 'columnMode', 'nextOccur']],
  ['도구', ['sortAsc', 'unique', 'trimTrailing', 'unwrap', 'stats']],
  ['보기', ['toolbar', 'sidebar', 'splitH', 'splitV', 'focusMode', 'widthCycle', 'fontMode', 'wrap', 'whitespace', 'eolMarks', 'zoomIn', 'zoomOut', 'zoomReset', 'prefs']]
];
function secKeys() {
  const search = h('input.field', { type: 'search', placeholder: '기능 이름이나 키로 찾기', 'aria-label': '단축키 검색' });
  const body = h('div.key-list');
  const render = () => {
    const q = search.value.trim().toLowerCase();
    body.replaceChildren(...KEY_GROUPS.map(([g, ids]) => {
      const rows = ids.filter(id => commands[id]).filter(id => { const c = commands[id]; return !q || c.label.toLowerCase().includes(q) || keysOf(c).some(k => keyLabel(k).toLowerCase().includes(q)); })
        .map(id => keyRow(commands[id], render));
      return rows.length ? h('div.key-group', h('h4', g), rows) : null;
    }).filter(Boolean));
  };
  search.addEventListener('input', render);
  render();
  return h('div',
    section('단축키',
      h('p.muted', '‘변경’을 누른 뒤 원하는 키 조합을 누르세요. Esc는 취소, Backspace는 단축키 지우기입니다. 브라우저가 쓰는 키(새 창·새 탭·탭 닫기 등)는 지정할 수 없습니다.'),
      h('div.inline', search, h('button.btn.small', { type: 'button', onclick: () => { settings.keyOverrides = {}; saveSettings(); rebuildKeyMap(); emit('keys'); render(); toast('모든 단축키를 기본값으로 되돌렸습니다'); } }, '모두 기본값으로')),
      body));
}
function keyRow(c, rerenderKeys) {
  const keys = keysOf(c);
  const changed = Object.prototype.hasOwnProperty.call(settings.keyOverrides || {}, c.id);
  const kbd = h('span.key-current', keys.length ? keys.map(k => h('kbd', keyLabel(k))) : h('span.muted', '없음'));
  const btn = h('button.btn.small', { type: 'button', onclick: () => record(c, kbd, rerenderKeys) }, '변경');
  return h('div.key-row' + (changed ? '.changed' : ''), h('span.key-name', c.label), kbd, btn,
    changed ? h('button.btn.small.ghost', { type: 'button', onclick: () => { delete settings.keyOverrides[c.id]; saveSettings(); rebuildKeyMap(); emit('keys'); rerenderKeys(); } }, '기본값') : h('span.key-pad'));
}
function record(c, target, done) {
  target.replaceChildren(h('span.recording', '키를 누르세요…'));
  const onKey = async (e) => {
    if (e.isComposing) return;
    if (['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'Process'].includes(e.key)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    window.removeEventListener('keydown', onKey, true);
    if (e.key === 'Escape') { done(); return; }
    const ov = settings.keyOverrides = { ...(settings.keyOverrides || {}) };
    if (e.key === 'Backspace' || e.key === 'Delete') { ov[c.id] = ''; saveSettings(); rebuildKeyMap(); emit('keys'); done(); return; }
    const name = keyName(e);
    if (RESERVED.includes(name)) { toast(`${keyLabel(name)}는 브라우저나 운영체제가 쓰는 키라 지정할 수 없습니다`, { kind: 'warn' }); done(); return; }
    if (!/^(Mod|Ctrl|Alt|Meta)-/.test(name) && !/^(Shift-)?F\d+$/.test(name)) { toast('글자 입력과 겹치지 않도록 Ctrl·Alt·⌘ 조합이나 F키를 쓰세요', { kind: 'warn' }); done(); return; }
    const other = Object.values(commands).find(x => x !== c && keysOf(x).includes(name));
    if (other) {
      const ok = await confirmBox('이미 쓰는 단축키', `${keyLabel(name)}는 ‘${other.label}’에 지정되어 있습니다. ‘${c.label}’로 옮길까요?`, '옮기기');
      if (!ok) { done(); return; }
      ov[other.id] = keysOf(other).filter(k => k !== name)[0] || '';
    }
    ov[c.id] = name;
    saveSettings(); rebuildKeyMap(); emit('keys'); done();
    toast(`‘${c.label}’: ${keyLabel(name)}`, { kind: 'ok' });
  };
  window.addEventListener('keydown', onKey, true);
}

// ================= 기타 대화상자 =================
function favoritesDialog() {
  const list = h('div.fav-list');
  const render = () => {
    list.replaceChildren(...(favorites.length ? favorites.map((f, i) => h('div.fav-item',
      h('div.fav-main', h('b', f.name), h('code', `${f.find.replace(/\n/g, '↵')} → ${(f.replace || '(삭제)').replace(/\n/g, '↵')}`), h('span.muted', ({ normal: '기본', extended: '확장 문자', regex: '정규표현식' })[f.mode] + (f.caseSensitive ? ' · 대소문자' : '') + (f.wholeWord ? ' · 전체 단어' : ''))),
      h('button.btn.small', { type: 'button', onclick: () => { list.closest('.modal')._close(); loadFavorite(f); } }, '불러오기'),
      h('button.icon.small', { type: 'button', title: '위로', 'aria-label': '위로', disabled: i === 0, onclick: () => { favorites.splice(i - 1, 0, favorites.splice(i, 1)[0]); saveFavorites(); render(); } }, icon('up', 14)),
      h('button.icon.small', { type: 'button', title: '이름 바꾸기', 'aria-label': '이름 바꾸기', onclick: async () => { const n = await promptBox('즐겨찾기 이름', '이름', f.name); if (n) { f.name = n; saveFavorites(); render(); } } }, '✎'),
      h('button.icon.small', { type: 'button', title: '삭제', 'aria-label': '삭제', onclick: () => { favorites.splice(i, 1); saveFavorites(); render(); } }, icon('x', 14)))) : [h('p.muted', '저장된 즐겨찾기가 없습니다. 찾기·바꾸기의 고급 옵션에서 ‘현재 조건 저장’을 누르세요.')]));
  };
  render();
  dialog({ title: '검색 즐겨찾기', body: list, wide: true, buttons: [{ label: '기본 즐겨찾기 복원', value: 'reset' }, { label: '닫기', value: true, primary: true }] }).then(r => {
    if (r === 'reset') { ls.del('favorites'); toast('기본 즐겨찾기를 복원합니다'); setTimeout(() => location.reload(), 700); }
  });
}

async function backupsDialog() {
  const d = activeDoc();
  if (!d) return;
  const list = await getBackups(d);
  const body = list.length ? h('div.fav-list', list.map(b => h('div.fav-item',
    h('div.fav-main', h('b', new Date(b.t).toLocaleString('ko-KR')), h('span.muted', `${fmtNum(b.text.length)}자 · ${b.text.slice(0, 60).replace(/\n/g, ' ')}…`)),
    h('button.btn.small', { type: 'button', onclick: (e) => { e.currentTarget.closest('.modal')._close(); newUntitled(b.text, `${d.name} (백업 ${new Date(b.t).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })})`); } }, '새 탭으로 열기'))))
    : h('p.muted', '이 문서의 이전 저장본이 없습니다. 이 편집기에서 저장할 때마다 바로 앞 내용이 보관됩니다.');
  dialog({ title: `이전 저장본 — ${d.name}`, body, wide: true });
}

function helpDialog() {
  dialog({
    title: '루루에디터 v' + VERSION, wide: true, body: h('div.help', { html: `
      <p>TXT·마크다운 문서를 위한 개인용 텍스트 편집기입니다. 문서는 항상 일반 텍스트 파일로 저장되고, 테마·글꼴·줄 번호 같은 표시 설정은 파일 내용을 바꾸지 않습니다.</p>
      <h3>저장과 복구</h3>
      ${window.luluNative ? `<p>저장하지 않은 변경 내용, 열린 탭, 커서 위치, 책갈피는 입력할 때마다 프로그램의 복구 저장소에 보관되어, 프로그램이 멈추거나 그냥 닫아도 다시 실행하면 돌아옵니다. 파일은 원래 위치에 바로 저장되며, 저장 도중 문제가 생겨도 원본이 손상되지 않도록 임시 파일에 먼저 쓴 뒤 바꿔 끼웁니다.</p>` : `<p>저장하지 않은 변경 내용, 열린 탭, 커서 위치, 책갈피는 입력할 때마다 이 브라우저의 복구 저장소에 보관됩니다. 브라우저에서 사이트 데이터를 지우면 복구 저장소도 지워지므로 중요한 문서는 꼭 파일로 저장하세요.</p>
      <p>Chrome·Edge·Whale에서는 원래 파일에 바로 저장합니다. 브라우저를 다시 열면 보안 규칙 때문에 파일마다 한 번 ‘접근 허용’을 눌러야 디스크 확인·저장이 됩니다.</p>`}
      <h3>찾기·바꾸기</h3>
      <p>기본은 입력한 글자 그대로, <b>\\n</b> 단추를 켜면 \\n(줄바꿈)·\\t(탭)·\\\\(역슬래시)를 해석, <b>.*</b> 단추를 켜면 정규표현식입니다. 입력창 옆 줄바꿈 단추로 특수문자를 넣을 수 있습니다. 편집기 안에서 줄바꿈은 LF·CRLF·CR 형식과 관계없이 하나로 다루고 저장할 때 원래 형식으로 기록합니다.</p>
      <p>‘모두 바꾸기’는 실행 취소 한 번으로 되돌릴 수 있습니다. 폴더 범위로 바꾸면 열려 있지 않은 파일은 디스크에 바로 저장되고, 원본은 백업되어 ‘검색 &gt; 마지막 일괄 바꾸기 되돌리기’로 복원할 수 있습니다.</p>
      <h3>미리보기와 태그 강조</h3>
      <p>마크다운(.md)과 HTML(.html) 문서는 도구 막대의 ‘미리보기’(Alt+P)로 편집 창 옆에 결과를 볼 수 있습니다. 미리보기를 더블클릭하면 그 부분의 원문으로 이동하고, 위쪽 ‘구글독스용 복사’는 글자·제목·목록·표만 복사해 구글 문서에 붙여 넣으면 기본 스타일(제목 1, 제목 2 …)로 들어갑니다. HTML·PNG 저장도 할 수 있습니다. HTML 안의 스크립트는 ‘스크립트 실행’을 켤 때만 격리된 상태로 실행됩니다.</p>
      <p>‘태그 강조’ 단추에서 제목, 굵게, 링크, 코드, HTML 태그, 속성 같은 종류마다 색 강조를 켜고 끌 수 있습니다. 문서 형식은 상태 표시줄의 ‘텍스트·마크다운·HTML’을 눌러 바꿉니다.</p>
      <h3>테마와 화면</h3>
      <p>메뉴 막대 오른쪽 테마 단추나 ‘설정 &gt; 외관’에서 10가지 테마를 고르고, 현재 테마를 복제해 색을 직접 바꿀 수 있습니다. 색을 바꾸면 WCAG AA 대비 기준을 자동으로 점검합니다.</p>` })
  });
}

registerCommand('prefs', '설정…', () => openSettings('appearance'), { keys: 'Mod-Comma' });
registerCommand('themePicker', '컬러 테마 고르기…', () => openSettings('appearance'));
registerCommand('favorites', '검색 즐겨찾기 관리…', favoritesDialog);
registerCommand('clearHistory', '검색 기록 지우기', () => clearHistory());
registerCommand('shortcuts', '단축키 설정…', () => openSettings('keys'));
registerCommand('help', '도움말·정보', helpDialog);
registerCommand('backups', '이전 저장본 열기…', backupsDialog, { enabled: () => !!activeDoc() });
rebuildKeyMap();
