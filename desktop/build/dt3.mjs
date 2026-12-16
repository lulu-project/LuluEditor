import { _electron as electron } from '/home/claude/.npm-global/lib/node_modules/playwright/index.mjs';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const app = await electron.launch({ executablePath: '/home/claude/lulu-desktop/release/linux-unpacked/LuluEditor', args: ['--no-sandbox', '/tmp/dt/Code.gs'] });
const pg = await app.firstWindow(); await pg.waitForLoadState(); await sleep(1500);
const r = await pg.evaluate(() => [lulu.core.activeDoc().name, lulu.core.activeDoc().lang, document.querySelectorAll('.cm-content .tok-keyword').length, document.querySelectorAll('.cm-content .tok-comment').length]);
console.log((r[1] === 'javascript' && r[2] > 0 && r[3] > 0 ? 'PASS' : 'FAIL') + ' 설치판에서 .gs 파일 열기·강조', JSON.stringify(r));
await app.evaluate(({ app }) => app.exit(0)); process.exit(0);
