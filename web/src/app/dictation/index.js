// 받아쓰기: 말을 멈출 때마다 한 문장씩 Whisper로 받아 적어 커서 위치에 넣는다(엔진은 설정에서 고름)
import WORKER_CODE from './worker-code.gen.js';
import { Segmenter, joinText } from './vad.js';
import { activeView, emit } from '../core.js';
import { settings, saveSettings } from '../store.js';
import { h, toast, dialog } from '../util.js';
import { icon } from '../icons.js';

import { MODELS, MODEL_ORDER, modelKeyOf, isModelReady } from './models.js';
import { PROVIDERS, cloudConfig, cloudTranscribe } from './cloud.js';
import { RT, rtAvailable, rtConfig, rtOpen, toInt16 } from './realtime.js';
import { setDictGhost } from './ghost.js';
const isCloud = () => settings.dictationSource === 'cloud';
const isRT = () => settings.dictationSource === 'realtime';
const engineLabel = () => isRT() ? (RT[settings.rtProvider] || RT.openai).label : isCloud() ? (PROVIDERS[settings.sttProvider] || PROVIDERS.openai).label.replace(/ \(.*\)$/, '') : curModel().label;
let CLOUD = null;
export const curModel = () => MODELS[modelKeyOf(settings)];
const ORT_VERSION = __ORT_VERSION_DEFINE__;
const native = window.luluNative || null;

const S = { state: 'idle', worker: null, ready: false, device: '', stream: null, ctx: null, node: null, seg: null, queue: [], busy: false, nextId: 1, pending: new Map(), panel: null, files: new Map(), err: '' };
export const isListening = () => S.state === 'listening';
const setState = (v) => { S.state = v; window.__lulu_dictState = v; };
export const dictationState = () => S.state;

// ---------- 일꾼(모델) ----------
function ensureWorker() {
  if (S.worker) return S.worker;
  const url = URL.createObjectURL(new Blob([WORKER_CODE], { type: 'text/javascript' }));
  S.worker = new Worker(url, { type: 'module' });
  S.worker.onmessage = (e) => onWorker(e.data);
  S.worker.onerror = (e) => { fail('받아쓰기 엔진을 시작하지 못했습니다: ' + (e.message || '알 수 없는 오류')); };
  return S.worker;
}
function onWorker(m) {
  if (m.type === 'progress') {
    if (m.file && m.total) S.files.set(m.file, { loaded: m.loaded || 0, total: m.total });
    if (m.status === 'done' && m.file && S.files.has(m.file)) { const f = S.files.get(m.file); f.loaded = f.total; }
    renderPanel();
  } else if (m.type === 'device') { S.device = m.device; renderPanel(); }
  else if (m.type === 'ready') {
    S.ready = true; S.device = m.device; S.loadedKey = S.loadingKey;
    const ok = settings.dictationModelsOk || (settings.dictationModelsOk = {});
    if (!ok[S.loadingKey]) { ok[S.loadingKey] = true; saveSettings(); }
    if (S.loadResolve) { S.loadResolve(); S.loadResolve = null; }
  } else if (m.type === 'result') {
    const p = S.pending.get(m.id); if (p) { S.pending.delete(m.id); p.resolve(m.text); }
  } else if (m.type === 'error') {
    if (m.stage === 'load') { if (S.loadReject) { S.loadReject(new Error(m.message)); S.loadReject = null; } }
    else { const p = S.pending.get(m.id); if (p) { S.pending.delete(m.id); p.reject(new Error(m.message)); } }
  }
}
// 엔진을 바꿨으면 일꾼을 새로 띄워 다른 엔진을 불러온다
function resetEngine() {
  try { S.worker && S.worker.terminate(); } catch {}
  S.worker = null; S.ready = false; S.loading = null; S.loadedKey = null; S.files.clear();
}
function loadEngine() {
  const key = modelKeyOf(settings);
  if (S.ready && S.loadedKey === key) return Promise.resolve();
  if (S.loadedKey && S.loadedKey !== key) resetEngine();
  if (S.loading) return S.loading;
  S.loadingKey = key;
  S.files.clear();
  S.loading = new Promise((resolve, reject) => {
    S.loadResolve = resolve; S.loadReject = reject;
    ensureWorker().postMessage({
      type: 'load', model: MODELS[key].id, gpuAllowed: !!MODELS[key].gpu, lang: settings.dictationLang === 'auto' ? null : (settings.dictationLang || 'korean'), preferGPU: settings.dictationGPU !== false,
      remoteHost: native && native.modelHost ? native.modelHost : undefined,
      wasmPaths: native && native.ortPath ? native.ortPath : `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/`,
      useBrowserCache: !native
    });
  }).finally(() => { S.loading = null; });
  return S.loading;
}
function transcribe(audio) {
  if (window.__lulu_dictationMock) return Promise.resolve(window.__lulu_dictationMock(audio));
  if (isCloud()) return cloudTranscribe(CLOUD, audio, { lang: settings.dictationLang === 'auto' ? null : (settings.dictationLang || 'korean'), prompt: settings.sttPrompt || '' });
  // 엔진은 한 번에 하나씩만 돌림(미리 보기와 확정 받아쓰기가 겹치지 않게)
  const run = () => { const id = S.nextId++; return new Promise((resolve, reject) => { S.pending.set(id, { resolve, reject }); S.worker.postMessage({ type: 'transcribe', id, audio, lang: settings.dictationLang === 'auto' ? null : (settings.dictationLang || 'korean') }, [audio.buffer]); }); };
  const p = (S.chain || Promise.resolve()).then(run, run);
  S.chain = p.catch(() => {});
  return p;
}

