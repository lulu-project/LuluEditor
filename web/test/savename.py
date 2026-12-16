import asyncio, subprocess, time
from playwright.async_api import async_playwright
PORT=8778
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+str(i)), flush=True)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); pg=await b.new_page(); pg.set_default_timeout(5000); ev=pg.evaluate
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        await ev("(()=>{ window.__picks=[]; window.showSaveFilePicker=async (o)=>{ window.__picks.push(o); throw new DOMException('x','AbortError') }; return 1 })()")
        cases=[("lulu.core.newUntitled('# 제목','보고서.md')", '보고서.md', '.md'),
               ("(()=>{ const d=lulu.core.newUntitled('본문'); lulu.runCommand('lang-markdown'); return d })()", '본문.md', '.md'),
               ("lulu.core.newUntitled('본문')", '본문.txt', '.txt'),
               ("lulu.core.newUntitled('function a(){}','Code.gs')", 'Code.gs', '.gs')]
        for code, name, ext in cases:
            await ev(code); await pg.wait_for_timeout(100)
            await ev("lulu.core.saveDoc(lulu.core.activeDoc(),{saveAs:true})"); await pg.wait_for_timeout(150)
            o=await ev("(()=>{const o=window.__picks.at(-1); return [o.suggestedName, Object.values(o.types[0].accept)[0][0]]})()")
            ok(f'저장 이름 제안: {name} (첫 형식 {ext})', o==[name,ext], o)
        await ev("lulu.core.newUntitled('# 제목\\n본문','보고서.md')"); await pg.wait_for_timeout(100)
        await ev("lulu.runCommand('exportHwpx')"); await pg.wait_for_timeout(1500)
        o=await ev("window.__picks.at(-1).suggestedName")
        ok('HWPX 내보내기 이름에 .txt가 붙지 않음', o=='보고서.hwpx', o)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
