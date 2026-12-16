// 설치 앱: 받아쓰기 미리 보기(흐린 글)·최대 길이 자르기
import { _electron as electron } from '/home/claude/.npm-global/lib/node_modules/playwright/index.mjs';
import fs from 'node:fs';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
fs.rmSync(process.env.HOME + '/.config/LuluEditor', { recursive: true, force: true });
const app = await electron.launch({ executablePath: '/home/claude/lulu-desktop/release/linux-unpacked/LuluEditor', args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=/tmp/longspeech.wav'] });
const pg = await app.firstWindow(); await pg.waitForLoadState(); await sleep(1500);
const errs = []; pg.on('pageerror', e => errs.push(String(e)));
const ver = await pg.evaluate(() => document.title + ' ' + (window.luluNative ? 'native' : 'web'));
await pg.evaluate(() => { lulu.settings.dictationMaxSec = 6; lulu.settings.dictationPreview = 1500; lulu.core.newUntitled('메모: ', '받아쓰기.md'); const v = lulu.core.activeView(); v.dispatch({ selection: { anchor: v.state.doc.length } }); v.focus();
  window.__calls = []; window.__lulu_dictationMock = (a) => { const s = a.length / 16000; window.__calls.push(s); return new Promise(r => setTimeout(() => r(`[${s.toFixed(1)}초]`), 150)); }; });
await pg.evaluate(() => lulu.runCommand('dictate')); await sleep(3200);
const ghost = await pg.evaluate(() => [document.querySelector('.cm-dict-ghost')?.textContent || '', lulu.core.getText(lulu.core.activeDoc())]);
await sleep(9000);
await pg.keyboard.press('Alt+d'); await sleep(1200);
const t = await pg.evaluate(() => lulu.core.getText(lulu.core.activeDoc()));
const calls = await pg.evaluate(() => window.__calls);
const fin = t.replace('메모: ', '').split(' ').filter(Boolean).map(x => parseFloat(x.slice(1)));
const res = [
  ['앱 실행', /native/.test(ver), ver],
  ['말하는 중 흐린 미리 보기, 문서엔 아직 없음', ghost[0].includes('초]') && ghost[1] === '메모: ', ghost],
  ['쉬지 않는 말을 6초 이하 조각으로 넣음', fin.length >= 2 && Math.max(...fin) <= 6.1, t],
  ['미리 보기 호출이 확정보다 많음', calls.length > fin.length + 2, calls.map(c => c.toFixed(1)).join(',')],
  ['멈춘 뒤 흐린 글 없음', !(await pg.evaluate(() => !!document.querySelector('.cm-dict-ghost'))), ''],
  ['페이지 오류 없음', !errs.length, errs.join('|')]];
for (const [n, c, i] of res) console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' — ' + i));
console.log('  문서:', t);
await app.evaluate(({ app }) => app.exit(0));
