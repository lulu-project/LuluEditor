import asyncio, subprocess, time
from playwright.async_api import async_playwright
PORT=8865
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): c=bool(c); res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+repr(i)[:300]), flush=True)
MD='# 확대 시험\n\n'+'\n\n'.join(f'## {i}장\n\n본문 문단 {i}이다. 글자 크기가 함께 바뀌어야 한다.' for i in range(1,30))
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); pg=await b.new_page(viewport={'width':1400,'height':850}); ev=pg.evaluate; errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        await ev("(t)=>lulu.core.newUntitled(t,'z.md')", MD); await ev("lulu.core.activeView().focus()")
        await pg.keyboard.press('Alt+p'); await pg.wait_for_timeout(900)
        fr=pg.frame_locator('.pv-iframe')
        w0=(await fr.locator('h1').bounding_box())['height']
        await pg.locator('.pv-zoom-btn', has_text='+').click(); await pg.locator('.pv-zoom-btn', has_text='+').click(); await pg.wait_for_timeout(200)
        lab=await pg.locator('.pv-zoom-val').inner_text(); w1=(await fr.locator('h1').bounding_box())['height']
        ok('＋ 두 번: 125%, 글자가 커짐', lab=='125%' and w1>w0*1.15, (lab,w0,w1))
        box=await pg.locator('.pv-iframe').bounding_box()
        await pg.mouse.move(box['x']+200, box['y']+200); await pg.keyboard.down('Control'); await pg.mouse.wheel(0,-100); await pg.keyboard.up('Control'); await pg.wait_for_timeout(200)
        ok('미리보기 안 Ctrl+휠 위로: 150%', await pg.locator('.pv-zoom-val').inner_text()=='150%')
        await pg.locator('.pv-zoom-val').click(); await pg.wait_for_timeout(200)
        w2=(await fr.locator('h1').bounding_box())['height']
        ok('% 누르면 100%로 돌아옴', await pg.locator('.pv-zoom-val').inner_text()=='100%' and abs(w2-w0)<1, (w0,w2))
        await pg.locator('.pv-zoom-btn', has_text='−').click(); await pg.wait_for_timeout(200)
        # 글을 고치면 다시 그려도 배율 유지
        await ev("(()=>{ const v=lulu.core.activeView(); v.dispatch({changes:{from:v.state.doc.length, insert:'\\n\\n추가 문단'}}); return 1 })()"); await pg.wait_for_timeout(1200)
        z=await pg.frame_locator('.pv-iframe').locator('body').evaluate("b=>b.style.zoom")
        ok('글을 고쳐 다시 그려도 90% 유지, 기억', z=='0.9' and await ev("lulu.settings.previewZoom")==90, z)
        # 스크롤 맞춤: 편집 창을 아래로 내리면 미리보기도 내려감(확대 상태에서)
        await ev("(()=>{ const v=lulu.core.activeView(); v.scrollDOM.scrollTop=600; v.scrollDOM.dispatchEvent(new Event('scroll')); return 1 })()"); await pg.wait_for_timeout(400)
        st=await pg.frame_locator('.pv-iframe').locator('html').evaluate("h=>h.scrollTop")
        ok('확대한 채로 스크롤 맞춤 동작', st>200, st)
        ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
