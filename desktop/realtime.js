// 실시간 전사: 마이크 소리(16kHz·16bit)를 끊지 않고 서비스로 흘려보내고, 말하는 도중의 글자(interim)와
// 확정된 글자(final)를 화면으로 돌려준다. 키와 연결은 모두 이 메인 프로세스에서만 다룬다.
const path = require('path');
const WebSocket = require('ws');

const sessions = new Map();
let nextId = 1;

function send(wc, id, ev) { try { if (!wc.isDestroyed()) wc.send('rt:event', { id, ...ev }); } catch {} }
const isLocal = (u) => /^(wss?|https?):\/\/(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(u) || /^(localhost|127\.0\.0\.1):\d+$/.test(u);

// 16kHz → 24kHz (OpenAI는 24kHz만 받음): 선형 보간
function to24k(int16) {
  const n = Math.floor(int16.length * 1.5), out = new Int16Array(n);
  for (let i = 0; i < n; i++) { const x = i / 1.5, a = Math.floor(x), b = Math.min(a + 1, int16.length - 1), t = x - a; out[i] = Math.round(int16[a] * (1 - t) + int16[b] * t); }
  return out;
}
const b64 = (int16) => Buffer.from(int16.buffer, int16.byteOffset, int16.byteLength).toString('base64');
const terms = (s) => String(s || '').split(/[,\n]/).map(x => x.trim()).filter(x => x && !/[<>\r\n]/.test(x)).slice(0, 100);

// 확정 글자를 처음 본 순서대로 내보냄(서비스가 순서를 섞어 보낼 수 있어서)
function orderedFinals(emit) {
  const order = [], done = new Map();
  const flush = () => { while (order.length && done.has(order[0])) { const k = order.shift(); const t = done.get(k); done.delete(k); if (t) emit(k, t); } };
  return {
    seen(k) { if (k && !order.includes(k) && !done.has(k)) order.push(k); },
    final(k, t) { if (!order.includes(k)) order.push(k); done.set(k, t); flush(); },
    flushAll() { for (const k of order.slice()) if (!done.has(k)) done.set(k, ''); flush(); }
  };
}

// ---------- OpenAI Realtime 전사 ----------
function openaiSession(wc, id, cfg) {
  const url = cfg.url || 'wss://api.openai.com/v1/realtime?intent=transcription';
  const model = cfg.model || 'gpt-live-transcribe';
  const lang = cfg.lang === 'english' ? 'en' : cfg.lang === 'auto' ? null : 'ko';
  const live = /live/.test(model);
  const tr = { model };
  if (live) { if (lang) tr.languages = [lang]; const k = terms(cfg.terms); if (k.length) tr.keywords = k; tr.delay = cfg.delay || 'low'; }
  else { if (lang) tr.language = lang; if (cfg.terms) tr.prompt = String(cfg.terms).slice(0, 800); }
  const ws = new WebSocket(url, { headers: { Authorization: `Bearer ${cfg.key}` } });
  let ready = false, queue = [], sinceCommit = 0, closed = false, failed = false;
  const interim = new Map();
  const fin = orderedFinals((k, t) => send(wc, id, { type: 'final', itemId: k, text: t }));
  ws.on('open', () => {
    ws.send(JSON.stringify({ type: 'session.update', session: { type: 'transcription', audio: { input: { format: { type: 'audio/pcm', rate: 24000 }, transcription: tr, turn_detection: null } } } }));
    ready = true; send(wc, id, { type: 'ready' });
    for (const m of queue) ws.send(m); queue = [];
  });
  ws.on('message', (raw) => {
    let e; try { e = JSON.parse(raw.toString()); } catch { return; }
    if (e.type === 'input_audio_buffer.committed') fin.seen(e.item_id);
    else if (e.type === 'conversation.item.input_audio_transcription.delta') { fin.seen(e.item_id); const t = (interim.get(e.item_id) || '') + (e.delta || ''); interim.set(e.item_id, t); send(wc, id, { type: 'interim', itemId: e.item_id, text: t }); }
    else if (e.type === 'conversation.item.input_audio_transcription.completed') { interim.delete(e.item_id); fin.final(e.item_id, e.transcript || ''); }
    else if (e.type === 'conversation.item.input_audio_transcription.failed') { interim.delete(e.item_id); fin.final(e.item_id, ''); send(wc, id, { type: 'error', message: (e.error && e.error.message) || '이 문장을 받아 적지 못했습니다', soft: true }); }
    else if (e.type === 'error') {
      const code = e.error && e.error.code, msg = (e.error && e.error.message) || '서비스 오류';
      if (code === 'input_audio_buffer_commit_empty') return;
      // 키·권한·모델·세션 설정 오류는 계속할 수 없으므로 멈춤
      const fatal = /invalid_api_key|insufficient_quota|model_not_found|invalid_request_error|session/i.test(String(code || '') + ' ' + (e.error && e.error.type || '')) || /api key|quota|not supported|unknown parameter|invalid/i.test(msg);
      if (fatal) failed = true;
      send(wc, id, { type: 'error', message: /api key/i.test(msg) ? 'API 키가 맞지 않습니다 — ' + msg : msg, code, fatal });
    }
  });
  ws.on('unexpected-response', (_req, res) => { failed = true; send(wc, id, { type: 'error', message: res.statusCode === 401 || res.statusCode === 403 ? 'API 키가 맞지 않거나 권한이 없습니다' : `연결 거부 (${res.statusCode})`, fatal: true }); });
  ws.on('error', (err) => { if (!closed) send(wc, id, { type: 'error', message: '연결 오류: ' + err.message, fatal: true }); });
  ws.on('close', (code, reason) => {
    const byUs = closed; closed = true; fin.flushAll();
    if (!byUs && !failed) send(wc, id, { type: 'error', message: '서비스가 연결을 끊었습니다' + (String(reason || '') ? ` (${String(reason).slice(0, 120)})` : ''), fatal: true });
    send(wc, id, { type: 'closed' });
  });
  const out = (m) => { if (ready && ws.readyState === WebSocket.OPEN) ws.send(m); else queue.push(m); };
  return {
    audio(int16) { sinceCommit += int16.length; out(JSON.stringify({ type: 'input_audio_buffer.append', audio: b64(to24k(int16)) })); },
    pause() { if (sinceCommit > 1600) out(JSON.stringify({ type: 'input_audio_buffer.commit' })); sinceCommit = 0; },
    stop() { closed = true; try { ws.close(); } catch {} }
  };
}

// ---------- Gemini Live 전사 ----------
function geminiSession(wc, id, cfg) {
  const model = cfg.model || 'gemini-3.5-transcribe-live';
  const url = cfg.url || `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(cfg.key)}`;
  const iat = { languageCodes: cfg.lang === 'english' ? ['en-US'] : cfg.lang === 'auto' ? [] : ['ko-KR'], mode: cfg.mode === 'VERBATIM' ? 'VERBATIM' : 'SMART' };
  const k = terms(cfg.terms); if (k.length) iat.customVocabulary = k;
  let ws = null, ready = false, queue = [], stopped = false, pending = [], pendingLen = 0;
  const connect = () => {
    ready = false;
    ws = new WebSocket(url, cfg.url ? { headers: { 'x-goog-api-key': cfg.key } } : {});
    ws.on('open', () => ws.send(JSON.stringify({ setup: { model: model.startsWith('models/') ? model : `models/${model}`, generationConfig: { responseModalities: ['TEXT'] }, inputAudioTranscription: iat } })));
    ws.on('message', (raw) => {
      let m; try { m = JSON.parse(raw.toString()); } catch { return; }
      if (m.setupComplete) { ready = true; send(wc, id, { type: 'ready' }); for (const q of queue) ws.send(q); queue = []; return; }
      if (m.goAway) { reconnect(); return; }   // 세션 시간(약 10분) 끝나기 전에 새로 연결
      const c = m.serverContent; if (!c) return;
      if (c.interimInputTranscription && c.interimInputTranscription.text != null) send(wc, id, { type: 'interim', itemId: 'g', text: c.interimInputTranscription.text });
      if (c.inputTranscription && c.inputTranscription.text) send(wc, id, { type: 'final', itemId: 'g', text: c.inputTranscription.text });
    });
    ws.on('unexpected-response', (_req, res) => { stopped = true; send(wc, id, { type: 'error', message: res.statusCode === 400 || res.statusCode === 401 || res.statusCode === 403 ? 'API 키가 맞지 않거나 이 모델을 쓸 권한이 없습니다' : `연결 거부 (${res.statusCode})`, fatal: true }); });
    ws.on('error', (err) => { if (!stopped) send(wc, id, { type: 'error', message: '연결 오류: ' + err.message, fatal: !ready }); });
    ws.on('close', (code, reason) => {
      if (stopped) { send(wc, id, { type: 'closed' }); return; }
      const why = String(reason || '');
      if (code === 1008 || /API key|permission|not found|invalid/i.test(why)) { stopped = true; send(wc, id, { type: 'error', message: why ? `서비스가 연결을 끊었습니다: ${why.slice(0, 160)}` : 'API 키나 모델을 확인해 주세요', fatal: true }); send(wc, id, { type: 'closed' }); return; }
      setTimeout(() => { if (!stopped) connect(); }, 300);   // 세션 만료 등으로 끊기면 다시 연결
    });
  };
  const reconnect = () => { const old = ws; connect(); try { old.removeAllListeners('close'); old.close(); } catch {} };
  connect();
  const out = (s) => { if (ready && ws.readyState === WebSocket.OPEN) ws.send(s); else queue.push(s); };
  const flushAudio = () => {
    if (!pendingLen) return;
    const all = new Int16Array(pendingLen); let o = 0; for (const p of pending) { all.set(p, o); o += p.length; }
    pending = []; pendingLen = 0;
    out(JSON.stringify({ realtimeInput: { audio: { data: b64(all), mimeType: 'audio/pcm;rate=16000' } } }));
  };
  return {
    audio(int16) { pending.push(int16); pendingLen += int16.length; if (pendingLen >= 1600) flushAudio(); },   // 100ms씩
    pause() { flushAudio(); out(JSON.stringify({ realtimeInput: { audioStreamEnd: true } })); },
    stop() { flushAudio(); stopped = true; try { ws.close(); } catch {} }
  };
}

// ---------- 네이버 CLOVA Speech 실시간(gRPC) ----------
let NestService = null;
function clovaClient(target, local) {
  const grpc = require('@grpc/grpc-js');
  if (!NestService) {
    const loader = require('@grpc/proto-loader');
    const def = loader.loadSync(path.join(__dirname, 'nest.proto'), { keepCase: true, longs: String, enums: String, defaults: true, oneofs: true });
    NestService = grpc.loadPackageDefinition(def).com.nbp.cdncp.nest.grpc.proto.v1.NestService;
  }
  return { grpc, client: new NestService(target, local ? grpc.credentials.createInsecure() : grpc.credentials.createSsl()) };
}
function clovaSession(wc, id, cfg) {
  const target = cfg.url || 'clovaspeech-gw.ncloud.com:50051';
  const { grpc, client } = clovaClient(target, isLocal(target));
  let call = null, seq = 0, stopped = false, pending = [], pendingLen = 0;
  const conf = { transcription: { language: cfg.lang === 'english' ? 'en' : 'ko' }, semanticEpd: { skipEmptyText: true, useWordEpd: true, usePeriodEpd: true, gapThreshold: 500, durationThreshold: 20000 } };
  const k = terms(cfg.terms); if (k.length) conf.keywordBoosting = { boostings: [{ words: k.map(x => x.replace(/,/g, ' ')).join(','), weight: 1 }] };
  const open = () => {
    const md = new grpc.Metadata(); md.add('authorization', `Bearer ${cfg.key}`);
    call = client.recognize(md);
    call.on('data', (r) => {
      let c; try { c = JSON.parse(r.contents || '{}'); } catch { return; }
      if (c.config && c.config.status && c.config.status !== 'Success') { send(wc, id, { type: 'error', message: '설정 오류: ' + c.config.status, fatal: true }); return; }
      if (c.config) { send(wc, id, { type: 'ready' }); return; }
      if (c.recognize && c.recognize.status && !/success/i.test(c.recognize.status)) {
        if (/Lifespan expired/i.test(c.recognize.status)) { renew(); return; }
        send(wc, id, { type: 'error', message: c.recognize.status }); return;
      }
      if (c.transcription && c.transcription.text) send(wc, id, { type: 'final', itemId: 'c', text: c.transcription.text, append: true });
    });
    call.on('error', (e) => {
      if (stopped) return;
      const msg = e.code === grpc.status.UNAUTHENTICATED || e.code === grpc.status.PERMISSION_DENIED ? 'Secret Key가 맞지 않거나 실시간 인식 권한(Basic 장문 플랜)이 없습니다'
        : e.code === grpc.status.RESOURCE_EXHAUSTED ? '동시 연결이 너무 많습니다(도메인당 15개) — 잠시 뒤 다시 시도하세요' : '연결 오류: ' + (e.details || e.message);
      send(wc, id, { type: 'error', message: msg, fatal: true });
    });
    call.on('end', () => { if (!stopped) renew(); else send(wc, id, { type: 'closed' }); });
    call.write({ type: 'CONFIG', config: { config: JSON.stringify(conf) } });
  };
  const renew = () => { try { call.removeAllListeners(); call.end(); } catch {} if (!stopped) open(); };
  open();
  const write = (int16, ep) => {
    const buf = int16 && int16.length ? Buffer.from(int16.buffer, int16.byteOffset, int16.byteLength) : Buffer.alloc(3200);   // 끝 신호에는 짧은 무음
    try { call.write({ type: 'DATA', data: { chunk: buf, extra_contents: JSON.stringify({ seqId: ++seq, epFlag: !!ep }) } }); } catch {}
  };
  const flushAudio = (ep) => {
    const all = new Int16Array(pendingLen); let o = 0; for (const p of pending) { all.set(p, o); o += p.length; }
    pending = []; pendingLen = 0;
    if (all.length || ep) write(all, ep);
  };
  return {
    audio(int16) { pending.push(int16); pendingLen += int16.length; if (pendingLen >= 1600) flushAudio(false); },
    pause() { flushAudio(true); },
    stop() { flushAudio(true); stopped = true; setTimeout(() => { try { call.end(); } catch {} }, 1500); }
  };
}

const MAKERS = { openai: openaiSession, gemini: geminiSession, clova: clovaSession };
function register(ipcMain) {
  ipcMain.handle('rt:start', (e, cfg) => {
    const make = MAKERS[cfg.provider];
    if (!make) throw new Error('모르는 실시간 서비스: ' + cfg.provider);
    if (cfg.url && !isLocal(cfg.url)) throw new Error('시험 주소는 이 컴퓨터(localhost)만 쓸 수 있습니다');
    const id = nextId++;
    sessions.set(id, make(e.sender, id, cfg));
    return id;
  });
  ipcMain.on('rt:audio', (_e, id, bytes) => { const s = sessions.get(id); if (s && bytes) s.audio(new Int16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))); });
  ipcMain.on('rt:pause', (_e, id) => { const s = sessions.get(id); if (s) s.pause(); });
  ipcMain.on('rt:stop', (_e, id) => { const s = sessions.get(id); if (s) { s.stop(); sessions.delete(id); } });
}
module.exports = { register };