// ---------- 마이크 ----------
const WORKLET = `class P extends AudioWorkletProcessor{process(i){const c=i[0]&&i[0][0];if(c)this.port.postMessage(c.slice(0));return true}}registerProcessor('lulu-mic',P);`;
async function openMic() {
  if (native && native.micAccess) { const ok = await native.micAccess(); if (!ok) throw new Error('마이크 사용이 허용되지 않았습니다. 시스템 설정 > 개인정보 보호 및 보안 > 마이크에서 루루에디터를 켜 주세요.'); }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('이 환경에서는 마이크를 쓸 수 없습니다');
  S.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  S.ctx = new AudioContext({ sampleRate: 16000 });
  await S.ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' })));
  const src = S.ctx.createMediaStreamSource(S.stream);
  S.node = new AudioWorkletNode(S.ctx, 'lulu-mic');
  S.seg = new Segmenter({ sampleRate: S.ctx.sampleRate, silenceMs: settings.dictationSilenceMs || 700, maxMs: (settings.dictationMaxSec || 10) * 1000 });
  S.segNo = 0;
  S.node.port.onmessage = (e) => {
    if (S.rt) {
      S.rt.audio(toInt16(S.ctx.sampleRate === 16000 ? e.data : resample(e.data, S.ctx.sampleRate)));
      if (S.seg.push(e.data).length) S.rt.pause();   // 말을 멈추면 그 문장을 확정해 달라고 알림
      meter(); return;
    }
    const segs = S.seg.push(e.data);
    for (const s of segs) { S.segNo++; enqueue(S.ctx.sampleRate === 16000 ? s : resample(s, S.ctx.sampleRate)); }
    if (segs.length) setGhostText('');
    maybePreview();
    meter();
  };
  src.connect(S.node);
}
function resample(x, from) {
  const ratio = from / 16000, n = Math.floor(x.length / ratio), out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = x[Math.floor(i * ratio)];
  return out;
}
function closeMic() {
  try { setGhostText(''); } catch {}
  try { if (S.seg && !S.rt) { const last = S.seg.flush(); if (last) enqueue(last); } } catch {}
  try { S.node && S.node.disconnect(); } catch {}
  try { S.stream && S.stream.getTracks().forEach(t => t.stop()); } catch {}
  try { S.ctx && S.ctx.close(); } catch {}
  S.node = S.stream = S.ctx = null;
}

