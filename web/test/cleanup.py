import asyncio, subprocess, time
from playwright.async_api import async_playwright
PORT=8797
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+str(i)), flush=True)
MD='# 보고서\n\n본문 **굵게** 와 `코드`, [링크](https://a.com).\n\n## 표\n\n| 가 | 나 |\n|---|---|\n| 1 | 2 |\n\n> 인용\n'
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); ctx=await b.new_context(viewport={'width':1400,'height':860}); pg=await ctx.new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e))); ev=pg.evaluate
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        tools=await ev("[...document.querySelectorAll('.tool[data-tool]')].map(t=>t.dataset.tool)")
        ok('도구 막대에 MD 지우기·빈 줄·곧은/굽은 따옴표 단추(기호 다음)', tools[tools.index('symbols')+1:tools.index('symbols')+6]==['mdStrip','blankDel','joinAll','quoteStraight','quoteCurly'], tools)
        await pg.screenshot(path='/tmp/toolbar.png', clip={'x':0,'y':0,'width':1400,'height':80})
        await ev("(t)=>lulu.core.newUntitled(t,'정리.md')", MD); await pg.wait_for_timeout(150)
        await pg.locator('.tool[data-tool=mdStrip]').click(); await pg.wait_for_timeout(150)
        t=await ev("lulu.core.getText(lulu.core.activeDoc())")
        ok('MD 지우기: 기호 없애고 빈 줄까지 정리(표는 탭)', t=='보고서\n본문 굵게 와 코드, 링크.\n표\n가\t나\n1\t2\n인용', t)
        await ev("lulu.runCommand('undo')"); t2=await ev("lulu.core.getText(lulu.core.activeDoc())")
        ok('Ctrl+Z 한 번에 원래대로', t2==MD, t2)
        await ev("lulu.core.newUntitled('가\\n\\n\\n나\\n  \\n다','빈줄.txt')"); await pg.wait_for_timeout(100)
        await pg.locator('.tool[data-tool=blankDel]').click(); await pg.wait_for_timeout(100)
        ok('빈 줄 단추', await ev("lulu.core.getText(lulu.core.activeDoc())")=='가\n나\n다')
        await ev("lulu.core.newUntitled('그는 \"좋다\"고 했다. \\'정말\\' don\\'t\\n`x = \"a\"`','따옴표.md')"); await pg.wait_for_timeout(100)
        await pg.locator('.tool[data-tool=quoteCurly]').click(); await pg.wait_for_timeout(100)
        c=await ev("lulu.core.getText(lulu.core.activeDoc())")
        ok('굽은 따옴표로(마크다운 코드 안은 그대로)', c=='그는 “좋다”고 했다. ‘정말’ don’t\n`x = "a"`', c)
        await pg.locator('.tool[data-tool=quoteStraight]').click(); await pg.wait_for_timeout(100)
        s=await ev("lulu.core.getText(lulu.core.activeDoc())")
        ok('곧은 따옴표로 되돌리기', s=='그는 "좋다"고 했다. \'정말\' don\'t\n`x = "a"`', s)
        # 선택한 줄만
        await ev("lulu.core.newUntitled('# 하나\\n# 둘\\n# 셋','선택.md')"); await pg.wait_for_timeout(100)
        await ev("(()=>{const v=lulu.core.activeView(); const l=v.state.doc.line(2); v.dispatch({selection:{anchor:l.from,head:l.to}}); v.focus(); return 1})()")
        await pg.keyboard.press('Alt+Shift+x'); await pg.wait_for_timeout(100)
        ok('단축키 Alt+Shift+X, 선택한 줄만', await ev("lulu.core.getText(lulu.core.activeDoc())")=='# 하나\n둘\n# 셋')
        ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
