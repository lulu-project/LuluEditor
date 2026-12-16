// 설치 앱: 노션 연동(본체 통로 → 가짜 노션 서버). 키는 본체에만, 요청에 키·버전 머리글이 붙는지까지 확인
import { _electron as electron } from '/home/claude/.npm-global/lib/node_modules/playwright/index.mjs';
import fs from 'node:fs'; import http from 'node:http'; import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const _m = require('/home/claude/lulu/test/notionmock.js'); const createNotionMock = typeof _m === 'function' ? _m : globalThis.createNotionMock;
const PNG = fs.readFileSync('/home/claude/lulu/dist/test_photo.png');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const seen = [];
let nm;
const srv = http.createServer((req, res) => {
  const chunks = []; req.on('data', c => chunks.push(c)); req.on('end', () => {
    if (req.url.startsWith('/img/')) { res.writeHead(200, { 'content-type': 'image/png' }); res.end(PNG); return; }
    seen.push({ m: req.method, u: req.url, auth: req.headers.authorization, ver: req.headers['notion-version'], ct: req.headers['content-type'] || '' });
    const raw = Buffer.concat(chunks);
    let body = null, upload = null;
    if ((req.headers['content-type'] || '').startsWith('multipart/')) upload = { name: 'f', bytes: raw };   // 크기만 봄
    else if (raw.length) body = JSON.parse(raw.toString('utf8'));
    if (req.headers.authorization !== 'Bearer ntn_TESTKEY1234567890abcdefghij') { res.writeHead(401, { 'content-type': 'application/json' }); res.end('{"message":"unauthorized"}'); return; }
    const r = nm.handle(req.method, req.url, body, upload);
    res.writeHead(r.status, { 'content-type': 'application/json' }); res.end(JSON.stringify(r.json));
  });
}).listen(0);
await new Promise(r => srv.once('listening', r));
const BASE = 'http://127.0.0.1:' + srv.address().port;
nm = createNotionMock(BASE);
fs.rmSync(process.env.HOME + '/.config/LuluEditor', { recursive: true, force: true });
const app = await electron.launch({ executablePath: '/home/claude/lulu-desktop/release/linux-unpacked/LuluEditor', args: ['--no-sandbox'], env: { ...process.env, LULU_NOTION_BASE: BASE } });
const pg = await app.firstWindow(); await pg.waitForLoadState(); await sleep(1500);
const errs = []; pg.on('pageerror', e => errs.push(String(e)));
const R = [];
const ok = (n, c, i) => R.push([n, !!c, i]);
// 키 없이 → 설정 창
await pg.evaluate(() => lulu.runCommand('notionImport')); await sleep(600);
ok('키가 없으면 연결 설정 창부터', (await pg.evaluate(() => document.querySelector('.modal-title')?.textContent)) === '노션 연결 설정');
await pg.locator('.nt-setup input').fill('ntn_TESTKEY1234567890abcdefghij');
await pg.locator('.nt-setup .btn', { hasText: '저장' }).click(); await sleep(800);
const st = await pg.locator('.nt-setup .nt-status').innerText();
ok('키 저장 후 연결 확인(워크스페이스 이름)', st.includes('김민준의 워크스페이스'), st);
await pg.locator('.modal .btn', { hasText: '닫기' }).click(); await sleep(600);
ok('키 저장 뒤 이어서 가져오기 창', (await pg.evaluate(() => document.querySelector('.modal-title')?.textContent)) === '노션 페이지 가져오기');
await sleep(400);
await pg.locator('.nt-item', { hasText: '주간 회의' }).dblclick(); await sleep(1500);
const d = await pg.evaluate(() => { const d = lulu.core.activeDoc(); return { name: d.name, t: lulu.core.getText(d), a: Object.keys(d.assets || {}).length }; });
ok('설치 앱에서 노션 페이지 가져오기(그림까지)', d.name === '주간 회의.md' && d.t.includes('> 💡 메모는 여기에') && d.a === 1, d);
await pg.evaluate(() => { const v = lulu.core.activeView(); const t = v.state.doc.toString(); const i = t.indexOf('마지막 문단'); v.dispatch({ changes: { from: i, to: i + 6, insert: '마지막 문단(설치 앱에서 고침)' } }); });
await pg.evaluate(() => lulu.runCommand('notionPush')); await sleep(1500);
ok('설치 앱에서 고친 곳 올리기', nm.pages[nm.P1].md.includes('마지막 문단(설치 앱에서 고침)') && nm.pages[nm.P1].md.includes('<callout'), nm.pages[nm.P1].md);
ok('모든 요청에 키·노션 버전(2026-03-11) 머리글', seen.length > 5 && seen.every(s => s.auth && s.ver === '2026-03-11'), seen.slice(0, 3));
const sec = fs.readFileSync(process.env.HOME + '/.config/LuluEditor/secrets.json', 'utf8');
ok('키는 사용자 폴더 secrets.json에만(앱 설정·화면 저장소에는 없음)', sec.includes('notion.token') && !(await pg.evaluate(() => JSON.stringify(localStorage)).then(s => s.includes('TESTKEY'))), '');
ok('화면 쪽 노션 통로는 api 경로 밖 요청을 거절', (await pg.evaluate(() => window.luluNative.notionCall('GET', 'https://evil.example/x'))).error === '잘못된 요청');
const b64 = PNG.toString('base64');
await pg.evaluate(() => { const v = lulu.core.activeView(); v.dispatch({ changes: { from: v.state.doc.length, insert: '\n\n' }, selection: { anchor: v.state.doc.length + 2 } }); v.focus(); });
await pg.evaluate((b64) => { const bin = atob(b64); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); const dt = new DataTransfer(); dt.items.add(new File([u], 'image.png', { type: 'image/png' })); document.querySelector('.cm-content').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }, b64);
await sleep(600);
await pg.evaluate(() => lulu.runCommand('notionPush')); await sleep(2000);
const sent = seen.find(s => /\/send$/.test(s.u));
ok('설치 앱에서 새 그림을 파일로 올림(multipart)', sent && sent.ct.startsWith('multipart/form-data') && /upload\.png/.test(nm.pages[nm.P1].md) && !nm.pages[nm.P1].md.includes('[[루루그림'), { md: nm.pages[nm.P1].md.slice(-160), modal: await pg.evaluate(() => document.querySelector('.modal')?.textContent), toasts: await pg.evaluate(() => [...document.querySelectorAll('.toast')].map(t => t.textContent)), log: nm.log.slice(-6).map(x => x[0] + ' ' + x[1]) });
ok('페이지 오류 없음', !errs.length, errs);
for (const [n, c, i] of R) console.log((c ? 'PASS ' : 'FAIL ') + n + (c ? '' : ' — ' + JSON.stringify(i).slice(0, 300)));
console.log(`${R.filter(r => r[1]).length}/${R.length} passed`);
await app.evaluate(({ app }) => app.exit(0)); srv.close();
