import { _electron as electron } from '/home/claude/.npm-global/lib/node_modules/playwright/index.mjs';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (n, c, i = '') => { res.push(c); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' — ' + JSON.stringify(i))); };
const app = await electron.launch({ executablePath: '/home/claude/lulu-desktop/release/linux-unpacked/LuluEditor', args: ['--no-sandbox', '/tmp/dt/exp.md'] });
const pg = await app.firstWindow(); await pg.waitForLoadState(); await sleep(1500);
await pg.evaluate(() => lulu.core.activeView().focus()); await pg.keyboard.press('Alt+p');
const fr = pg.frameLocator('.pv-iframe');
await fr.locator('.mermaid-box.done svg').waitFor({ timeout: 20000 }).catch(() => {});
ok('설치판 미리보기: 순서도·글자 그림', (await fr.locator('.mermaid-box.done svg').count()) === 1 && (await fr.locator('.ascii-box.done img').count()) === 1);
for (const k of ['hwpx', 'docx']) {
  const n = await pg.evaluate(async (k) => (await window.__lulu_exportBytes(k)).length, k);
  ok(`설치판에서 ${k.toUpperCase()} 만들기`, n > 20000, n);
}
await app.evaluate(({ app }) => app.exit(0));
console.log(`${res.filter(Boolean).length}/${res.length} passed`); process.exit(0);
