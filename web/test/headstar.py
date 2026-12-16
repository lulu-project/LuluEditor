import asyncio, subprocess, time, base64
from playwright.async_api import async_playwright
from pptx import Presentation
PORT=8861
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): c=bool(c); res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+repr(i)[:300]), flush=True)
MD='# **강의: 창업 이야기**\n\n**2026년 11월**\n\n## **Session 2. 창업 배경과 시장에 대한 인사이트**\n\n- 무신사에서의 경험\n\n# **부록**\n\n## 1\\. **정리**\n\n- 끝\n'
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); pg=await b.new_page(viewport={'width':1440,'height':900}); ev=pg.evaluate; errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        await ev("(t)=>lulu.core.newUntitled(t,'s.md')", MD); await ev("lulu.core.activeView().focus()")
        await pg.keyboard.press('F5'); await pg.wait_for_timeout(500)
        titles=[]
        for _ in range(4):
            titles.append(await ev("(document.querySelector('.pr-stage h1, .pr-stage .pr-h')||{}).textContent||''")); await pg.keyboard.press('ArrowRight'); await pg.wait_for_timeout(250)
        await pg.keyboard.press('Escape')
        ok('발표 모드 제목에 ** 와 \\\\ 가 안 보임', titles==['강의: 창업 이야기','Session 2. 창업 배경과 시장에 대한 인사이트','부록','1. 정리'], titles)
        if not await ev("lulu.settings.sidebar"): await pg.keyboard.press('Control+b')
        await pg.wait_for_timeout(200); await pg.locator('.side-tab', has_text='목차').click(); await pg.wait_for_timeout(300)
        toc=await pg.locator('.toc-item').all_inner_texts()
        ok('목차에도 ** 없음', all('**' not in t and '\\\\' not in t for t in toc) and any('Session 2.' in t for t in toc), toc)
        arr=await ev("(async()=>{ const b=await window.__lulu_exportBytes('pptx'); let s=''; for(let i=0;i<b.length;i+=0x8000) s+=String.fromCharCode.apply(null,b.subarray(i,i+0x8000)); return btoa(s) })()")
        open('/tmp/hs.pptx','wb').write(base64.b64decode(arr)); prs=Presentation('/tmp/hs.pptx')
        alltext=' '.join(sh.text_frame.text for s in prs.slides for sh in s.shapes if sh.has_text_frame)
        ok('PPTX 제목에도 ** 없음', '**' not in alltext and 'Session 2. 창업 배경과 시장에 대한 인사이트' in alltext and '1. 정리' in alltext, alltext[:200])
        ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
