import asyncio, subprocess, time, re
from playwright.async_api import async_playwright
PORT=8833
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+str(i)[:400]), flush=True)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); ctx=await b.new_context(viewport={'width':1400,'height':900})
        await ctx.add_init_script("window.print = function(){ try { (window.top.__printed = window.top.__printed || []).push(document.documentElement.outerHTML); } catch(e){} };")
        pg=await ctx.new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e))); ev=pg.evaluate
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        await ev("lulu.core.newUntitled('# 첫째 문서\\n\\n마크다운 본문.\\n','가_첫째.md')")
        await ev("lulu.core.newUntitled('Ⅰ. 개요\\n\\n1. 배경\\n둘째 문서 본문.\\n','나_둘째.txt')")
        await ev("lulu.core.newUntitled('빼 둘 메모\\n','다_메모.txt')")
        await ev("lulu.core.activeView().focus()"); await pg.keyboard.press('Control+Alt+Shift+p'); await pg.wait_for_timeout(400)
        names=await pg.locator('.mg-row .mg-name').all_inner_texts()
        ok('Ctrl+Alt+Shift+P: 열린 문서들이 목록에', names==['가_첫째.md','나_둘째.txt','다_메모.txt'], names)
        async with pg.expect_file_chooser() as fc:
            await pg.locator('.mg-top .btn', has_text='파일 추가').click()
        await (await fc.value).set_files('/tmp/세번째_보고서.txt'); await pg.wait_for_timeout(500)
        names=await pg.locator('.mg-row .mg-name').all_inner_texts()
        ok('파일 추가(EUC-KR 글자 파일)', names[-1]=='세번째_보고서.txt', names)
        # 끌어서 순서 바꾸기: 세번째를 맨 위로
        src=pg.locator('.mg-row').nth(3); dst=pg.locator('.mg-row').nth(0)
        sb=await src.bounding_box(); db=await dst.bounding_box()
        await src.drag_to(dst, target_position={'x': 40, 'y': 4}); await pg.wait_for_timeout(300)
        names=await pg.locator('.mg-row .mg-name').all_inner_texts()
        ok('끌어서 맨 위로', names[0]=='세번째_보고서.txt', names)
        # ↓ 단추로 첫째를 아래로 한 칸(세번째, 나, 가, 다 → 기대) — 현재 [세, 가, 나, 다]에서 가를 아래로
        await pg.locator('.mg-row', has_text='가_첫째.md').locator('button[title="아래로"]').click(); await pg.wait_for_timeout(150)
        await pg.locator('.mg-row', has_text='다_메모.txt').locator('input[type=checkbox]').uncheck(); await pg.wait_for_timeout(150)
        names=await pg.locator('.mg-row .mg-name').all_inner_texts(); cnt=await pg.locator('.mg-count').inner_text()
        ok('↓ 단추·체크 끄기', names==['세번째_보고서.txt','나_둘째.txt','가_첫째.md','다_메모.txt'] and cnt.startswith('3개'), (names,cnt))
        await pg.locator('.mg-opts label', has_text='목차').locator('input').check()
        await pg.locator('.mg-opts label', has_text='문서 앞에 파일 이름').locator('input').check()
        await pg.screenshot(path='/tmp/mg_dialog.png')
        await pg.locator('.modal-buttons .btn', has_text='PDF로 묶기').click(); await pg.wait_for_timeout(3000)
        got=await ev("window.__printed||[]")
        html=got[0] if got else ''
        secs=re.findall(r'<section class="doc page">(.*?)</section>', html, re.S)
        toc=re.findall(r'<li>(.*?)</li>', (re.search(r'<section class="toc">(.*?)</section>', html, re.S) or [None,''])[1] if re.search(r'<section class="toc">', html) else '')
        ok('하나로 묶은 문서: 정한 순서·빠진 문서 제외·EUC-KR 글자 정상', len(secs)==3 and 'Ⅲ. 결론' in secs[0] and 'EUC-KR로 저장된' in secs[0] and '둘째 문서' in secs[1] and '첫째 문서' in secs[2] and '빼 둘 메모' not in html, [s[:60] for s in secs])
        ok('목차(첫 제목 또는 파일 이름)와 파일 이름 표시', toc==['Ⅲ. 결론','Ⅰ. 개요','첫째 문서'] and html.count('class="doc-name"')==3, toc)
        p2=await ctx.new_page(); await p2.set_content(html); await p2.wait_for_timeout(300)
        await p2.pdf(path='/tmp/merged.pdf', format='A4', print_background=True, prefer_css_page_size=True)
        ok('설정이 다음에도 기억됨', await ev("!!(lulu.settings.mergePdfOpts && lulu.settings.mergePdfOpts.toc)"))
        ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
