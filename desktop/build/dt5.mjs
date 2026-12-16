import { _electron as electron } from '/home/claude/.npm-global/lib/node_modules/playwright/index.mjs';
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const res = []; const ok = (n, c, i = '') => { res.push(c); console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' — ' + JSON.stringify(i))); };
const app = await electron.launch({ executablePath: '/home/claude/lulu-desktop/release/linux-unpacked/LuluEditor', args: ['--no-sandbox', '/tmp/dt/보고서.md'] });
const pg = await app.firstWindow(); await pg.waitForLoadState(); await sleep(1500);
await app.evaluate(({ dialog }) => { globalThis.__saves = []; dialog.showSaveDialog = async (w, o) => { globalThis.__saves.push(o); return { canceled: true }; }; });
const last = () => app.evaluate(() => { const o = globalThis.__saves.at(-1); return o && [o.defaultPath, o.filters.map(f => f.extensions[0])]; });
for (const [cmd, name, first] of [['exportHwpx', '보고서.hwpx', 'hwpx'], ['exportDocx', '보고서.docx', 'docx']]) {
  await pg.evaluate((c) => lulu.runCommand(c), cmd); await sleep(1800);
  const o = await last();
  ok(`설치판 ${name}: 첫 형식이 .${first} (.txt 안 붙음)`, o && o[0] === name && o[1][0] === first && !o[1].includes('txt'), o);
}
await pg.evaluate(() => lulu.core.saveDoc(lulu.core.activeDoc(), { saveAs: true })); await sleep(500);
let o = await last(); ok('설치판 다른 이름으로 저장(.md 문서): 첫 형식 .md', o && o[0] === '보고서.md' && o[1][0] === 'md', o);
await pg.evaluate(() => { lulu.core.newUntitled('function a(){}', 'Code.gs'); }); await sleep(300);
await pg.evaluate(() => lulu.core.saveDoc(lulu.core.activeDoc(), { saveAs: true })); await sleep(500);
o = await last(); ok('설치판 .gs 문서 저장: 첫 형식 .gs', o && o[0] === 'Code.gs' && o[1][0] === 'gs', o);
await app.evaluate(({ app }) => app.exit(0));
console.log(`${res.filter(Boolean).length}/${res.length} passed`); process.exit(0);
