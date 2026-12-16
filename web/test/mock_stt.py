# 시험용 가짜 음성 인식 서버(OpenAI 호환): 받은 요청을 기록하고 정해진 글자를 돌려줌
import http.server, json, sys, threading
PORT=int(sys.argv[1]); LOG=[]; N=[0]
class H(http.server.BaseHTTPRequestHandler):
    def cors(self):
        self.send_header('Access-Control-Allow-Origin','*'); self.send_header('Access-Control-Allow-Headers','Authorization, Content-Type'); self.send_header('Access-Control-Allow-Methods','POST, OPTIONS')
    def do_OPTIONS(self): self.send_response(204); self.cors(); self.end_headers()
    def do_GET(self):
        self.send_response(200); self.cors(); self.send_header('Content-Type','application/json'); self.end_headers(); self.wfile.write(json.dumps(LOG).encode())
    def do_POST(self):
        n=int(self.headers.get('Content-Length',0)); body=self.rfile.read(n)
        auth=self.headers.get('Authorization','')
        LOG.append({'path':self.path,'auth':auth,'ctype':self.headers.get('Content-Type',''),'len':n,'riff':b'RIFF' in body[:2000],'model':b'name="model"\r\n\r\nwhisper-1' in body,'lang':b'name="language"\r\n\r\nko' in body,'prompt':b'name="prompt"' in body})
        if auth!='Bearer good-key':
            self.send_response(401); self.cors(); self.send_header('Content-Type','application/json'); self.end_headers(); self.wfile.write(json.dumps({'error':{'message':'Incorrect API key'}}).encode()); return
        N[0]+=1
        self.send_response(200); self.cors(); self.send_header('Content-Type','application/json'); self.end_headers(); self.wfile.write(json.dumps({'text':f'외부 응답 {N[0]}번 문장입니다.'}).encode())
    def log_message(self,*a): pass
http.server.ThreadingHTTPServer(('127.0.0.1',PORT),H).serve_forever()
