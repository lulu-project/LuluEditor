import asyncio, subprocess, time
from playwright.async_api import async_playwright
PORT=8773
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+str(i)), flush=True)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch()
        ctx=await b.new_context(viewport={'width':412,'height':900}, device_scale_factor=2.625, is_mobile=True, has_touch=True); ctx.set_default_timeout(4000)
        pg=await ctx.new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(600)
        await pg.evaluate("lulu.core.newUntitled('#김장길\\n##테스트\\n**나하**','새 문서.md')"); await pg.wait_for_timeout(200)
        await pg.evaluate("lulu.core.activeView().focus()"); await pg.keyboard.press('Alt+p'); await pg.wait_for_timeout(800)
        w=await pg.evaluate("[document.documentElement.scrollWidth, innerWidth, visualViewport.scale, Math.round(document.querySelector('.statusbar').getBoundingClientRect().right)]")
        ok('휴대폰 폭에서 화면이 넘치지 않음(축소되지 않음)', w[0]<=w[1] and w[2]==1 and w[3]<=w[1], w)
        fr=pg.frame_locator('.pv-iframe')
        h=[await fr.locator('h1').inner_text(), await fr.locator('h2').inner_text(), await fr.locator('strong').inner_text()]
        ed=await pg.evaluate("[...document.querySelectorAll('.cm-line')].slice(0,2).map(l=>l.className.includes('md-h'))")
        toc=await pg.evaluate("(async()=>{ lulu.runCommand('sideToc'); await new Promise(r=>setTimeout(r,200)); return document.querySelectorAll('.toc-item').length })()")
        await pg.evaluate("lulu.runCommand('sidebar')")
        ok('#김장길·##테스트 → 제목, **나하** → 굵게 (미리보기·편집 화면·목차)', h==['김장길','테스트','나하'] and ed==[True,True] and toc==2, (h,ed,toc))
        await pg.screenshot(path='/tmp/mobile.png')
        await pg.evaluate("lulu.runCommand('looseHeading')"); await pg.wait_for_timeout(700)
        n=await fr.locator('h1').count()
        ok('설정 끄면 표준(# 뒤 띄어쓰기)대로', n==0, n)
        await pg.evaluate("lulu.runCommand('looseHeading')")
        ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
