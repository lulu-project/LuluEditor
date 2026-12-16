// 받아쓰기 일꾼(Web Worker): 고른 Whisper 엔진을 불러 와 소리 조각을 글자로 바꿈
import { pipeline, env } from '@huggingface/transformers';

let asr = null;
const post = (m) => self.postMessage(m);

async function load(m) {
  env.allowLocalModels = false;
  // 설치판: 라이브러리는 http(s) 주소만 '있는 파일'로 인정하므로, 가짜 https 주소를 쓰고
  // 실제 요청은 앱의 모델 저장소(lulu-model://hf/)로 돌려보낸다
  if (m.remoteHost) {
    const FAKE = 'https://lulu-model.local/';
    const real = m.remoteHost;
    const base = env.fetch || fetch;
    env.remoteHost = FAKE;
    env.fetch = (url, opts) => { const s = String(url); return s.startsWith(FAKE) ? fetch(real + s.slice(FAKE.length), opts) : base(url, opts); };
  }
  env.useBrowserCache = !!m.useBrowserCache;
  if (m.wasmPaths) env.backends.onnx.wasm.wasmPaths = m.wasmPaths;
  let device = 'wasm', f16 = false;
  // 작은 엔진(tiny·base·small)은 CPU(wasm)만으로 충분히 빨라서 GPU를 쓰지 않는다
  if (m.gpuAllowed && m.preferGPU && self.navigator && self.navigator.gpu) {
    try { const ad = await self.navigator.gpu.requestAdapter(); if (ad) { device = 'webgpu'; f16 = ad.features.has('shader-f16'); } } catch {}
  }
  const dtype = device === 'webgpu'
    ? { encoder_model: f16 ? 'fp16' : 'q4', decoder_model_merged: 'q4' }
    : (m.gpuAllowed ? { encoder_model: 'q8', decoder_model_merged: 'q8' } : 'q8');
  post({ type: 'device', device, dtype });
  asr = await pipeline('automatic-speech-recognition', m.model, {
    device, dtype,
    progress_callback: (p) => post({ type: 'progress', status: p.status, file: p.file, loaded: p.loaded, total: p.total, progress: p.progress })
  });
  await asr(new Float32Array(16000), m.lang ? { language: m.lang, task: 'transcribe' } : { task: 'transcribe' }); // 처음 한 번 데워 두기
  return device;
}

self.onmessage = async (e) => {
  const m = e.data;
  if (m.type === 'load') {
    try { const device = await load(m); post({ type: 'ready', device }); }
    catch (err) { post({ type: 'error', stage: 'load', message: String(err && err.message || err) }); }
  } else if (m.type === 'transcribe') {
    try {
      const opt = { task: 'transcribe', chunk_length_s: 30, return_timestamps: false };
      if (m.lang) opt.language = m.lang;
      const out = await asr(m.audio, opt);
      post({ type: 'result', id: m.id, text: (Array.isArray(out) ? out[0] : out).text || '' });
    } catch (err) { post({ type: 'error', stage: 'transcribe', id: m.id, message: String(err && err.message || err) }); }
  }
};
