// 받아쓰기 엔진(Whisper) 종류. 작을수록 빠르고 가볍지만 한국어 정확도는 낮아진다.
// 크기는 대략의 내려받기 용량이다(실제 용량은 내려받는 중 진행 막대에 나온다).
export const MODELS = {
  tiny:  { id: 'Xenova/whisper-tiny',  label: '초경량', size: '약 40MB',  gpu: false, speed: 5, acc: 1, desc: '가장 빠름. 느린 PC·짧은 메모용. 또박또박 말해야 맞게 받아 적음' },
  base:  { id: 'Xenova/whisper-base',  label: '경량',   size: '약 80MB',  gpu: false, speed: 4, acc: 2, desc: '기본값. 대부분의 PC에서 말하는 속도에 맞춰 따라옴' },
  small: { id: 'Xenova/whisper-small', label: '표준',   size: '약 260MB', gpu: false, speed: 3, acc: 3, desc: '정확도가 눈에 띄게 좋아짐. 보통 이상의 PC에 알맞음' },
  turbo: { id: 'onnx-community/whisper-large-v3-turbo', label: '정밀', size: '약 1.5GB', gpu: true, speed: 1, acc: 5, desc: '가장 정확함. 그래픽 카드(GPU)가 좋은 PC에서만 빠름, 아니면 몹시 느림' }
};
export const MODEL_ORDER = ['tiny', 'base', 'small', 'turbo'];
export const DEFAULT_MODEL = 'base';
export const modelKeyOf = (settings) => (MODELS[settings.dictationModel] ? settings.dictationModel : DEFAULT_MODEL);
// 이미 내려받아 쓴 적이 있는 엔진인지(예전 버전에서 큰 엔진을 받았다면 정밀로 간주)
export const isModelReady = (settings, key) => !!((settings.dictationModelsOk || {})[key] || (key === 'turbo' && settings.dictationModelOk));
