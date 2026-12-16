// 루루에디터 데스크톱 — Electron 메인 프로세스
const { app, BrowserWindow, ipcMain, dialog, Menu, shell, screen } = require('electron');
const fs = require('fs');
const path = require('path');
const { saveFilters } = require('./savefilters');
const modelStore = require('./modelstore');

// 앱 데이터(복구 저장소·설정) 위치를 고정
app.setName('루루에디터');
app.setPath('userData', path.join(app.getPath('appData'), 'LuluEditor'));
modelStore.registerScheme();
modelStore.registerIpc(ipcMain);
// 클립보드(메뉴·단추로 붙여넣기 할 때 권한 창 없이)
ipcMain.handle('clip:read', () => require('electron').clipboard.readText());
ipcMain.handle('clip:write', (_e, t) => { require('electron').clipboard.writeText(String(t)); return true; });

let win = null;
let rendererReady = false;
const pending = [];

function filesFromArgv(argv) {
  const args = argv.slice(app.isPackaged ? 1 : 2);
  return args.filter(a => a && !a.startsWith('-')).map(a => path.resolve(a)).filter(p => { try { return fs.statSync(p).isFile(); } catch { return false; } });
}
function deliver(files) {
  if (!files.length) return;
  if (win && rendererReady) win.webContents.send('open-files', files);
  else pending.push(...files);
}

if (!app.requestSingleInstanceLock()) { app.quit(); }
else {
  app.on('second-instance', (_e, argv) => {
    deliver(filesFromArgv(argv));
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
  app.on('open-file', (e, p) => { e.preventDefault(); deliver([p]); }); // macOS
  pending.push(...filesFromArgv(process.argv));
  app.whenReady().then(() => { modelStore.handleProtocol(); buildMenu(); createWindow(); });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
}

// 창 위치·크기 기억
const stateFile = () => path.join(app.getPath('userData'), 'window-state.json');
function loadState() { try { return JSON.parse(fs.readFileSync(stateFile(), 'utf8')); } catch { return { width: 1400, height: 900 }; } }
function saveState() {
  if (!win) return;
  try { fs.writeFileSync(stateFile(), JSON.stringify({ ...win.getNormalBounds(), maximized: win.isMaximized() })); } catch {}
}

function createWindow() {
  const st = loadState();
  const visible = st.x === undefined || screen.getAllDisplays().some(d => { const b = d.workArea; return st.x >= b.x - 50 && st.y >= b.y - 50 && st.x < b.x + b.width && st.y < b.y + b.height; });
  win = new BrowserWindow({
    width: st.width || 1400, height: st.height || 900, x: visible ? st.x : undefined, y: visible ? st.y : undefined,
    minWidth: 720, minHeight: 480, backgroundColor: '#FFFFFF', show: false,
    title: '루루에디터',
    icon: process.platform === 'darwin' ? undefined : path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, spellcheck: false }
  });
  if (st.maximized) win.maximize();
  win.once('ready-to-show', () => win.show());
  win.loadFile(path.join(__dirname, 'app', 'index.html'));
  win.on('close', saveState);
  win.on('closed', () => { win = null; rendererReady = false; });
  // 저장하지 않은 문서가 있을 때 닫기 확인(내용은 다음 실행 때 복구됨)
  win.webContents.on('will-prevent-unload', (e) => {
    const r = dialog.showMessageBoxSync(win, {
      type: 'question', buttons: ['닫기', '취소'], defaultId: 1, cancelId: 1, title: '루루에디터',
      message: '저장하지 않은 문서가 있습니다.', detail: '지금 닫아도 내용은 복구 저장소에 남아 다음에 실행하면 그대로 돌아옵니다. 닫을까요?'
    });
    if (r === 0) e.preventDefault();
  });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) { e.preventDefault(); shell.openExternal(url); } });
}

function buildMenu() {
  if (process.platform !== 'darwin') { Menu.setApplicationMenu(null); return; }
  // macOS: 시스템 메뉴 막대(복사·붙여넣기 단축키가 동작하려면 필요)
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: app.name, submenu: [{ role: 'about', label: '루루에디터 정보' }, { type: 'separator' }, { role: 'hide', label: '루루에디터 가리기' }, { role: 'hideOthers', label: '기타 가리기' }, { role: 'unhide', label: '모두 보기' }, { type: 'separator' }, { role: 'quit', label: '루루에디터 종료' }] },
    { label: '편집', submenu: [{ role: 'undo', label: '실행 취소' }, { role: 'redo', label: '다시 실행' }, { type: 'separator' }, { role: 'cut', label: '잘라내기' }, { role: 'copy', label: '복사' }, { role: 'paste', label: '붙여넣기' }, { role: 'selectAll', label: '전체 선택' }] },
    { label: '윈도우', submenu: [{ role: 'minimize', label: '최소화' }, { role: 'zoom', label: '확대/축소' }, { role: 'togglefullscreen', label: '전체 화면' }] }
  ]));
}

