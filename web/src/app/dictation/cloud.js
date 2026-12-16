// 외부(유료) 음성 인식 API: 말을 멈출 때마다 그 문장 소리를 보내 글자로 받는다.
// 소리는 그 서비스의 서버로 나간다. 키는 설치판은 운영체제 암호 저장소로 암호화해 두고, 웹판은 이 브라우저에만 둔다.

export const PROVIDERS = {
  openai: { label: 'OpenAI', kind: 'openai', base: 'https://api.openai.com/v1', model: 'gpt-4o-mini-transcribe', models: ['gpt-4o-mini-transcribe', 'gpt-4o-transcribe', 'whisper-1'], keyHint: 'sk-로 시작하는 키', web: true },
  groq: { label: 'Groq (Whisper, 빠름)', kind: 'openai', base: 'https://api.groq.com/openai/v1', model: 'whisper-large-v3-turbo', models: ['whisper-large-v3-turbo', 'whisper-large-v3'], keyHint: 'gsk_로 시작하는 키', web: true },
  google: { label: 'Google Cloud Speech-to-Text', kind: 'google', base: 'https://speech.googleapis.com/v1', model: 'latest_short', models: ['latest_short', 'latest_long', 'default'], keyHint: 'Google Cloud API 키', web: true },
  clova: { label: '네이버 CLOVA Speech (CSR)', kind: 'clova', base: 'https://naveropenapi.apigw.ntruss.com/recog/v1', model: '', models: [], keyHint: 'Client ID와 Client Secret', twoKeys: true, web: false },
  custom: { label: '직접 지정 (OpenAI 호환 주소)', kind: 'openai', base: '', model: 'whisper-1', models: [], keyHint: 'API 키', web: true }
};
export const PROVIDER_ORDER = ['openai', 'groq', 'google', 'clova', 'custom'];
const LANG = { korean: { iso: 'ko', bcp: 'ko-KR', clova: 'Kor' }, english: { iso: 'en', bcp: 'en-US', clova: 'Eng' } };

// ---------- 소리 → WAV(16kHz·16bit·단일 채널) ----------
export function pcm16(audio) {
  const out = new Int16Array(audio.length);
  for (let i = 0; i < audio.length; i++) { const v = Math.max(-1, Math.min(1, audio[i])); out[i] = v < 0 ? v * 0x8000 : v * 0x7fff; }
  return out;
}
export function wavBytes(audio, sampleRate = 16000) {
  const pcm = pcm16(audio), n = pcm.length * 2;
  const buf = new ArrayBuffer(44 + n), v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n, true);
  new Uint8Array(buf, 44).set(new Uint8Array(pcm.buffer));
  return new Uint8Array(buf);
}
const b64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };

// 여러 부분으로 된 보내기 양식(파일 + 글 칸)을 직접 만듦(설치판은 이 바이트를 그대로 넘김)
function multipart(fields, file) {
  const boundary = '----lulu' + Math.random().toString(36).slice(2);
  const enc = new TextEncoder(), parts = [];
  for (const [k, val] of Object.entries(fields)) if (val != null && val !== '') parts.push(enc.encode(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${val}\r\n`));
  parts.push(enc.encode(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`), file.bytes, enc.encode(`\r\n--${boundary}--\r\n`));
  const total = parts.reduce((a, p) => a + p.length, 0), body = new Uint8Array(total);
  let o = 0; for (const p of parts) { body.set(p, o); o += p.length; }
  return { body, type: `multipart/form-data; boundary=${boundary}` };
}

