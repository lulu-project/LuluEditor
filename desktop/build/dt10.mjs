import { _electron as electron } from '/home/claude/.npm-global/lib/node_modules/playwright/index.mjs';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (n, c, i = '') => { res.push(c); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' — ' + JSON.stringify(i))); };
const srv = spawn('python3', ['-u', '-m', 'http.server', '8796', '--bind', '127.0.0.1'], { cwd: '/tmp/fakehf', stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; srv.stderr.on('data', d => log += d); srv.stdout.on('data', d => log += d);
await sleep(600);
const app = await electron.launch({ executablePath: '/home/claude/lulu-desktop/release/linux-unpacked/LuluEditor', args: ['--no-sandbox'], env: { ...process.env, LULU_MODEL_UPSTREAM: 'http://127.0.0.1:8796' } });
const pg = await app.firstWindow(); await pg.waitForLoadState(); await sleep(1200);
const asked = (name) => [...new Set(log.split('\n').filter(l => l.includes(name)).map(l => l.replace(/.*"GET ([^ ]+).*/, '$1').replace(new RegExp('.*' + name + '/resolve/main/'), '')))];
const run = async (label) => { log = ''; await pg.evaluate(() => lulu.runCommand('dictate')); await sleep(500); const btn = pg.locator('.modal .btn', { hasText: '내려받고 시작' }); if (await btn.count()) await btn.click(); await sleep(9000); await pg.evaluate(() => { if (window.__lulu_dictState && window.__lulu_dictState !== 'idle') lulu.runCommand('dictate'); }); await sleep(500); };
// 1) 기본 = 경량(base): 파일명이 _quantized(q8) 인지
await pg.evaluate(() => { lulu.core.newUntitled('', 'a.md'); });
const def = await pg.evaluate(() => lulu.settings.dictationModel);
await run('base');
const b = asked('Xenova/whisper-base');
ok('기본 엔진은 경량(base)이고 그 저장소만 요청', def === 'base' && b.length > 0 && !log.includes('large-v3-turbo') , { def, b });
ok('경량 엔진은 8비트 파일(encoder/decoder _quantized)을 받음', b.some(f => f === 'onnx/encoder_model_quantized.onnx') && b.some(f => f === 'onnx/decoder_model_merged_quantized.onnx') && !b.some(f => /q4|fp16/.test(f)), b);
// 2) 엔진 바꾸기(초경량) → 그 저장소를 요청
await pg.evaluate(() => { lulu.settings.dictationModel = 'tiny'; });
await run('tiny');
const t = asked('Xenova/whisper-tiny');
ok('엔진을 초경량으로 바꾸면 whisper-tiny 저장소를 요청', t.length > 0, t);
// 3) 엔진별 용량·지우기
const sizes = await pg.evaluate(() => window.luluNative.modelSizes());
const keys = Object.keys(sizes).sort();
ok('엔진별 보관 용량 목록', keys.includes('Xenova/whisper-base') && keys.includes('Xenova/whisper-tiny') && sizes['Xenova/whisper-base'] > 5000, sizes);
await pg.evaluate(() => window.luluNative.modelDelete('Xenova/whisper-tiny'));
const after = await pg.evaluate(() => window.luluNative.modelSizes());
ok('초경량만 지우면 경량은 그대로 남음', !('Xenova/whisper-tiny' in after) && 'Xenova/whisper-base' in after, after);
await pg.evaluate(() => window.luluNative.modelDelete());
ok('전체 지우기', fs.existsSync('/root/.config/LuluEditor/models') === false);
srv.kill(); await app.evaluate(({ app }) => app.exit(0));
console.log(`${res.filter(Boolean).length}/${res.length} passed`); process.exit(0);
