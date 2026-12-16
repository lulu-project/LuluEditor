import asyncio, subprocess, time, re
from playwright.async_api import async_playwright
PORT=8832
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+str(i)[:300]), flush=True)
MD='# 보고서 제목\n\n본문 **굵게** 문단.\n\n| 항목 | 값 |\n|---|---|\n| 가 | 1 |\n\n```mermaid\nflowchart LR\n  A-->B\n```\n\n```js\nconst a = 1;\n```\n'
TXT='Ⅰ. 개요\n\n1. 배경\n본 평가는 기술의 가치를 산정한다.\n\n가. 범위\n- 대상 기술\n'
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); ctx=await b.new_context(viewport={'width':1400,'height':900})
        await ctx.add_init_script("window.print = function(){ try { (window.top.__printed = window.top.__printed || []).push(document.documentElement.outerHTML); } catch(e){} };")
        pg=await ctx.new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e))); ev=pg.evaluate
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        # 마크다운: 미리보기 안 열고 Ctrl+P
        await ev("(t)=>lulu.core.newUntitled(t,'보고서.md')", MD); await ev("lulu.core.activeView().focus()")
        await pg.keyboard.press('Control+p'); await pg.wait_for_timeout(2500)
        got=await ev("window.__printed||[]")
        ok('마크다운: 미리보기 없이 Ctrl+P로 인쇄 창', len(got)==1 and '<h1>보고서 제목</h1>' in got[0] and '<table>' in got[0] and '<img' in got[0] and '<pre>const a = 1;</pre>' in got[0] and '@page { size: A4' in got[0], got[0][-600:] if got else got)
        html_md=got[0] if got else ''
        # 텍스트(.txt) 문서도 됨 + PDF로 저장(Ctrl+Alt+P)
        await ev("(t)=>lulu.core.newUntitled(t,'평가.txt')", TXT); await ev("lulu.core.activeView().focus()")
        await pg.keyboard.press('Control+Alt+p'); await pg.wait_for_timeout(2000)
        got=await ev("window.__printed||[]")
        toast=await ev("[...document.querySelectorAll('.toast')].map(t=>t.textContent).join('|')")
        ok('텍스트 문서도 PDF로 저장(인쇄 창에서 PDF 안내)', len(got)==2 and 'Ⅰ. 개요' in got[1] and 'PDF로 저장' in toast, (len(got), toast))
        # 미리보기 더보기 메뉴의 PDF 항목도 동작
        await ev("(t)=>lulu.core.newUntitled(t,'세번째.md')", MD); await ev("lulu.core.activeView().focus()")
        await pg.keyboard.press('Alt+p'); await pg.wait_for_timeout(800)
        await pg.locator('.pv-bar button[title^="더보기"]').first.click(); await pg.wait_for_timeout(200)
        await pg.locator('.pop-item', has_text='PDF로 저장').first.click(); await pg.wait_for_timeout(2500)
        ok('미리보기 메뉴의 PDF로 저장도 동작', len(await ev("window.__printed||[]"))==3)
        # 만든 종이 모양을 PDF로 찍어 보기
        p2=await ctx.new_page(); await p2.set_content(html_md); await p2.wait_for_timeout(300)
        await p2.pdf(path='/tmp/print_md.pdf', format='A4', print_background=True, prefer_css_page_size=True)
        ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
