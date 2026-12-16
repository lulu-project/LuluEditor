// 실시간 전사 서비스 목록과 연결(설치판 메인 프로세스가 실제 연결을 맡음)
import { loadKeys } from './cloud.js';
export const RT = {
  openai: { label: 'OpenAI 실시간', keyStore: 'openai', model: 'gpt-live-transcribe', models: ['gpt-live-transcribe', 'gpt-transcribe'], keyHint: 'sk-로 시작하는 키 (문장 단위 OpenAI와 같은 키)' },
  gemini: { label: 'Gemini 실시간', keyStore: 'gemini', model: 'gemini-3.5-transcribe-live', models: ['gemini-3.5-transcribe-live'], keyHint: 'Google AI Studio에서 만든 Gemini API 키' },
  clova: { label: '네이버 CLOVA 실시간', keyStore: 'clova-rt', model: '', models: [], keyHint: 'CLOVA Speech 장문 인식 도메인의 Secret Key' }
};
export const RT_ORDER = ['openai', 'gemini', 'clova'];
const transport = () => window.__lulu_rtMock || window.luluNative;
export const rtAvailable = () => { const t = transport(); return !!(t && t.rtStart); };
export async function rtConfig(settings) {
  const provider = RT[settings.rtProvider] ? settings.rtProvider : 'openai';
  const keys = await loadKeys(RT[provider].keyStore);
  return {
    provider, key: keys.key || '', model: (settings.rtModels || {})[provider] || RT[provider].model,
    lang: settings.dictationLang || 'korean', terms: settings.sttPrompt || '',
    delay: settings.rtDelay || 'low', mode: settings.rtMode || 'SMART', url: settings.rtTestUrl || undefined
  };
}
// 세션 열기: 이벤트 받는 함수를 넘기면 { audio(Int16Array), pause(), stop() } 를 돌려줌
export async function rtOpen(cfg, onEvent) {
  const t = transport();
  // 연결이 아주 빨라 시작 응답보다 먼저 오는 알림도 놓치지 않게 먼저 듣기 시작
  let id = null; const early = [];
  const off = t.onRtEvent((ev) => { if (id === null) early.push(ev); else if (ev.id === id) onEvent(ev); });
  try { id = await t.rtStart(cfg); } catch (e) { off(); throw e; }
  for (const ev of early) if (ev.id === id) onEvent(ev);
  return {
    audio(int16) { t.rtAudio(id, new Uint8Array(int16.buffer, int16.byteOffset, int16.byteLength)); },
    pause() { t.rtPause(id); },
    stop() { t.rtStop(id); setTimeout(off, 3000); }
  };
}
export function toInt16(f32) {
  const out = new Int16Array(f32.length);
  for (let i = 0; i < f32.length; i++) { const v = Math.max(-1, Math.min(1, f32[i])); out[i] = v < 0 ? v * 0x8000 : v * 0x7fff; }
  return out;
}
