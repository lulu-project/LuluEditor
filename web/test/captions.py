import asyncio, subprocess, time, base64, zipfile, re
from playwright.async_api import async_playwright
PORT=8855
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): c=bool(c); res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+repr(i)[:400]), flush=True)
MD='''# 보고

As shown in Table 3, sales grew. 표 3을 보면 늘었다.

Table 3. Revenue by year

| 연도 | 매출 |
|---|---|
| 2025 | 10 |

<svg xmlns="http://www.w3.org/2000/svg" width="200" height="80"><rect width="200" height="80" fill="#3578AF"/></svg>
그림 1. 개념도

| a | b |
|---|---|
| 1 | 2 |
'''
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); ctx=await b.new_context(viewport={'width':1400,'height':900})
        await ctx.add_init_script("window.print = function(){ try { (window.top.__printed = window.top.__printed || []).push(document.documentElement.outerHTML); } catch(e){} };")
        pg=await ctx.new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e))); ev=pg.evaluate
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        await ev("(t)=>lulu.core.newUntitled(t,'c.md')", MD); await pg.wait_for_timeout(200)
        async def pdf_text():
            await ev("lulu.core.activeView().focus()"); await pg.keyboard.press('Control+Alt+p'); await pg.wait_for_timeout(1800)
            h=(await ev("window.__printed"))[-1]; return re.sub(r'\s+',' ', re.sub(r'<[^>]+>',' ', h.split('<body>',1)[-1])).replace('&lt;','<').replace('&gt;','>')
        async def hwpx_text():
            arr=await ev("(async()=>{ const b=await window.__lulu_exportBytes('hwpx'); let s=''; for(let i=0;i<b.length;i+=0x8000) s+=String.fromCharCode.apply(null,b.subarray(i,i+0x8000)); return btoa(s) })()")
            open('/tmp/cap.hwpx','wb').write(base64.b64decode(arr)); s=zipfile.ZipFile('/tmp/cap.hwpx').read('Contents/section0.xml').decode()
            return re.sub(r'\s+',' ', re.sub(r'<[^>]+>',' ', s)).replace('&lt;','<').replace('&gt;','>')
        # 내보내기 창에서 영문 고르기
        await pg.locator('.tool[data-tool=export]').click(); await pg.wait_for_timeout(200)
        await pg.locator('.cap-pick .seg-btn', has_text='Table 1').click(); await pg.keyboard.press('Escape')
        t=await pdf_text(); hx=await hwpx_text()
        ok('영문: Table 1. Revenue by year · Figure 1. 개념도 · Table 2 · 본문 참조 번호도 새 번호로', 'Table 1. Revenue by year' in t and 'Figure 1. 개념도' in t and 'Table 2.' in t and 'As shown in Table 1, sales' in t and '표 1을 보면' in t and '<표' not in t, t[:400])
        ok('영문 캡션이 HWPX에도', 'Table 1. Revenue by year' in hx and 'Figure 1. 개념도' in hx, hx[:300])
        await ev("lulu.settings.captionStyle='ko'"); t=await pdf_text()
        ok('한국어: <표 1> Revenue by year · <그림 1> 개념도 · <표 2>', '<표 1> Revenue by year' in t and '<그림 1> 개념도' in t and '<표 2>' in t, t[:300])
        await ev("lulu.settings.captionStyle='none'"); t=await pdf_text(); hx=await hwpx_text()
        ok('넣지 않음: 자동 캡션 없이 원문 줄 그대로', '<표' not in t and 'Table 2' not in t and 'Table 3. Revenue by year' in t and '그림 1. 개념도' in t and '<표' not in hx, t[:300])
        ok('설정에 기억', await ev("lulu.settings.captionStyle")=='none')
        ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
