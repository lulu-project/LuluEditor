import { _electron as electron } from '/home/claude/.npm-global/lib/node_modules/playwright/index.mjs';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const app = await electron.launch({ executablePath: '/home/claude/lulu-desktop/release/linux-unpacked/LuluEditor', args: ['--no-sandbox'] });
const pg = await app.firstWindow(); await pg.waitForLoadState(); await sleep(1300);
await pg.evaluate(() => lulu.core.newUntitled('가 단락\n가 둘째\n\n나 단락\n', 'p.txt')); await sleep(300);
await pg.locator('.cm-lineNumbers .cm-gutterElement').filter({ hasText: /^2$/ }).click(); await sleep(400);
const clip = await app.evaluate(({ clipboard }) => clipboard.readText());
console.log(clip === '가 단락\n가 둘째' ? 'PASS 설치판: 줄 번호 누르면 단락 복사' : 'FAIL ' + JSON.stringify(clip));
await app.evaluate(({ app }) => app.exit(0)); process.exit(0);