// ---------- 말하는 중 미리 보기: 지금 말하고 있는 조각을 몇 초마다 받아 적어 커서 자리에 흐리게 보여 줌 ----------
const previewEvery = () => { const v = settings.dictationPreview; if (v === 0 || v === false) return 0; if (v == null) return isCloud() ? 0 : 2000; return +v; };
function maybePreview() {
  const every = previewEvery();
  if (!every || !S.seg || !S.seg.speaking || S.previewing || S.busy || S.queue.length) return;
  const now = performance.now();
  if (now - (S.lastPreview || 0) < every || S.seg.curMs < 900) return;
  const a = S.seg.peek(); if (!a) return;
  S.lastPreview = now; S.previewing = true;
  const no = S.segNo, audio = S.ctx && S.ctx.sampleRate !== 16000 ? resample(a, S.ctx.sampleRate) : a;
  transcribe(audio).then((t) => {
    // 그 사이 조각이 끝나 확정 글이 들어갔으면 버림
    if (no === S.segNo && S.state === 'listening' && S.seg && S.seg.speaking) setGhostText(cleanText(t));
  }).catch(() => {}).finally(() => { S.previewing = false; });
}
function setGhostText(t) {
  if (!t && !S.ghost) return;
  const v = activeView();
  if (v) {
  const pos = v.state.selection.main.head;
  v.dispatch({ effects: setDictGhost.of(t ? { pos, text: t } : null) });
  }
  S.ghost = t || '';
  if (S.panel && !isRT()) { const el = S.panel.querySelector('.dict-live'); if (el) { el.textContent = t || '말하는 동안 받아 적은 글이 커서 자리에 흐리게 보입니다'; el.classList.toggle('empty', !t); } }
}
const cleanText = (t) => { t = (t || '').trim(); return (!t || HALLUCINATION.test(t) || /^[.\s…]+$/.test(t)) ? '' : t; };

// ---------- 순서대로 받아 적기 ----------
function enqueue(audio) { S.queue.push(audio); renderPanel(); pump(); }
async function pump() {
  if (S.busy) return;
  S.busy = true;
  while (S.queue.length) {
    const audio = S.queue.shift();
    renderPanel();
    try { insert(await transcribe(audio)); }
    catch (e) { toast('받아쓰기 오류: ' + e.message, { kind: 'error' }); }
  }
  S.busy = false;
  renderPanel();
  if (S.state === 'stopping') { setState('idle'); renderPanel(); emit('dictation'); }
}
// Whisper가 소리 없는 구간에서 지어내는 흔한 문구는 버림
const HALLUCINATION = /^(시청해\s*주셔서\s*감사합니다|구독과\s*좋아요|MBC\s*뉴스|자막\s*제공|감사합니다)[.!]?$/;
function insert(text) {
  setGhostText('');
  text = (text || '').trim();
  if (!text || HALLUCINATION.test(text) || /^[.\s…]+$/.test(text)) return;
  const v = activeView();
  if (!v) return;
  const sel = v.state.selection.main;
  const prev = sel.from > 0 ? v.state.sliceDoc(sel.from - 1, sel.from) : '';
  const ins = joinText(prev, text);
  v.dispatch({ changes: { from: sel.from, to: sel.to, insert: ins }, selection: { anchor: sel.from + ins.length }, userEvent: 'input.dictation', scrollIntoView: true });
}

