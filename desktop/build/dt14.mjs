import { _electron as electron } from '/home/claude/.npm-global/lib/node_modules/playwright/index.mjs';
import { spawn } from 'node:child_process';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (n, c, i = '') => { res.push(c); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' — ' + JSON.stringify(i).slice(0, 600))); };
const mock = spawn('node', ['/home/claude/lulu/test/mock_rt.cjs'], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise(r => mock.stdout.once('data', r));
const log = async () => (await fetch('http://127.0.0.1:8824/')).json();
const app = await electron.launch({ executablePath: '/home/claude/lulu-desktop/release/linux-unpacked/LuluEditor', args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=/tmp/speech.wav'] });
const pg = await app.firstWindow(); await pg.waitForLoadState(); await sleep(1300);
const errs = []; pg.on('pageerror', e => errs.push(String(e)));
async function run(provider, url, key, waitMs = 6500) {
  await pg.evaluate(async ([p, u, k]) => {
    const s = lulu.settings; s.dictationSource = 'realtime'; s.rtProvider = p; s.rtTestUrl = u; s.sttPrompt = '정션메드, NRL';
    const store = { openai: 'openai', gemini: 'gemini', clova: 'clova-rt' }[p];
    await window.luluNative.secretSet('stt.' + store, JSON.stringify({ key: k }));
    lulu.core.newUntitled('', p + '.md');
  }, [provider, url, key]);
  await sleep(200);
  await pg.evaluate(() => lulu.runCommand('dictate')); await sleep(400);
  if (await pg.locator('.modal-buttons .btn', { hasText: '시작' }).count()) await pg.locator('.modal-buttons .btn', { hasText: '시작' }).click();
  let live = '';
  for (let t = 0; t < waitMs; t += 250) { await sleep(250); const l = await pg.evaluate(() => { const e = document.querySelector('.dict-live'); return e && !e.classList.contains('empty') ? e.textContent : ''; }); if (l) live = l; }
  await pg.evaluate(() => lulu.runCommand('dictate')); await sleep(3500);
  const text = await pg.evaluate(() => lulu.core.getText(lulu.core.activeDoc()));
  const state = await pg.evaluate(() => !!document.querySelector('.dict-panel'));
  return { text, live, panelOpen: state };
}
// OpenAI
let r = await run('openai', 'ws://127.0.0.1:8821/v1/realtime?intent=transcription', 'good-key');
let L = (await log()).openai.at(-1);
const inp = L.session && L.session.audio && L.session.audio.input;
ok('OpenAI: 전사 세션 설정(transcription·24kHz PCM·gpt-live-transcribe·한국어·용어·VAD 끔)', L.session.type === 'transcription' && inp.format.rate === 24000 && inp.transcription.model === 'gpt-live-transcribe' && inp.transcription.languages[0] === 'ko' && inp.transcription.keywords.join('|') === '정션메드|NRL' && inp.turn_detection === null && L.auth === 'Bearer good-key', L.session);
ok('OpenAI: 말하는 중 글자 표시 → 쉼마다 확정 문장 순서대로 입력', r.live.includes('말하는') && /오픈에이아이 1번 문장입니다\.\s오픈에이아이 2번 문장입니다\./.test(r.text) && !r.panelOpen, r);
ok('OpenAI: 소리를 24kHz로 바꿔 계속 보냄', L.bytes > 24000 * 2 * 3, L.bytes);
// Gemini
r = await run('gemini', 'ws://127.0.0.1:8822/ws', 'good-key');
let G = (await log()).gemini;
ok('Gemini: 설정(transcribe-live 모델·TEXT·ko-KR·용어·다듬기) + 16kHz 100ms 조각', G[0].setup.model === 'models/gemini-3.5-transcribe-live' && G[0].setup.generationConfig.responseModalities[0] === 'TEXT' && G[0].setup.inputAudioTranscription.languageCodes[0] === 'ko-KR' && G[0].setup.inputAudioTranscription.customVocabulary.length === 2 && G[0].setup.inputAudioTranscription.mode === 'SMART' && G[0].mime === 'audio/pcm;rate=16000', G[0]);
ok('Gemini: 중간 글자 표시, 쉼에 확정, 세션 교체(goAway) 뒤에도 이어서 받아 적음', r.live.includes('제미나이 중간') && r.text.includes('제미나이 1-1번 문장.') && /제미나이 2-1번 문장\./.test(r.text) && G.length >= 2, { r, n: G.length });
// CLOVA
r = await run('clova', '127.0.0.1:8823', 'good-key');
let C = (await log()).clova.at(-1);
ok('CLOVA: gRPC 인증·설정(ko·단어/구두점 EPD·키워드 부스팅)', C.auth === 'Bearer good-key' && C.config.transcription.language === 'ko' && C.config.semanticEpd.useWordEpd && C.config.keywordBoosting.boostings[0].words === '정션메드,NRL', C);
ok('CLOVA: 소리 계속 보냄, 쉼마다 epFlag, 결과 조각을 이어 붙임', C.bytes > 16000 * 2 * 3 && C.eps >= 2 && C.badExtra === 0 && /클로바 1번 문장입니다\.\s?클로바 2번 문장입니다\./.test(r.text), { bytes: C.bytes, eps: C.eps, bad: C.badExtra, text: r.text });
// 틀린 키
await pg.evaluate(async () => { await window.luluNative.secretSet('stt.openai', JSON.stringify({ key: 'bad' })); lulu.settings.rtProvider = 'openai'; lulu.settings.rtTestUrl = 'ws://127.0.0.1:8821/v1/realtime?intent=transcription'; });
await pg.evaluate(() => lulu.runCommand('dictate')); await sleep(2500);
const toast = await pg.evaluate(() => [...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | '));
const st = await pg.evaluate(() => !!document.querySelector('.dict-panel'));
ok('틀린 키: 이유를 알리고 받아쓰기를 멈춤', /Incorrect API key|API 키/.test(toast) && !st, { toast, st });
// 설정 화면 연결 시험(Gemini)
await pg.evaluate(async () => { await window.luluNative.secretSet('stt.gemini', JSON.stringify({ key: 'good-key' })); lulu.settings.rtProvider = 'gemini'; lulu.settings.rtTestUrl = 'ws://127.0.0.1:8822/ws'; lulu.runCommand('prefs'); });
await sleep(300); await pg.locator('.set-nav-btn', { hasText: '파일' }).click(); await sleep(300);
await pg.locator('.btn', { hasText: '연결 시험' }).click(); await sleep(1500);
const ts = await pg.locator('.stt-status').innerText();
await pg.screenshot({ path: '/tmp/rt_settings.png' });
ok('설정 > 연결 시험(Gemini)', ts.startsWith('연결됨'), ts);
ok('페이지 오류 없음', errs.length === 0, errs);
mock.kill(); await app.evaluate(({ app }) => app.exit(0));
console.log(`${res.filter(Boolean).length}/${res.length} passed`); process.exit(0);