// ---------- 파일 입출력 ----------
ipcMain.handle('app:pending', () => { rendererReady = true; const p = pending.splice(0); return p; });
ipcMain.handle('fs:read', async (_e, p) => {
  try { const st = await fs.promises.stat(p); const bytes = await fs.promises.readFile(p); return { bytes: new Uint8Array(bytes), mtime: Math.floor(st.mtimeMs), size: st.size }; }
  catch { return null; }
});
// 탭에서 파일 이름 바꾸기(같은 폴더 안에서만, 이미 있는 이름이면 거절)
// ---------- 인쇄·PDF: 화면에 안 보이는 창에 종이 모양 문서를 띄워 인쇄하거나 PDF로 저장 ----------
async function printWindow(html) {
  const w = new BrowserWindow({ show: false, width: 900, height: 1200, webPreferences: { javascript: false, sandbox: true, offscreen: false } });
  const tmp = path.join(app.getPath('temp'), `lulu-print-${Date.now()}.html`);
  await fs.promises.writeFile(tmp, html, 'utf8');
  await w.loadFile(tmp);
  setTimeout(() => fs.promises.unlink(tmp).catch(() => {}), 60000);
  return w;
}
ipcMain.handle('print:pdf', async (e, html, suggested, opts = {}) => {
  const parent = BrowserWindow.fromWebContents(e.sender);
  const r = await dialog.showSaveDialog(parent, { title: 'PDF로 저장', defaultPath: path.join(app.getPath('documents'), suggested || '문서.pdf'), filters: [{ name: 'PDF 문서', extensions: ['pdf'] }] });
  if (r.canceled || !r.filePath) return null;
  const w = await printWindow(html);
  try {
    const foot = '<div style="width:100%;font-size:8pt;color:#555;text-align:center;font-family:sans-serif"><span class="pageNumber"></span> / <span class="totalPages"></span></div>';
    const pdf = await w.webContents.printToPDF({ pageSize: 'A4', printBackground: true, preferCSSPageSize: true, margins: { marginType: 'default' },
      ...(opts && opts.pageNumbers ? { displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: foot } : {}) });
    const out = /\.pdf$/i.test(r.filePath) ? r.filePath : r.filePath + '.pdf';
    await fs.promises.writeFile(out, pdf);
    rememberWrite(out);
    return out;
  } finally { w.destroy(); }
});
ipcMain.handle('print:paper', async (_e, html) => {
  const w = await printWindow(html);
  return await new Promise((resolve) => {
    w.webContents.print({ silent: false, printBackground: true }, (ok, why) => { w.destroy(); resolve(ok ? true : (why === 'cancelled' ? false : why || false)); });
  });
});
// ---------- 실시간 전사(OpenAI·Gemini·CLOVA) ----------
require('./realtime').register(ipcMain);
require('./phone').register(ipcMain);
// ---------- 외부 음성 인식: 앱이 직접 보냄(브라우저 출처 제한 없음) ----------
ipcMain.handle('net:request', async (_e, req) => {
  const u = new URL(req.url);
  if (!(u.protocol === 'https:' || (u.protocol === 'http:' && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname)))) throw new Error('https 주소만 쓸 수 있습니다');
  const r = await require('electron').net.fetch(req.url, { method: req.method || 'POST', headers: req.headers || {}, body: req.body ? Buffer.from(req.body) : undefined });
  return { status: r.status, text: await r.text() };
});
// ---------- API 키: 운영체제 암호 저장소(safeStorage)로 암호화해 사용자 폴더에 보관 ----------
const secretsFile = () => path.join(app.getPath('userData'), 'secrets.json');
const readSecrets = () => { try { return JSON.parse(fs.readFileSync(secretsFile(), 'utf8')); } catch { return {}; } };
function readSecret(name) {
  const e = readSecrets()[name]; if (!e) return null;
  const { safeStorage } = require('electron');
  try { return e.enc ? safeStorage.decryptString(Buffer.from(e.v, 'base64')) : Buffer.from(e.v, 'base64').toString('utf8'); } catch { return null; }
}
ipcMain.handle('secret:get', (_e, name) => readSecret(name));
// ---------- 노션 API: 연결 키는 여기서만 읽어 붙임(화면 쪽으로 돌려주지 않음), api.notion.com 으로만 보냄 ----------
const NOTION_BASE = process.env.LULU_NOTION_BASE || 'https://api.notion.com';
const NOTION_VERSION = '2026-03-11';
ipcMain.handle('notion:hasToken', () => !!readSecret('notion.token'));
ipcMain.handle('notion:call', async (_e, method, apiPath, body, upload) => {
  if (!['GET', 'POST', 'PATCH', 'DELETE'].includes(method) || !/^\/v1\/[A-Za-z0-9_\-\/?=&.%]*$/.test(String(apiPath))) return { ok: false, status: 0, error: '잘못된 요청' };
  const tok = readSecret('notion.token');
  if (!tok) return { ok: false, status: 401, error: 'no-token' };
  const headers = { Authorization: 'Bearer ' + tok, 'Notion-Version': NOTION_VERSION };
  let payload;
  if (upload) { const fd = new FormData(); fd.append('file', new Blob([Buffer.from(upload.bytes)], { type: upload.type || 'application/octet-stream' }), upload.name || 'file'); payload = fd; }
  else if (body != null) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  for (let attempt = 0; attempt < 4; attempt++) {
    const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 60000);
    try {
      const r = await fetch(NOTION_BASE + apiPath, { method, headers, body: payload, signal: ac.signal });
      if (r.status === 429 && attempt < 3) { const wait = Math.min(10, Number(r.headers.get('retry-after')) || 1.5 * (attempt + 1)); await new Promise(res => setTimeout(res, wait * 1000)); continue; }
      const txt = await r.text(); let json = null; try { json = txt ? JSON.parse(txt) : null; } catch { json = { message: txt.slice(0, 300) }; }
      return { ok: r.ok, status: r.status, json };
    } catch (e) { if (attempt < 1 && e.name !== 'AbortError') continue; return { ok: false, status: 0, error: String(e.message || e) }; }
    finally { clearTimeout(t); }
  }
  return { ok: false, status: 429 };
});
ipcMain.handle('secret:set', (_e, name, value) => {
  const { safeStorage } = require('electron');
  const all = readSecrets();
  const enc = safeStorage.isEncryptionAvailable();
  all[name] = { enc, v: (enc ? safeStorage.encryptString(String(value)) : Buffer.from(String(value), 'utf8')).toString('base64') };
  fs.mkdirSync(path.dirname(secretsFile()), { recursive: true });
  fs.writeFileSync(secretsFile(), JSON.stringify(all), { mode: 0o600 });
  return { encrypted: enc };
});
// 탭에서 파일 이름 바꾸기 보조
ipcMain.handle('fs:rename', async (_e, from, newName) => {
  if (/[\\/]/.test(newName)) throw new Error('이름에 / \\ 는 쓸 수 없습니다');
  const to = path.join(path.dirname(from), newName);
  if (fs.existsSync(to)) throw new Error('같은 이름의 파일이 이미 있습니다');
  await fs.promises.rename(from, to);
  return to;
});
// 이번 실행에서 앱이 직접 저장한 파일만 ‘바로 열기’ 허용
const recentWrites = new Set();
const rememberWrite = (p) => { recentWrites.add(p); if (recentWrites.size > 100) recentWrites.delete(recentWrites.values().next().value); };
// 내보내기에 넣을 인터넷 그림 받기(http·https만, 20초·30MB 한도)
ipcMain.handle('net:fetch', async (_e, url) => {
  if (!/^https?:\/\//i.test(String(url))) return { ok: false, error: 'http/https 주소만' };
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 20000);
  try {
    const r = await fetch(url, { signal: ac.signal, redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 LuluEditor' } });
    const buf = new Uint8Array(await r.arrayBuffer());
    if (buf.length > 30e6) return { ok: false, status: 413 };
    return { ok: r.ok, status: r.status, type: r.headers.get('content-type') || '', bytes: buf };
  } catch (e) { return { ok: false, error: String(e.message || e) }; } finally { clearTimeout(t); }
});
ipcMain.handle('shell:openPath', async (_e, p) => { if (!recentWrites.has(p)) return '이 앱이 방금 저장한 파일만 열 수 있습니다'; return await shell.openPath(p); });
ipcMain.handle('fs:write', async (_e, p, bytes) => {
  // 임시 파일에 먼저 쓰고 바꿔 끼워 저장 도중 문제가 생겨도 원본이 손상되지 않게
  const tmp = path.join(path.dirname(p), '.' + path.basename(p) + '.lulu-' + process.pid + '.tmp');
  try {
    await fs.promises.writeFile(tmp, Buffer.from(bytes));
    try { const st = await fs.promises.stat(p); await fs.promises.chmod(tmp, st.mode); } catch {}
    await fs.promises.rename(tmp, p);
    rememberWrite(p);
    return true;
  } catch (err) {
    try { await fs.promises.unlink(tmp); } catch {}
    // 폴더에 임시 파일을 만들 수 없으면 직접 쓰기
    try { await fs.promises.writeFile(p, Buffer.from(bytes)); return true; } catch (e2) { return e2.message || String(err); }
  }
});
// ---------- 백업 폴더(구글 드라이브 데스크톱 폴더 등): 고른 폴더 안 LuluEditor/ 아래에만 읽고 씀 ----------
const syncCfgFile = () => path.join(app.getPath('userData'), 'sync-folder.json');
let syncRoot = null;
try { syncRoot = JSON.parse(fs.readFileSync(syncCfgFile(), 'utf8')).root || null; } catch {}
const syncBase = () => syncRoot ? path.join(syncRoot, 'LuluEditor') : null;
function syncPath(rel) {
  const base = syncBase(); if (!base) throw new Error('백업 폴더가 정해지지 않았습니다');
  const p = path.resolve(base, String(rel || ''));
  if (p !== base && !p.startsWith(base + path.sep)) throw new Error('백업 폴더 밖은 쓸 수 없습니다');
  return p;
}
// 구글 드라이브(데스크톱용 Google Drive) 폴더 찾기
function driveCandidates() {
  const out = [], os = require('os'), names = ['내 드라이브', 'My Drive'];
  const push = (p) => { try { if (fs.statSync(p).isDirectory() && !out.includes(p)) out.push(p); } catch {} };
  if (process.platform === 'win32') { for (const L of 'DEFGHIJKLMNOPQRSTUVWXYZ') for (const n of names) push(`${L}:\\${n}`); }
  else {
    const cs = path.join(os.homedir(), 'Library', 'CloudStorage');
    try { for (const d of fs.readdirSync(cs)) if (/^GoogleDrive/i.test(d)) for (const n of names) push(path.join(cs, d, n)); } catch {}
    for (const n of names) push(path.join('/Volumes', 'GoogleDrive', n));
  }
  return out;
}
ipcMain.handle('sync:info', () => ({ root: syncRoot, host: require('os').hostname(), drives: driveCandidates() }));
ipcMain.handle('sync:pick', async (e, suggest) => {
  const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title: '백업 폴더 고르기 (구글 드라이브 폴더 권장)', defaultPath: suggest || undefined, properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  return r.filePaths[0];
});
ipcMain.handle('sync:set', async (_e, root) => {
  syncRoot = root || null;
  try { await fs.promises.writeFile(syncCfgFile(), JSON.stringify({ root: syncRoot })); } catch {}
  if (syncRoot) await fs.promises.mkdir(path.join(syncRoot, 'LuluEditor'), { recursive: true });
  return syncRoot;
});
ipcMain.handle('sync:write', async (_e, rel, bytes) => {
  try { const p = syncPath(rel); await fs.promises.mkdir(path.dirname(p), { recursive: true }); const tmp = p + '.tmp'; await fs.promises.writeFile(tmp, Buffer.from(bytes)); await fs.promises.rename(tmp, p); return true; }
  catch (err) { return { error: String(err.message || err) }; }
});
ipcMain.handle('sync:read', async (_e, rel) => { try { return new Uint8Array(await fs.promises.readFile(syncPath(rel))); } catch { return null; } });
ipcMain.handle('sync:list', async (_e, rel) => {
  try { const p = syncPath(rel); const ents = await fs.promises.readdir(p, { withFileTypes: true }); const out = [];
    for (const d of ents) { if (d.name.startsWith('.')) continue; let mtime = 0; try { mtime = (await fs.promises.stat(path.join(p, d.name))).mtimeMs; } catch {} out.push({ name: d.name, dir: d.isDirectory(), mtime }); }
    return out; } catch { return []; }
});
ipcMain.handle('sync:remove', async (_e, rel) => { try { await fs.promises.unlink(syncPath(rel)); return true; } catch { return false; } });
const FILTERS = [{ name: '텍스트·마크다운·루루·HTML 문서', extensions: ['txt', 'md', 'markdown', 'text', 'lulu', 'html', 'htm'] }, { name: '루루 문서(그림 포함)', extensions: ['lulu'] }, { name: '한글·워드 문서(마크다운으로 가져오기)', extensions: ['hwpx', 'docx'] }, { name: '코드·설정 파일', extensions: ['gs', 'js', 'mjs', 'ts', 'json', 'py', 'css', 'scss', 'xml', 'svg', 'yml', 'yaml', 'sql', 'sh', 'ps1', 'ini', 'cfg', 'conf', 'toml', 'java', 'kt', 'c', 'h', 'cpp', 'go', 'rs'] }, { name: '모든 파일', extensions: ['*'] }];
ipcMain.handle('dlg:open', async () => {
  const r = await dialog.showOpenDialog(win, { title: '열기', properties: ['openFile', 'multiSelections'], filters: FILTERS });
  return r.canceled ? [] : r.filePaths;
});
ipcMain.handle('dlg:save', async (_e, suggested, kind) => {
  const r = await dialog.showSaveDialog(win, { title: kind === 'export' ? '내보내기' : '저장', defaultPath: suggested, filters: saveFilters(suggested, kind) });
  return r.canceled ? null : r.filePath;
});