// ---------- 시작·멈춤 ----------
export async function toggleDictation() {
  if (S.state === 'listening') return stop();
  if (S.state === 'loading' || S.state === 'stopping') return;
  if (isRT()) {
    if (!rtAvailable()) { toast('실시간 받아쓰기는 설치판에서만 됩니다. 웹판에서는 ‘외부 API (문장 단위)’를 쓰세요.', { kind: 'warn', ms: 5000 }); return; }
    S.rtCfg = await rtConfig(settings);
    const R = RT[S.rtCfg.provider];
    if (!S.rtCfg.key) { toast(`${R.label} 키가 없습니다. 설정 > 파일 > 받아쓰기에서 넣어 주세요.`, { kind: 'warn', ms: 5000 }); import('../settings.js').then(m => m.openSettings('file')); return; }
    const ok = settings.sttConsent || {};
    if (!ok['rt-' + S.rtCfg.provider]) {
      const go = await dialog({ title: '실시간 음성 인식 사용', body: h('div', h('p', `받아쓰는 동안 마이크 소리가 끊김 없이 ${R.label.replace(' 실시간', '')} 서버로 보내지고, 말하는 대로 글자가 돌아옵니다.`), h('p', '요금은 받아쓰기를 켜 둔 시간만큼 서비스 기준으로 나옵니다. 다 쓰면 꼭 멈추세요. 민감한 내용은 ‘이 컴퓨터’ 엔진을 쓰세요.')), buttons: [{ label: '취소', value: false }, { label: '알겠습니다, 시작', value: true, primary: true }] });
      if (!go) return;
      ok['rt-' + S.rtCfg.provider] = true; settings.sttConsent = ok; saveSettings();
    }
  } else if (isCloud() && !window.__lulu_dictationMock) {
    CLOUD = await cloudConfig(settings);
    const P = PROVIDERS[CLOUD.provider];
    if (!CLOUD.key || (P.twoKeys && !CLOUD.keyId)) { toast(`${P.label} API 키가 없습니다. 설정 > 파일 > 받아쓰기에서 넣어 주세요.`, { kind: 'warn', ms: 5000 }); import('../settings.js').then(m => m.openSettings('file')); return; }
    if (P.web === false && !window.luluNative) { toast(`${P.label}는 웹판에서 쓸 수 없습니다. 설치판에서 쓰거나 다른 서비스를 고르세요.`, { kind: 'warn', ms: 5000 }); return; }
    const ok = settings.sttConsent || {};
    if (!ok[CLOUD.provider]) {
      const go = await dialog({ title: '외부 음성 인식 사용', body: h('div', h('p', `말을 멈출 때마다 그 문장의 음성이 ${P.label} 서버로 보내져 글자로 바뀝니다.`), h('p', '요금은 그 서비스 기준으로 쓴 만큼 나옵니다. 공개 전 문서처럼 민감한 내용은 ‘이 컴퓨터’ 엔진을 쓰세요.')), buttons: [{ label: '취소', value: false }, { label: '알겠습니다, 시작', value: true, primary: true }] });
      if (!go) return;
      ok[CLOUD.provider] = true; settings.sttConsent = ok; saveSettings();
    }
  } else if (!isModelReady(settings, modelKeyOf(settings)) && !window.__lulu_dictationMock) {
    const M = curModel();
    const go = await dialog({
      title: '받아쓰기 엔진 내려받기',
      body: h('div', h('p', `처음 한 번 받아쓰기 엔진 ‘${M.label}’(Whisper ${M.id.split('whisper-')[1]})을 내려받습니다. ${M.size}이고 인터넷이 필요합니다.`),
        h('p', '받은 뒤에는 인터넷 없이 동작하고, 음성은 이 컴퓨터 밖으로 나가지 않습니다.'),
        h('p.muted', '엔진은 설정 > 파일 > 받아쓰기에서 바꾸거나 지울 수 있습니다. ' + (native ? '' : '웹판은 브라우저 저장소에 보관하며, 사이트 데이터를 지우면 다시 내려받습니다.'))),
      buttons: [{ label: '취소', value: false }, { label: '내려받고 시작', value: true, primary: true }]
    });
    if (!go) return;
  }
  try {
    S.err = '';
    setState('loading'); renderPanel(); emit('dictation');
    if (!window.__lulu_dictationMock && !isCloud() && !isRT()) await loadEngine();
    if (isRT()) { S.interim = new Map(); S.rtReady = false; S.rtFailed = false; const rt = await rtOpen(S.rtCfg, onRtEvent); if (S.rtFailed) { rt.stop(); return; } S.rt = rt; }
    await openMic();
    if (isRT() && S.rtFailed) { closeMic(); return; }   // 여는 사이에 키 오류 등으로 끊김
    setState('listening'); renderPanel(); emit('dictation');
    const v = activeView(); if (v) v.focus();
  } catch (e) {
    closeMic();
    if (S.rt) { S.rt.stop(); S.rt = null; }
    fail(e.message || String(e));
  }
}
function stop() {
  if (S.rt) {   // 실시간: 마지막 문장을 확정받고 닫음
    const rt = S.rt;
    rt.pause(); closeMic(); S.rt = null; S.rtClosing = rt;
    setState('stopping'); renderPanel(); emit('dictation');
    clearTimeout(S.rtTimer);
    S.rtTimer = setTimeout(finishRT, S.interim && S.interim.size ? 4000 : 2500);
    return;
  }
  closeMic();
  setState(S.busy || S.queue.length ? 'stopping' : 'idle');
  renderPanel(); emit('dictation');
}
function finishRT() {
  clearTimeout(S.rtTimer);
  if (S.rtClosing) { S.rtClosing.stop(); S.rtClosing = null; }
  if (S.interim) S.interim.clear();
  if (S.state === 'stopping') { setState('idle'); renderPanel(); emit('dictation'); }
}
function onRtEvent(ev) {
  if (ev.type === 'ready') { S.rtReady = true; renderPanel(); return; }
  if (ev.type === 'interim') { S.interim.set(ev.itemId, ev.text || ''); liveText(); return; }
  if (ev.type === 'final') {
    if (!ev.append) S.interim.delete(ev.itemId);
    insert(ev.text);
    liveText();
    if (S.state === 'stopping' && S.interim.size === 0 && S.rtClosing) { clearTimeout(S.rtTimer); S.rtTimer = setTimeout(finishRT, 700); }
    return;
  }
  if (ev.type === 'error') {
    if (ev.fatal) { S.rtFailed = true; const rt = S.rt || S.rtClosing; closeMic(); S.rt = null; S.rtClosing = null; if (rt) rt.stop(); fail(ev.message); }
    else toast('받아쓰기: ' + ev.message, { kind: 'warn', ms: 4000 });
    return;
  }
  if (ev.type === 'closed' && S.state === 'stopping' && S.rtClosing) finishRT();
}
// 말하는 도중의 글자: 받아쓰기 상자에만 흐리게 보여 줌
function liveText() {
  if (!S.panel) return;
  const el = S.panel.querySelector('.dict-live');
  const t = S.interim ? [...S.interim.values()].join(' ').trim() : '';
  if (el) { el.textContent = t || (S.rtReady ? '말하는 대로 바로 받아 적습니다' : '연결하는 중…'); el.classList.toggle('empty', !t); }
}
function fail(msg) {
  msg = String(msg || '');
  setState('idle'); S.err = msg; renderPanel(); emit('dictation');
  const offline = /locate file|fetch|network|ERR_|404|503|502|load/i.test(msg) && !/마이크|microphone|NotAllowed|Permission/i.test(msg);
  if (/NotAllowedError|Permission denied/i.test(msg)) msg = '마이크 사용이 허용되지 않았습니다. 브라우저·시스템 설정에서 마이크를 허용해 주세요.';
  else if (/NotFoundError|Requested device not found/i.test(msg)) msg = '마이크를 찾지 못했습니다. 마이크 연결을 확인해 주세요.';
  console.warn('받아쓰기:', S.err);
  toast(offline ? (isModelReady(settings, modelKeyOf(settings)) ? '받아쓰기 엔진 파일을 읽지 못했습니다. 설정 > 파일에서 엔진을 지우고 다시 내려받아 보세요.' : '받아쓰기 엔진을 내려받지 못했습니다. 인터넷 연결을 확인하고 다시 시도하세요.') : (/[가-힣]/.test(msg) ? msg : '받아쓰기 엔진 오류: ' + msg), { kind: 'error', ms: 8000 });
}

