// 휴대폰으로 보내기·받기: 같은 와이파이에서만, 창을 연 동안만 여는 작은 웹 서버(주소에 무작위 열쇠)
const http = require('http');
const os = require('os');
const crypto = require('crypto');
let server = null, state = null, timer = null;

function lanIPs() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) for (const a of list || []) {
    if (a.family !== 'IPv4' || a.internal) continue;
    const pri = /^192\.168\./.test(a.address) ? 0 : /^10\./.test(a.address) ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(a.address) ? 2 : 3;
    if (/vEthernet|VirtualBox|VMware|docker|br-|vbox|utun/i.test(name)) continue;
    out.push({ ip: a.address, pri, name });
  }
  return out.sort((x, y) => x.pri - y.pri).map(x => x.ip);
}
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function page(st) {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>루루에디터에서 보낸 글</title>
<style>body{margin:0;font:16px/1.6 -apple-system,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;background:#f6f7f9;color:#1f2328}main{max-width:760px;margin:0 auto;padding:16px}h1{font-size:17px;margin:4px 0 12px;word-break:break-all}.card{background:#fff;border:1px solid #dde1e6;border-radius:10px;padding:12px;margin-bottom:14px}textarea{width:100%;box-sizing:border-box;min-height:42vh;font:15px/1.6 inherit;border:1px solid #cfd5dc;border-radius:8px;padding:10px}.row{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}button,a.btn{flex:1;min-height:46px;border:0;border-radius:8px;background:#0d5c6b;color:#fff;font:600 15px inherit;text-align:center;text-decoration:none;display:flex;align-items:center;justify-content:center}button.sub{background:#e8edf1;color:#1f2328}.muted{color:#6b7280;font-size:13px}#msg{min-height:1.4em;color:#0d5c6b;font-weight:600}</style></head><body><main>
<h1>📄 ${esc(st.name)}</h1>
<div class="card"><textarea id="doc" readonly>${esc(st.text)}</textarea>
<div class="row"><button id="copy">전체 복사</button><a class="btn sub" href="doc" download>파일로 받기</a></div></div>
<div class="card"><b>PC로 보내기</b><p class="muted">여기에 쓰거나 붙여 넣은 글, 또는 고른 글자 파일이 PC 루루에디터의 새 탭으로 열립니다.</p>
<textarea id="send" placeholder="보낼 글"></textarea>
<div class="row"><button id="go">글 보내기</button><label class="btn sub" style="flex:1"><input id="file" type="file" accept=".txt,.md,.markdown,.csv,.json,text/*" hidden>파일 고르기</label></div>
<p id="msg"></p></div>
<p class="muted">PC에서 창을 닫으면 이 주소는 더는 열리지 않습니다.</p></main>
<script>
const msg=(t)=>document.getElementById('msg').textContent=t;
document.getElementById('copy').onclick=async()=>{const t=document.getElementById('doc');try{await navigator.clipboard.writeText(t.value);msg('복사했습니다')}catch{t.removeAttribute('readonly');t.select();document.execCommand('copy');t.setAttribute('readonly','');msg('복사했습니다')}};
async function send(name,text){const r=await fetch('send',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,text})});msg(r.ok?'PC로 보냈습니다 ✓':'보내지 못했습니다')}
document.getElementById('go').onclick=()=>{const t=document.getElementById('send').value;if(!t.trim())return msg('보낼 글을 쓰세요');send('휴대폰에서 보낸 글.txt',t)};
document.getElementById('file').onchange=async(e)=>{const f=e.target.files[0];if(!f)return;if(f.size>5e6)return msg('5MB 이하 글자 파일만 보낼 수 있습니다');send(f.name,await f.text())};
</script></body></html>`;
}
function stop() { clearTimeout(timer); timer = null; if (server) { try { server.close(); } catch {} } server = null; state = null; }
function register(ipcMain) {
  ipcMain.handle('phone:start', async (e, { name, text }) => {
    stop();
    const token = crypto.randomBytes(9).toString('base64url');
    const wc = e.sender;
    state = { name: String(name || '문서.txt'), text: String(text || ''), token };
    server = http.createServer((req, res) => {
      const u = new URL(req.url, 'http://x');
      const parts = u.pathname.split('/').filter(Boolean);
      if (parts[0] !== state.token) { res.writeHead(404); res.end(); return; }
      const sub = parts[1] || '';
      if (req.method === 'GET' && sub === '') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(page(state)); if (!wc.isDestroyed()) wc.send('phone:event', { type: 'opened', ua: String(req.headers['user-agent'] || '').slice(0, 80) }); return; }
      if (req.method === 'GET' && sub === 'doc') { res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(state.name)}` }); res.end('\ufeff' + state.text.replace(/\n/g, '\r\n')); return; }
      if (req.method === 'POST' && sub === 'send') {
        let body = ''; let size = 0;
        req.on('data', (c) => { size += c.length; if (size > 6e6) { req.destroy(); return; } body += c; });
        req.on('end', () => { try { const j = JSON.parse(body); if (!wc.isDestroyed()) wc.send('phone:event', { type: 'received', name: String(j.name || '휴대폰에서 보낸 글.txt').slice(0, 80), text: String(j.text || '') }); res.writeHead(200); res.end('ok'); } catch { res.writeHead(400); res.end(); } });
        return;
      }
      res.writeHead(404); res.end();
    });
    await new Promise((ok, bad) => { server.once('error', bad); server.listen(0, '0.0.0.0', ok); });
    const port = server.address().port;
    timer = setTimeout(stop, 15 * 60 * 1000);   // 15분 뒤 저절로 닫힘
    return { port, token, ips: lanIPs() };
  });
  ipcMain.handle('phone:update', (_e, { name, text }) => { if (state) { state.name = String(name); state.text = String(text); } return !!state; });
  ipcMain.handle('phone:stop', () => { stop(); return true; });
}
module.exports = { register, lanIPs };
