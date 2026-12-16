import asyncio, subprocess, time
from playwright.async_api import async_playwright
PORT=8834
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+repr(i)[:500]), flush=True)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); pg=await (await b.new_context(viewport={'width':1400,'height':900})).new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e))); ev=pg.evaluate
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        await ev("lulu.core.newUntitled('# 첫째\\n\\n**굵은** 본문.\\n\\n\\n','가.md')")
        await ev("lulu.core.newUntitled('둘째 줄1\\r\\n둘째 줄2\\n','나.txt')")
        await ev("lulu.core.activeView().focus()"); await pg.keyboard.press('Control+Alt+Shift+t'); await pg.wait_for_timeout(400)
        fmt=await ev("[...document.querySelectorAll('.mg-fmt .seg-btn')].map(b=>[b.textContent,b.getAttribute('aria-checked')])")
        btn=await pg.locator('.mg-dialog .modal-buttons .btn.primary').inner_text()
        ok('Ctrl+Alt+Shift+T: TXT 형식으로 열림', ['TXT 하나로','true'] in fmt and btn=='TXT로 묶기', (fmt,btn))
        async with pg.expect_file_chooser() as fc:
            await pg.locator('.mg-top .btn', has_text='파일 추가').click()
        await (await fc.value).set_files('/tmp/세번째_보고서.txt'); await pg.wait_for_timeout(500)
        await pg.locator('.mg-row', has_text='세번째_보고서.txt').locator('button[title="위로"]').click(); await pg.wait_for_timeout(100)
        await pg.locator('.mg-row', has_text='세번째_보고서.txt').locator('button[title="위로"]').click(); await pg.wait_for_timeout(100)
        names=await pg.locator('.mg-row .mg-name').all_inner_texts()
        ok('파일 추가 후 ↑로 맨 위', names==['세번째_보고서.txt','가.md','나.txt'], names)
        await pg.locator('.mg-opts label', has_text='MD 기호').locator('input').check()
        await pg.screenshot(path='/tmp/mgtxt.png')
        await pg.locator('.mg-dialog .modal-buttons .btn', has_text='TXT로 묶기').click(); await pg.wait_for_timeout(600)
        d=await ev("[lulu.core.activeDoc().name, lulu.core.getText(lulu.core.activeDoc())]")
        exp='===== 세번째_보고서.txt =====\n\nⅢ. 결론\n\n본 문서는 EUC-KR로 저장된 파일이다.\n\n\n===== 가.md =====\n\n첫째\n굵은 본문.\n\n\n===== 나.txt =====\n\n둘째 줄1\n둘째 줄2\n'
        ok('정한 순서로 새 탭 하나에: 파일 이름 줄·MD 기호 지움·EUC-KR 정상·줄바꿈 정리', d[1]==exp and d[0].startswith('세번째_보고서_외2건_묶음_') and d[0].endswith('.txt'), d)
        # 구분선 + 바로 파일로 저장(다른 이름 저장 창)
        await ev("(()=>{ window.__sug=null; window.showSaveFilePicker=async(o)=>{ window.__sug=o.suggestedName; throw new DOMException('x','AbortError') }; return 1 })()")
        await ev("lulu.runCommand('mergeTxt')"); await pg.wait_for_timeout(400)
        await pg.locator('.mg-opts label', has_text='구분선').locator('input').check()
        await pg.locator('.mg-opts label', has_text='바로 파일로 저장').locator('input').check()
        await pg.locator('.mg-dialog .modal-buttons .btn', has_text='TXT로 묶기').click(); await pg.wait_for_timeout(800)
        sug=await ev("window.__sug")
        ok('구분선·바로 파일로 저장(저장 창에 묶음 이름)', sug and '_묶음_' in sug and sug.endswith('.txt'), sug)
        # PDF로 형식 바꾸면 단추 이름도 바뀜
        await ev("lulu.runCommand('mergeTxt')"); await pg.wait_for_timeout(400)
        await pg.locator('.mg-fmt .seg-btn', has_text='PDF 하나로').click(); await pg.wait_for_timeout(150)
        ok('형식을 PDF로 바꾸면 단추·선택 사항도 PDF용', await pg.locator('.mg-dialog .modal-buttons .btn.primary').inner_text()=='PDF로 묶기' and await pg.locator('.mg-opts label', has_text='새 쪽').count()==1)
        ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