// ---------- 화면(작은 떠 있는 상자) ----------
let lastMeter = 0;
function meter() {
  const now = performance.now();
  if (now - lastMeter < 80 || !S.panel) return;
  lastMeter = now;
  const bar = S.panel.querySelector('.dict-level i');
  if (bar && S.seg) bar.style.width = Math.min(100, Math.round(Math.sqrt(S.seg.level) * 260)) + '%';
  S.panel.classList.toggle('speaking', !!(S.seg && S.seg.speaking));
}
const fmtMB = (b) => (b / 1048576).toFixed(0) + 'MB';
function renderPanel() {
  const show = S.state !== 'idle';
  if (!show) { if (S.panel) { S.panel.remove(); S.panel = null; } return; }
  if (!S.panel) {
    S.panel = h('div.dict-panel', { role: 'status', 'aria-live': 'polite' });
    S.panel.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
    document.body.append(S.panel);
  }
  let body;
  if (S.state === 'loading') {
    let loaded = 0, total = 0; for (const f of S.files.values()) { loaded += f.loaded; total += f.total; }
    const pct = total ? Math.floor(loaded / total * 100) : 0;
    body = [h('div.dict-title', icon('mic', 15), h('span', (total && loaded < total ? '받아쓰기 엔진 내려받는 중' : '받아쓰기 엔진 준비 중') + ` · ${engineLabel()}`)),
      h('div.dict-progress', h('i', { style: { width: (total ? pct : 8) + '%' } })),
      h('div.dict-sub', total ? `${fmtMB(loaded)} / ${fmtMB(total)} (${pct}%)` : '잠시만 기다려 주세요…'),
      S.device ? h('div.dict-sub', S.device === 'webgpu' ? '그래픽 처리 장치(GPU)로 실행' : (curModel().gpu ? 'GPU를 쓸 수 없어 CPU로 실행 — 느릴 수 있음. 설정에서 더 가벼운 엔진을 고르세요' : '컴퓨터 CPU로 실행')) : null];
  } else {
    const wait = S.queue.length + (S.busy ? 1 : 0);
    body = [h('div.dict-title', h('span.dict-dot'), h('span', (S.state === 'stopping' ? '마지막 문장 받아 적는 중' : isRT() ? '실시간 받아쓰기' : '듣는 중') + ` · ${engineLabel()}`), h('button.icon.small.dict-stop', { type: 'button', title: '받아쓰기 멈추기 (Alt+D)', 'aria-label': '받아쓰기 멈추기', onclick: () => toggleDictation() }, icon('x', 14))),
      S.state === 'listening' ? h('div.dict-level', h('i')) : null,
      isRT() ? h('div.dict-live.empty', S.rtReady ? '말하는 대로 바로 받아 적습니다' : '연결하는 중…') : h('div.dict-sub', wait ? `받아 적는 중… ${wait > 1 ? `(대기 ${wait - 1})` : ''}` : (previewEvery() ? `말하는 중에도 미리 보이고, 쉬거나 ${settings.dictationMaxSec || 10}초가 되면 확정해 넣습니다` : `말을 멈추거나 ${settings.dictationMaxSec || 10}초가 되면 커서 자리에 들어갑니다`)),
      !isRT() && previewEvery() && S.state === 'listening' ? h('div.dict-live' + (S.ghost ? '' : '.empty'), S.ghost || '말하는 동안 받아 적은 글이 커서 자리에 흐리게 보입니다') : null];
  }
  S.panel.replaceChildren(...body.filter(Boolean));
  if (isRT() && S.interim && S.interim.size) liveText();
}
