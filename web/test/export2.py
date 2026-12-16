import asyncio, subprocess, time, base64
from playwright.async_api import async_playwright
PORT=8779
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
PLAIN=open('/tmp/plain.txt').read(); MD=open('/tmp/exp.md').read()
HT='<html><body><h1>HTML 제목</h1><p>본문 <b>굵게</b></p><ul><li>하나<ul><li>둘</li></ul></li></ul><table><tr><th>가</th><th>나</th></tr><tr><td>1</td><td>2</td></tr></table></body></html>'
res=[]
def ok(n,c,i=''): res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+str(i)), flush=True)
async def save(ev, kind, path):
    arr=await ev(f"(async()=>{{ const b=await window.__lulu_exportBytes('{kind}'); let s=''; for(let i=0;i<b.length;i+=0x8000) s+=String.fromCharCode.apply(null,b.subarray(i,i+0x8000)); return btoa(s) }})()")
    open(path,'wb').write(base64.b64decode(arr)); return len(arr)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); ctx=await b.new_context(viewport={'width':1400,'height':900}); ctx.set_default_timeout(8000)
        await ctx.grant_permissions(['clipboard-read','clipboard-write'], origin=f'http://localhost:{PORT}')
        pg=await ctx.new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e))); ev=pg.evaluate
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        await ev("(t)=>lulu.core.newUntitled(t,'평가서.txt')", PLAIN); await pg.wait_for_timeout(200)
        await pg.locator('.tool[data-tool=export]').click(); await pg.wait_for_timeout(150)
        k=await pg.locator('.export-kind').inner_text()
        await pg.screenshot(path='/tmp/export_pop.png', clip={'x':0,'y':0,'width':1400,'height':420})
        ok('텍스트 문서 자동 인식: 일반 문서', '일반 문서' in k, k)
        await pg.locator('.export-pop .pop-item', has_text='구글독스용 복사').click(); await pg.wait_for_timeout(1500)
        clip=await ev("""(async()=>{ const it=(await navigator.clipboard.read())[0]; const h=await (await it.getType('text/html')).text(); return {h1:/<h1>Ⅰ\\. 평가 개요<\\/h1>/.test(h), tables:(h.match(/<table/g)||[]).length, imgs:(h.match(/<img/g)||[]).length, mark:h.includes('○ 반도체')} })()""")
        ok('텍스트 문서 구글독스용 복사(제목·표 2개·그림·기호 목록)', clip['h1'] and clip['tables']==2 and clip['imgs']==1 and clip['mark'], clip)
        await save(ev,'hwpx','/tmp/plain.hwpx'); await save(ev,'docx','/tmp/plain.docx')
        # 마크다운 내용을 담은 .txt
        await ev("(t)=>lulu.core.newUntitled(t,'메모.txt')", MD); await pg.wait_for_timeout(200)
        k2=await ev("(async()=>{ const m=await import('data:text/javascript,export default 0'); return 0 })().catch(()=>0)")
        await pg.locator('.tool[data-tool=export]').click(); await pg.wait_for_timeout(150)
        k=await pg.locator('.export-kind').inner_text(); await pg.keyboard.press('Escape')
        ok('마크다운 내용의 .txt는 마크다운으로 자동 인식', '마크다운' in k, k)
        await save(ev,'hwpx','/tmp/mdtxt.hwpx')
        # HTML 문서
        await ev("(t)=>lulu.core.newUntitled(t,'페이지.html')", HT); await pg.wait_for_timeout(200)
        await save(ev,'docx','/tmp/html.docx'); n=await save(ev,'hwpx','/tmp/html.hwpx')
        ok('HTML 문서 내보내기', n>1000, n)
        print(errs or 'no page errors'); ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
