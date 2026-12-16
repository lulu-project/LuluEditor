// 시험용 가짜 실시간 전사 서버 3종: OpenAI(웹소켓 8821) · Gemini(웹소켓 8822) · CLOVA(gRPC 8823)
const R = (m) => require('/home/claude/lulu-desktop/node_modules/' + m);
const { WebSocketServer } = R('ws');
const grpc = R('@grpc/grpc-js'), loader = R('@grpc/proto-loader');
const http = require('http');
const LOG = { openai: [], gemini: [], clova: [] };
// --- OpenAI ---
const o = new WebSocketServer({ port: 8821 });
o.on('connection', (ws, req) => {
  const L = { auth: req.headers.authorization, url: req.url, session: null, bytes: 0, commits: 0 }; LOG.openai.push(L);
  if (L.auth !== 'Bearer good-key') { ws.send(JSON.stringify({ type: 'error', error: { message: 'Incorrect API key provided' } })); ws.close(); return; }
  let n = 0, appends = 0;
  ws.on('message', (raw) => {
    const e = JSON.parse(raw.toString());
    if (e.type === 'session.update') { L.session = e.session; ws.send(JSON.stringify({ type: 'session.updated' })); }
    if (e.type === 'input_audio_buffer.append') {
      L.bytes += Buffer.from(e.audio, 'base64').length; appends++;
      if (appends % 8 === 0) ws.send(JSON.stringify({ type: 'conversation.item.input_audio_transcription.delta', item_id: 'item_' + (n + 1), delta: '말하는 ' }));
    }
    if (e.type === 'input_audio_buffer.commit') {
      n++; L.commits++; const id = 'item_' + n;
      ws.send(JSON.stringify({ type: 'input_audio_buffer.committed', item_id: id }));
      setTimeout(() => ws.send(JSON.stringify({ type: 'conversation.item.input_audio_transcription.completed', item_id: id, transcript: `오픈에이아이 ${n}번 문장입니다.` })), 150);
    }
  });
});
// --- Gemini ---
const g = new WebSocketServer({ port: 8822 });
let gConn = 0;
g.on('connection', (ws, req) => {
  gConn++;
  const L = { url: req.url, key: req.headers['x-goog-api-key'], setup: null, chunks: 0, ends: 0 }; LOG.gemini.push(L);
  let finals = 0;
  ws.on('message', (raw) => {
    const m = JSON.parse(raw.toString());
    if (m.setup) { L.setup = m.setup; if (L.key !== 'good-key') { ws.close(1008, 'API key not valid'); return; } ws.send(Buffer.from(JSON.stringify({ setupComplete: {} }))); }
    if (m.realtimeInput && m.realtimeInput.audio) { L.chunks++; L.mime = m.realtimeInput.audio.mimeType; if (L.chunks % 4 === 0) ws.send(JSON.stringify({ serverContent: { interimInputTranscription: { text: '제미나이 중간' } } })); }
    if (m.realtimeInput && m.realtimeInput.audioStreamEnd) {
      L.ends++; finals++;
      ws.send(JSON.stringify({ serverContent: { inputTranscription: { text: `제미나이 ${gConn}-${finals}번 문장.` } } }));
      if (gConn === 1 && finals === 1) setTimeout(() => ws.send(JSON.stringify({ goAway: { timeLeft: '1s' } })), 50);   // 세션 교체 시험
    }
  });
});
// --- CLOVA ---
const def = loader.loadSync('/home/claude/lulu-desktop/nest.proto', { keepCase: true, longs: String, enums: String, defaults: true, oneofs: true });
const svc = grpc.loadPackageDefinition(def).com.nbp.cdncp.nest.grpc.proto.v1.NestService;
const server = new grpc.Server();
server.addService(svc.service, {
  recognize(call) {
    const L = { auth: call.metadata.get('authorization')[0], config: null, bytes: 0, eps: 0, badExtra: 0 }; LOG.clova.push(L);
    if (L.auth !== 'Bearer good-key') { call.emit('error', { code: grpc.status.UNAUTHENTICATED, details: 'invalid secret' }); return; }
    let piece = 0;
    call.on('data', (r) => {
      if (r.type === 'CONFIG') { L.config = JSON.parse(r.config.config); call.write({ contents: JSON.stringify({ uid: 'u', responseType: ['config'], config: { status: 'Success' } }) }); }
      if (r.type === 'DATA') {
        L.bytes += r.data.chunk.length;
        let x; try { x = JSON.parse(r.data.extra_contents); } catch { L.badExtra++; }
        if (!x || typeof x.epFlag !== 'boolean' || !x.seqId) L.badExtra++;
        if (x && x.epFlag) { L.eps++; piece++; call.write({ contents: JSON.stringify({ uid: 'u', responseType: ['transcription'], transcription: { text: `클로바 ${piece}번`, position: 0 } }) }); call.write({ contents: JSON.stringify({ uid: 'u', responseType: ['transcription'], transcription: { text: '문장입니다.', position: 0 } }) }); }
      }
    });
    call.on('end', () => call.end());
  }
});
server.bindAsync('127.0.0.1:8823', grpc.ServerCredentials.createInsecure(), () => {});
http.createServer((q, s) => { s.setHeader('Content-Type', 'application/json'); s.end(JSON.stringify(LOG)); }).listen(8824);
console.log('mock ready');
