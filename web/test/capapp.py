import asyncio, subprocess, time, base64
from playwright.async_api import async_playwright
PORT=8806
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
MOCK='''window.__capLog=[]; window.__capClip='AI 답변 **굵게**\\n\\n## 제목';
window.__lulu_capMock={
 Filesystem:{ writeFile: async(o)=>{ __capLog.push(['write',o.path,o.directory,atob(o.data).length]); return {uri:'file:///cache/'+o.path}; }, stat: async(o)=>{ if(window.__capExists && window.__capExists.includes(o.path)) return {}; throw new Error('no'); } },
 Share:{ share: async(o)=>{ __capLog.push(['share',o.files[0],o.title]); } },
 Clipboard:{ read: async()=>({value:window.__capClip}), write: async(o)=>{ __capLog.push(['clip',o.string]); window.__capClip=o.string; } },
 App:{ addListener:(n,f)=>{ window.__capBack=f; }, minimizeApp: async()=>{ __capLog.push(['minimize']); } } };'''
res=[]
def ok(n,c,i=''): res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+str(i)), flush=True)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); ctx=await b.new_context(viewport={'width':412,'height':860}, device_scale_factor=2.6, is_mobile=True, has_touch=True)
        await ctx.add_init_script(MOCK)
        pg=await ctx.new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e))); ev=pg.evaluate
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(700)
        cls=await ev("document.documentElement.classList.contains('cap-app')")
        tools=await ev("[...document.querySelectorAll('.tool[data-tool]')].map(t=>t.dataset.tool)")
        ok('앱 모드: 휴대폰 표시, 자주 쓰는 단추가 앞(바꿔 붙이기·MD 지우기…), 받아쓰기 숨김', cls and tools[:5]==['pasteReplace','mdStrip','blankDel','joinAll','copyAll'] and 'dictate' not in tools, tools[:8])
        await pg.screenshot(path='/tmp/cap_phone.png')
        await ev("lulu.core.newUntitled('','메모.md')"); await pg.wait_for_timeout(200)
        await pg.locator('.tool[data-tool=pasteReplace]').click(); await pg.wait_for_timeout(200)
        t=await ev("lulu.core.getText(lulu.core.activeDoc())")
        ok('바꿔 붙이기: 앱 클립보드에서 읽음', t=='AI 답변 **굵게**\n\n## 제목', t)
        await pg.locator('.tool[data-tool=mdStrip]').click(); await pg.wait_for_timeout(150)
        await pg.locator('.tool[data-tool=copyAll]').click(); await pg.wait_for_timeout(200)
        log=await ev("__capLog")
        ok('MD 지우기 후 전체 복사: 앱 클립보드에 씀', ['clip','AI 답변 굵게\n제목'] in log, log)
        # 저장: 문서 폴더
        await ev("lulu.runCommand('save')"); await pg.wait_for_timeout(300)
        btns=await ev("[...document.querySelectorAll('.modal-buttons .btn')].map(b=>b.textContent)")
        await pg.locator('.modal-buttons .btn', has_text='문서 폴더에 저장').click(); await pg.wait_for_timeout(300)
        log=await ev("__capLog")
        ok('저장: 문서 폴더(문서/루루에디터)에 저장, 저장됨 표시', btns==['취소','다른 앱으로 보내기','문서 폴더에 저장'] and any(l[0]=='write' and l[1]=='루루에디터/메모.md' and l[2]=='DOCUMENTS' for l in log) and await ev("!lulu.core.activeDoc().dirty"), (btns,log))
        await ev("window.__capExists=['루루에디터/메모.hwpx']")
        await ev("lulu.runCommand('exportHwpx')"); await pg.wait_for_timeout(1500)
        await pg.locator('.modal-buttons .btn', has_text='문서 폴더에 저장').click(); await pg.wait_for_timeout(300)
        log=await ev("__capLog")
        ok('HWPX 내보내기: 같은 이름이 있으면 (2)를 붙여 저장', any(l[0]=='write' and l[1]=='루루에디터/메모 (2).hwpx' and l[3]>5000 for l in log), log[-2:])
        await ev("lulu.runCommand('exportDocx')"); await pg.wait_for_timeout(1500)
        await pg.locator('.modal-buttons .btn', has_text='다른 앱으로 보내기').click(); await pg.wait_for_timeout(300)
        log=await ev("__capLog")
        ok('워드 내보내기: 다른 앱으로 보내기(공유)', any(l[0]=='share' and l[2]=='메모.docx' for l in log) and any(l[0]=='write' and l[2]=='CACHE' for l in log), log[-2:])
        # 뒤로 가기: 창 열려 있으면 닫고, 없으면 앱 내림
        await ev("lulu.runCommand('prefs')"); await pg.wait_for_timeout(300)
        await ev("window.__capBack()"); await pg.wait_for_timeout(200)
        closed=await ev("!document.querySelector('.modal-back')")
        await ev("window.__capBack()"); await pg.wait_for_timeout(100)
        ok('뒤로 가기: 열린 창 닫기 → 없으면 앱 내리기', closed and ['minimize'] in await ev("__capLog"))
        w=await ev("[document.documentElement.scrollWidth, innerWidth]")
        ok('휴대폰 폭에서 화면 넘침 없음', w[0]<=w[1], w)
        ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
