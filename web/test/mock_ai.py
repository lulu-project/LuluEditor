# 시험용 가짜 AI 서버(OpenAI chat/completions · Gemini generateContent)
import http.server, json, sys
PORT=int(sys.argv[1]); LOG=[]
class H(http.server.BaseHTTPRequestHandler):
    def cors(self):
        self.send_header('Access-Control-Allow-Origin','*'); self.send_header('Access-Control-Allow-Headers','Authorization, Content-Type, x-goog-api-key'); self.send_header('Access-Control-Allow-Methods','POST, GET, OPTIONS')
    def do_OPTIONS(self): self.send_response(204); self.cors(); self.end_headers()
    def do_GET(self): self.send_response(200); self.cors(); self.end_headers(); self.wfile.write(json.dumps(LOG).encode())
    def do_POST(self):
        b=json.loads(self.rfile.read(int(self.headers.get('Content-Length',0))) or b'{}')
        LOG.append({'path':self.path,'auth':self.headers.get('Authorization'),'gkey':self.headers.get('x-goog-api-key'),'body':b})
        self.send_response(200); self.cors(); self.send_header('Content-Type','application/json'); self.end_headers()
        if 'generateContent' in self.path:
            src=b['contents'][0]['parts'][0]['text'].split('[원문]\n',1)[1]
            self.wfile.write(json.dumps({'candidates':[{'content':{'parts':[{'text':'제미나이: '+src.replace('됬','됐')}]}}]}).encode())
        else:
            src=b['messages'][1]['content'].split('[원문]\n',1)[1]
            self.wfile.write(json.dumps({'choices':[{'message':{'content':'```\n'+src.replace('됬','됐').replace('안되','안 되')+'\n```'}}]}).encode())
    def log_message(self,*a): pass
http.server.ThreadingHTTPServer(('127.0.0.1',PORT),H).serve_forever()
