import asyncio, subprocess, time
from playwright.async_api import async_playwright
PORT=8844
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): c=bool(c); res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+repr(i)[:300]), flush=True)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); pg=await b.new_page(viewport={'width':1400,'height':900}); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e))); ev=pg.evaluate
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        # 1) 새 문서(텍스트)에 마크다운 → 형식 안 바꾸고 바로 미리보기
        await ev("lulu.runCommand('new')"); await ev("lulu.core.activeView().focus()")
        await pg.keyboard.insert_text('# 제목\n\n**굵게** 본문과 <span style="color:red">빨간 글</span>, <b>HTML 굵게</b>\n\n<table border="1"><tr><td>HTML 표</td></tr></table>\n')
        lang=await ev("lulu.core.activeDoc().lang")
        await pg.keyboard.press('Alt+p'); await pg.wait_for_timeout(900)
        fr=pg.frame_locator('.pv-iframe')
        title=await pg.locator('.pv-title').inner_text()
        h1=await fr.locator('h1').inner_text(); strong=await fr.locator('strong').count(); red=await fr.locator('span[style*="red"]').count(); td=await fr.locator('td').inner_text()
        ok('텍스트 문서도 형식 안 바꾸고 바로 마크다운으로 미리보기', lang=='text' and h1=='제목' and strong==1 and '마크다운으로 미리보기' in title, (lang,h1,strong,title))
        ok('마크다운 안의 HTML 태그도 그대로 보임(색 글자·굵게·표)', red==1 and await fr.locator('b').count()==1 and td=='HTML 표', (red, td))
        await pg.keyboard.press('Alt+p')
        # 2) 텍스트 문서인데 HTML 문서 → HTML 미리보기
        await ev("lulu.core.newUntitled('<!doctype html><html><body><h2 id=x>HTML 문서</h2><p style=\"color:blue\">파란 글</p><script>document.body.insertAdjacentHTML(\"beforeend\",\"<i>스크립트</i>\")</script></body></html>','붙인글.txt')")
        await ev("lulu.core.activeView().focus()"); await pg.keyboard.press('Alt+p'); await pg.wait_for_timeout(900)
        fr=pg.frame_locator('.pv-iframe')
        ok('HTML 문서를 붙인 텍스트 → HTML로 미리보기(스크립트는 기본 막힘)', await pg.locator('.pv-title').inner_text()=='HTML 미리보기' and await fr.locator('h2').inner_text()=='HTML 문서' and await fr.locator('i').count()==0, await pg.locator('.pv-title').inner_text())
        await pg.keyboard.press('Alt+p')
        # 3) .html 문서: 스크립트 실행 단추
        await ev("lulu.core.newUntitled('<h3>제목</h3><script>document.body.insertAdjacentHTML(\"beforeend\",\"<i>스크립트 실행됨</i>\")</script>','a.html')")
        await ev("lulu.core.activeView().focus()"); await pg.keyboard.press('Alt+p'); await pg.wait_for_timeout(700)
        await pg.locator('.pv-btn', has_text='스크립트 실행').click(); await pg.wait_for_timeout(900)
        ok('HTML 문서: 스크립트 실행 켜면 동작', await pg.frame_locator('.pv-iframe').locator('i').count()==1)
        # 4) 코드 파일은 안내
        await ev("lulu.core.newUntitled('const a=1','a.js')"); await ev("lulu.core.activeView().focus()"); await pg.keyboard.press('Alt+p'); await pg.wait_for_timeout(300)
        ok('코드 파일은 미리보기 대신 안내', await pg.locator('.pv-iframe').count()==0 or not await pg.locator('.pv-iframe').is_visible())
        ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
