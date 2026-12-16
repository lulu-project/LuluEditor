// API 키 옮기기: 여러 컴퓨터에 설치할 때 키를 암호로 잠근 파일 하나(.lulukey)로 옮긴다.
// 암호 → PBKDF2(SHA-256, 60만 번) → AES-256-GCM. 암호를 모르면 열 수 없고, 한 글자라도 바뀌면 열리지 않는다.
import { loadKeys, saveKeys } from './cloud.js';

export const KEY_STORES = [
  ['openai', 'OpenAI'], ['groq', 'Groq'], ['google', 'Google Cloud'], ['clova', '네이버 CLOVA (문장 단위)'],
  ['custom', '직접 지정'], ['gemini', 'Gemini'], ['clova-rt', '네이버 CLOVA (실시간)']
];
const SETTING_KEYS = ['sttProvider', 'sttModels', 'sttBase', 'sttPrompt', 'rtProvider', 'rtModels', 'rtDelay', 'rtMode'];
const FORMAT = 'lulu-keys', ITER = 600000;
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

async function deriveKey(password, salt, iterations) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
export async function encryptBundle(obj, password) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, ITER);
  const head = { format: FORMAT, version: 1, created: new Date().toISOString(), kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: ITER, salt: b64(salt) }, cipher: { name: 'AES-GCM', iv: b64(iv) } };
  // 머리 정보도 함께 묶어(추가 인증 데이터) 바꿔치기를 막음
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(JSON.stringify(head)) }, key, enc.encode(JSON.stringify(obj))));
  return JSON.stringify({ ...head, data: b64(ct) }, null, 1);
}
export async function decryptBundle(text, password) {
  let j; try { j = JSON.parse(text); } catch { throw new Error('루루에디터 키 파일이 아닙니다'); }
  if (!j || j.format !== FORMAT || !j.kdf || !j.cipher || !j.data) throw new Error('루루에디터 키 파일이 아닙니다');
  if (j.version > 1) throw new Error('더 새 버전의 루루에디터에서 만든 파일입니다 — 이 컴퓨터의 루루에디터를 먼저 업데이트하세요');
  const { data, ...head } = j;
  const key = await deriveKey(password, unb64(j.kdf.salt), j.kdf.iterations);
  try {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(j.cipher.iv), additionalData: enc.encode(JSON.stringify(head)) }, key, unb64(data));
    return JSON.parse(dec.decode(pt));
  } catch { throw new Error('암호가 틀렸거나 파일이 손상됐습니다'); }
}
export const mask = (s) => !s ? '' : s.length <= 8 ? '••••' : `${s.slice(0, 4)}…${s.slice(-4)}`;

// 이 컴퓨터에 있는 키(와 받아쓰기 설정)를 모음
export async function collectBundle(settings, withSettings = true) {
  const keys = {};
  for (const [id] of KEY_STORES) { const k = await loadKeys(id); if (k && (k.key || k.keyId)) keys[id] = { key: k.key || '', keyId: k.keyId || '' }; }
  const out = { keys };
  if (withSettings) out.settings = Object.fromEntries(SETTING_KEYS.filter(k => settings[k] !== undefined).map(k => [k, settings[k]]));
  return out;
}
// 받은 묶음을 이 컴퓨터에 넣음(같은 서비스의 키는 새 키로 바꿈)
export async function applyBundle(bundle, settings, saveSettings, { withSettings = true } = {}) {
  const done = [];
  for (const [id, label] of KEY_STORES) {
    const k = bundle.keys && bundle.keys[id];
    if (k && (k.key || k.keyId)) { await saveKeys(id, { key: k.key || '', keyId: k.keyId || '' }); done.push(label); }
  }
  if (withSettings && bundle.settings) { for (const k of SETTING_KEYS) if (bundle.settings[k] !== undefined) settings[k] = bundle.settings[k]; saveSettings(); }
  return done;
}