// 요청 만들기(순수 함수 — 시험에서 그대로 확인)
export function buildRequest(cfg, audio, { lang = 'korean', prompt = '' } = {}) {
  const P = PROVIDERS[cfg.provider] || PROVIDERS.openai;
  const base = String(cfg.base || P.base || '').replace(/\/+$/, '');
  const L = LANG[lang] || null;
  if (P.kind === 'openai') {
    const { body, type } = multipart({ model: cfg.model || P.model, language: L ? L.iso : '', response_format: 'json', prompt }, { name: 'speech.wav', type: 'audio/wav', bytes: wavBytes(audio) });
    return { url: `${base}/audio/transcriptions`, method: 'POST', headers: { Authorization: `Bearer ${cfg.key}`, 'Content-Type': type }, body };
  }
  if (P.kind === 'google') {
    const json = { config: { encoding: 'LINEAR16', sampleRateHertz: 16000, languageCode: (L || LANG.korean).bcp, enableAutomaticPunctuation: true, model: cfg.model || P.model }, audio: { content: b64(new Uint8Array(pcm16(audio).buffer)) } };
    if (prompt) json.config.speechContexts = [{ phrases: prompt.split(/[,\n]/).map(s => s.trim()).filter(Boolean).slice(0, 100) }];
    return { url: `${base}/speech:recognize?key=${encodeURIComponent(cfg.key)}`, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: new TextEncoder().encode(JSON.stringify(json)) };
  }
  // 네이버 CLOVA CSR: 60초 이하 소리 한 덩어리
  return { url: `${base}/stt?lang=${(L || LANG.korean).clova}`, method: 'POST', headers: { 'X-NCP-APIGW-API-KEY-ID': cfg.keyId || '', 'X-NCP-APIGW-API-KEY': cfg.key, 'Content-Type': 'application/octet-stream' }, body: wavBytes(audio) };
}
export function parseResponse(cfg, json) {
  const P = PROVIDERS[cfg.provider] || PROVIDERS.openai;
  if (P.kind === 'google') return (json.results || []).map(r => (r.alternatives && r.alternatives[0] && r.alternatives[0].transcript) || '').join(' ').trim();
  return String(json.text || '').trim();
}

// 보내기: 설치판은 앱이 직접 보냄(브라우저 제약 없음), 웹판은 이 브라우저에서 보냄
export async function send(req) {
  const n = window.luluNative;
  if (n && n.httpRequest) {
    const r = await n.httpRequest({ url: req.url, method: req.method, headers: req.headers, body: req.body });
    return { status: r.status, text: r.text };
  }
  const r = await fetch(req.url, { method: req.method, headers: req.headers, body: req.body });
  return { status: r.status, text: await r.text() };
}
export async function cloudTranscribe(cfg, audio, opts) {
  const req = buildRequest(cfg, audio, opts);
  let r;
  try { r = await send(req); }
  catch (e) { throw new Error((PROVIDERS[cfg.provider] || {}).web === false && !window.luluNative ? '이 서비스는 웹판에서 쓸 수 없습니다(설치판에서 쓰세요)' : '서비스에 연결하지 못했습니다 — 인터넷 연결을 확인하세요'); }
  let json = null; try { json = JSON.parse(r.text || '{}'); } catch {}
  if (r.status >= 400 || !json) {
    const msg = json && (json.error && (json.error.message || json.error) || json.errorMessage || json.message);
    if (r.status === 401 || r.status === 403) throw new Error('API 키가 맞지 않거나 권한이 없습니다' + (msg ? ` (${String(msg).slice(0, 120)})` : ''));
    if (r.status === 429) throw new Error('요청이 너무 많거나 사용 한도·잔액이 부족합니다' + (msg ? ` (${String(msg).slice(0, 120)})` : ''));
    throw new Error(`서비스 오류 ${r.status}` + (msg ? ` — ${String(msg).slice(0, 160)}` : ''));
  }
  return parseResponse(cfg, json);
}

// ---------- 키 보관 ----------
const LS = (p) => 'lulu.sttKey.' + p;
export async function loadKeys(provider) {
  const n = window.luluNative;
  if (n && n.secretGet) { const v = await n.secretGet('stt.' + provider); try { return v ? JSON.parse(v) : {}; } catch { return {}; } }
  try { return JSON.parse(localStorage.getItem(LS(provider)) || '{}'); } catch { return {}; }
}
export async function saveKeys(provider, obj) {
  const n = window.luluNative, v = JSON.stringify(obj || {});
  if (n && n.secretSet) return n.secretSet('stt.' + provider, v);
  try { localStorage.setItem(LS(provider), v); } catch {}
  return { encrypted: false };
}
export async function cloudConfig(settings) {
  const provider = PROVIDERS[settings.sttProvider] ? settings.sttProvider : 'openai';
  const keys = await loadKeys(provider);
  return { provider, key: keys.key || '', keyId: keys.keyId || '', base: provider === 'custom' ? (settings.sttBase || '') : '', model: (settings.sttModels || {})[provider] || PROVIDERS[provider].model };
}
