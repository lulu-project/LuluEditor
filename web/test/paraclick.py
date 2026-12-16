import asyncio, subprocess, time
from playwright.async_api import async_playwright
PORT=8848
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): c=bool(c); res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+repr(i)[:300]), flush=True)
DOC='첫 단락 첫 줄\n첫 단락 둘째 줄\n\n둘째 단락 한 줄\n\n셋째 단락 가\n셋째 단락 나\n셋째 단락 다\n'
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); ctx=await b.new_context(viewport={'width':1400,'height':900})
        await ctx.grant_permissions(['clipboard-read','clipboard-write'], origin=f'http://localhost:{PORT}')
        pg=await ctx.new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e))); ev=pg.evaluate
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        await ev("(t)=>lulu.core.newUntitled(t,'p.txt')", DOC); await pg.wait_for_timeout(200)
        g=pg.locator('.cm-lineNumbers .cm-gutterElement')
        num=lambda n: g.filter(has_text=f'^{n}$') if False else g.locator(f'xpath=self::*[normalize-space(text())="{n}"]')
        await num(7).click(); await pg.wait_for_timeout(300)
        sel=await ev("(()=>{ const v=lulu.core.activeView(), s=v.state.selection.main; return v.state.sliceDoc(s.from,s.to) })()")
        clip=await ev("navigator.clipboard.readText()")
        ok('줄 번호 7을 누르면 그 단락(6~8줄) 전체를 고르고 복사', sel=='셋째 단락 가\n셋째 단락 나\n셋째 단락 다' and clip==sel, (sel, clip))
        await num(1).click(); await pg.wait_for_timeout(200)
        await num(4).click(modifiers=['Shift']); await pg.wait_for_timeout(200)
        sel=await ev("(()=>{ const v=lulu.core.activeView(), s=v.state.selection.main; return v.state.sliceDoc(s.from,s.to) })()")
        ok('Shift+누르기: 앞 단락부터 그 단락까지 늘려 고르기', sel=='첫 단락 첫 줄\n첫 단락 둘째 줄\n\n둘째 단락 한 줄', sel)
        await ev("lulu.settings.paraClickCopy=false; navigator.clipboard.writeText('그대로')"); await num(4).click(); await pg.wait_for_timeout(200)
        ok('설정에서 끄면 고르기만(복사 안 함)', await ev("navigator.clipboard.readText()")=='그대로')
        await ev("lulu.settings.paraClickCopy=true")
        await ev("lulu.core.newUntitled('# 대전제\\n\\n본문1\\n\\n본문2\\n\\n## 소제목\\n\\n소본문\\n\\n## 다음\\n\\n끝\\n','h.md')"); await pg.wait_for_timeout(250)
        selt=lambda: ev("(()=>{ const v=lulu.core.activeView(), s=v.state.selection.main; return v.state.sliceDoc(s.from,s.to) })()")
        await num(7).click(); await pg.wait_for_timeout(200); a=await selt()
        await num(1).click(); await pg.wait_for_timeout(200); b2=await selt()
        await num(5).click(modifiers=['Control']); await pg.wait_for_timeout(200); c=await selt(); clip=await ev("navigator.clipboard.readText()")
        await num(3).click(modifiers=['Alt']); await pg.wait_for_timeout(200); d=await selt()
        ok('제목 줄: 그 장 전체 / Ctrl: 제목 아래 본문만(빈 줄 많아도) / Alt: 한 줄', a=='## 소제목\n\n소본문' and b2.startswith('# 대전제') and b2.endswith('끝') and c=='본문1\n\n본문2' and clip==c and d=='본문1', (a,b2,c,d))
        tips=await ev("[document.querySelector('.cm-lineNumbers')?.title||'', document.querySelector('.cm-bm-gutter')?.title||'']")
        ok('줄 번호·책갈피 칸에 마우스를 올리면 설명', '제목 줄' in tips[0] and '책갈피' in tips[1], tips)
        ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
