// 받아쓰기 모델 저장소: lulu-model:// 주소로
//  - lulu-model://ort/<파일>  → 앱에 든 ONNX 실행 파일(wasm)
//  - lulu-model://hf/<경로>   → 사용자 폴더에 받아 둔 모델 파일, 없으면 Hugging Face에서 받으며 저장
const { protocol, net, app, systemPreferences } = require('electron');
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');

const SCHEME = 'lulu-model';
const UPSTREAM = process.env.LULU_MODEL_UPSTREAM || 'https://huggingface.co';
const modelsDir = () => path.join(app.getPath('userData'), 'models');
const TYPES = { '.json': 'application/json', '.onnx': 'application/octet-stream', '.wasm': 'application/wasm', '.mjs': 'text/javascript', '.js': 'text/javascript', '.txt': 'text/plain' };
const headers = (file, size) => {
  const h = { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Content-Type', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
  if (size != null) h['Content-Length'] = String(size);
  return h;
};

function registerScheme() {
  protocol.registerSchemesAsPrivileged([{ scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);
}

// Range(일부만 달라는 요청, 예: bytes=0-0 → 파일이 있는지·크기 확인용) 지원
function parseRange(v, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(v || '');
  if (!m) return null;
  let a = m[1] === '' ? null : +m[1], b = m[2] === '' ? null : +m[2];
  if (a == null) { a = Math.max(0, size - b); b = size - 1; } else if (b == null || b >= size) b = size - 1;
  return a <= b ? [a, b] : null;
}
function fileResponse(file, range) {
  const size = fs.statSync(file).size;
  const r = range ? parseRange(range, size) : null;
  if (r) {
    const h = headers(file, r[1] - r[0] + 1);
    h['Content-Range'] = `bytes ${r[0]}-${r[1]}/${size}`;
    return new Response(Readable.toWeb(fs.createReadStream(file, { start: r[0], end: r[1] })), { status: 206, headers: h });
  }
  return new Response(Readable.toWeb(fs.createReadStream(file)), { status: 200, headers: headers(file, size) });
}
const inflight = new Map(); // 같은 파일을 두 번 동시에 받지 않도록

// 경로가 저장 폴더 밖으로 나가지 않게
function safeJoin(base, rel) {
  const p = path.normalize(path.join(base, rel));
  if (!p.startsWith(path.normalize(base + path.sep))) throw new Error('잘못된 경로');
  return p;
}

function handleProtocol() {
  protocol.handle(SCHEME, async (req) => {
    try {
      const u = new URL(req.url);
      const rel = decodeURIComponent(u.pathname.replace(/^\/+/, ''));
      if (u.host === 'ort') {
        const file = safeJoin(path.join(__dirname, 'ort'), rel);
        if (!fs.existsSync(file)) return new Response('없음', { status: 404 });
        return fileResponse(file);
      }
      if (u.host === 'hf') {
        const file = safeJoin(modelsDir(), rel);
        const range = req.headers.get('range');
        if (inflight.has(file)) await inflight.get(file).catch(() => {});
        if (fs.existsSync(file)) return fileResponse(file, range);
        if (range) {
          // 아직 없는 파일의 일부 요청은 원본에 그대로 물어보고 저장하지 않음
          const up = await net.fetch(`${UPSTREAM}/${rel}`, { headers: { Range: range }, redirect: 'follow' });
          const h = headers(file, up.headers.get('content-length'));
          if (up.headers.get('content-range')) h['Content-Range'] = up.headers.get('content-range');
          return new Response(up.body, { status: up.status, headers: h });
        }
        const up = await net.fetch(`${UPSTREAM}/${rel}`, { redirect: 'follow' });
        if (!up.ok || !up.body) return new Response('', { status: up.status || 502, headers: headers(file) });
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const tmp = file + '.part';
        const [toPage, toDisk] = up.body.tee();
        const out = fs.createWriteStream(tmp);
        const done = new Promise((resolve, reject) => {
          out.on('finish', () => { try { fs.renameSync(tmp, file); resolve(); } catch (e) { reject(e); } });
          out.on('error', (e) => { try { fs.unlinkSync(tmp); } catch {} reject(e); });
        });
        const src = Readable.fromWeb(toDisk);
        src.on('error', (e) => { out.destroy(e); });
        src.pipe(out);
        inflight.set(file, done);
        done.finally(() => inflight.delete(file)).catch(() => {});
        const len = up.headers.get('content-length');
        return new Response(toPage, { status: 200, headers: headers(file, len) });
      }
      return new Response('', { status: 404 });
    } catch (e) {
      return new Response(String(e && e.message || e), { status: 502 });
    }
  });
}

function dirSize(d) {
  let n = 0;
  if (!fs.existsSync(d)) return 0;
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    n += e.isDirectory() ? dirSize(p) : fs.statSync(p).size;
  }
  return n;
}

function registerIpc(ipcMain) {
  ipcMain.handle('model:size', () => dirSize(modelsDir()));
  // 엔진(저장소)별 용량: { 'Xenova/whisper-base': 바이트, ... }
  ipcMain.handle('model:sizes', () => {
    const out = {}, base = modelsDir();
    if (!fs.existsSync(base)) return out;
    for (const org of fs.readdirSync(base, { withFileTypes: true })) {
      if (!org.isDirectory()) continue;
      for (const repo of fs.readdirSync(path.join(base, org.name), { withFileTypes: true })) {
        if (repo.isDirectory()) out[`${org.name}/${repo.name}`] = dirSize(path.join(base, org.name, repo.name));
      }
    }
    return out;
  });
  // repo를 주면 그 엔진만, 안 주면 전부 지움
  ipcMain.handle('model:delete', (_e, repo) => {
    if (typeof repo === 'string' && /^[\w.-]+\/[\w.-]+$/.test(repo)) fs.rmSync(safeJoin(modelsDir(), repo), { recursive: true, force: true });
    else fs.rmSync(modelsDir(), { recursive: true, force: true });
    return true;
  });
  ipcMain.handle('mic:access', async () => {
    if (process.platform !== 'darwin') return true;
    try {
      const st = systemPreferences.getMediaAccessStatus('microphone');
      if (st === 'granted') return true;
      return await systemPreferences.askForMediaAccess('microphone');
    } catch { return true; }
  });
}

module.exports = { registerScheme, handleProtocol, registerIpc, SCHEME };
