# 주요 기능 빠른 점검(되살린 작업 환경에서 기존 기능이 그대로인지)
import asyncio, subprocess, time, base64, zipfile, sys, warnings
from playwright.async_api import async_playwright
warnings.filterwarnings('ignore'); sys.path.insert(0,'/mnt/skills/plugins/hwpx-filler/scripts')
from hwpx_lib import verify
PORT=8814
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+str(i)), flush=True)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); ctx=await b.new_context(viewport={'width':1400,'height':900})
        await ctx.grant_permissions(['clipboard-read','clipboard-write'], origin=f'http://localhost:{PORT}')
        pg=await ctx.new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e))); ev=pg.evaluate
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        await ev("lulu.runCommand('new')"); await ev("lulu.core.activeView().focus()")
        await pg.keyboard.insert_text('# 보고서 제목\n\n본문 **굵게** 문단.\n둘째 줄.\n\n| 가 | 나 |\n|---|---|\n| 1 | 2 |\n')
        await pg.wait_for_timeout(600)
        ok('첫 줄 제목', await ev("lulu.core.activeDoc().name")=='보고서 제목')
        arr=await ev("(async()=>{ const b=await window.__lulu_exportBytes('hwpx'); let s=''; for(let i=0;i<b.length;i+=0x8000) s+=String.fromCharCode.apply(null,b.subarray(i,i+0x8000)); return btoa(s) })()")
        open('/tmp/smoke.hwpx','wb').write(base64.b64decode(arr)); ok('HWPX 내보내기·구조 점검', not verify('/tmp/smoke.hwpx'))
        await ev("lulu.runCommand('lang-markdown')"); await ev("lulu.core.activeView().focus()"); await pg.keyboard.press('Alt+p'); await pg.wait_for_timeout(900)
        fr=pg.frame_locator('.pv-iframe'); ok('미리보기(제목·표)', await fr.locator('h1').inner_text()=='보고서 제목' and await fr.locator('table').count()==1)
        await pg.keyboard.press('Alt+p'); await pg.wait_for_timeout(200)
        await pg.locator('.tool[data-tool=mdStrip]').click(); await pg.wait_for_timeout(200)
        t=await ev("lulu.core.getText(lulu.core.activeDoc())")
        ok('MD 지우기', t=='보고서 제목\n본문 굵게 문단.\n둘째 줄.\n가\t나\n1\t2', t)
        await ev("lulu.runCommand('undo')"); await pg.keyboard.press('Control+h'); await pg.wait_for_timeout(200)
        await pg.locator('.find-panel textarea').nth(0).fill('문단'); await pg.locator('.find-panel textarea').nth(1).fill('단락')
        await pg.locator('.find-panel button', has_text='모두 바꾸기').first.click(); await pg.wait_for_timeout(300)
        ok('찾아 바꾸기', '단락.' in await ev("lulu.core.getText(lulu.core.activeDoc())"))
        await pg.keyboard.press('Escape')
        await ev("(()=>{ window.__lulu_dictationMock=()=>'모의 문장.'; return 1 })()")
        ok('받아쓰기 기본은 이 컴퓨터', await ev("lulu.settings.dictationSource")=='local')
        ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
