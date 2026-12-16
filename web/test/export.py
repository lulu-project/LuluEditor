import asyncio, subprocess, time, base64, json
from playwright.async_api import async_playwright
PORT=8776
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
MD=open('/tmp/exp.md').read()
res=[]
def ok(n,c,i=''): res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+str(i)), flush=True)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); ctx=await b.new_context(viewport={'width':1400,'height':900}); ctx.set_default_timeout(8000)
        await ctx.grant_permissions(['clipboard-read','clipboard-write'], origin=f'http://localhost:{PORT}')
        pg=await ctx.new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e))); ev=pg.evaluate
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        await ev("(t)=>lulu.core.newUntitled(t,'보고서.md')", MD); await pg.wait_for_timeout(200)
        await ev("lulu.core.activeView().focus()"); await pg.keyboard.press('Alt+p')
        fr=pg.frame_locator('.pv-iframe')
        await fr.locator('.mermaid-box.done svg').wait_for(timeout=15000)
        n=await fr.locator('.mermaid-box svg text, .mermaid-box svg foreignObject').count()
        ok('미리보기에서 순서도(mermaid) 그리기', n>0, n)
        await pg.screenshot(path='/tmp/exp_pv.png')
        # 구글독스용 복사
        await pg.locator('.pv-btn', has_text='구글독스용 복사').click(); await pg.wait_for_timeout(2500)
        clip=await ev("""(async()=>{ const it=(await navigator.clipboard.read())[0]; const h=await (await it.getType('text/html')).text();
           return {imgs:(h.match(/<img[^>]+src="data:image\\/png;base64/g)||[]).length, w:(h.match(/<img[^>]*width="(\\d+)"/)||[])[1], table:/<table[^>]*width:439/.test(h), len:h.length}})()""")
        ok('구글독스용 복사: 순서도·글자 그림 → 그림(본래 크기~본문 폭 155mm 안), 표', clip['imgs']==2 and 220<=int(clip['w'])<=586 and clip['table'], clip)
        for kind in ['hwpx','docx']:
            arr=await ev(f"(async()=>{{ const b=await window.__lulu_exportBytes('{kind}'); let s=''; for(let i=0;i<b.length;i+=0x8000) s+=String.fromCharCode.apply(null,b.subarray(i,i+0x8000)); return btoa(s) }})()")
            open(f'/tmp/exp.{kind}','wb').write(base64.b64decode(arr))
            ok(f'{kind.upper()} 파일 생성', len(arr)>1000, len(arr))
        print(errs or 'no page errors'); ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
