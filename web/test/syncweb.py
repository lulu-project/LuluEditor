import asyncio, subprocess, time
from playwright.async_api import async_playwright
PORT=8868
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): c=bool(c); res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+repr(i)[:300]), flush=True)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); pg=await b.new_page(); ev=pg.evaluate; errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
        await pg.add_init_script("window.showDirectoryPicker = async () => { const r = await navigator.storage.getDirectory(); const d = await r.getDirectoryHandle('gdrive', {create:true}); d.queryPermission = async()=>'granted'; return d; };")
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        await ev("lulu.settings.syncDevice='노트북'; lulu.core.newUntitled('웹에서 쓴 글','웹.md')")
        await ev("lulu.runCommand('syncSetup')"); await pg.wait_for_timeout(400)
        await pg.locator('.sy-dialog .btn', has_text='폴더 고르기').click(); await pg.wait_for_timeout(1200)
        await pg.locator('.sy-dialog .modal-buttons .btn').click()
        files=await ev("(async()=>{ const r=await navigator.storage.getDirectory(); const d=await (await (await r.getDirectoryHandle('gdrive')).getDirectoryHandle('LuluEditor')).getDirectoryHandle('노트북'); const out=[]; for await (const [n] of d.entries()) out.push(n); return out.sort() })()")
        ok('웹판: 고른 폴더에 LuluEditor/노트북/ 백업', files==['session.json','기록','임시문서'], files)
        await ev("lulu.settings.syncDevice='다른컴'"); await ev("lulu.runCommand('syncRestore')"); await pg.wait_for_timeout(600)
        devs=await pg.locator('.sy-dev').all_inner_texts()
        await pg.locator('.sy-dev', has_text='노트북').click(); await pg.locator('.sy-doc', has_text='웹.md').locator('input').check()
        n0=await ev("lulu.core.app.docs.length")
        await pg.locator('.sy-dialog .modal-buttons .btn', has_text='고른 문서 열기').click(); await pg.wait_for_timeout(400)
        n1=await ev("lulu.core.app.docs.length"); t=await ev("lulu.core.getText(lulu.core.activeDoc())")
        ok('웹판: 불러오기 창에 기기 목록, 고른 문서가 새 탭으로', any('노트북' in d for d in devs) and n1==n0+1 and t=='웹에서 쓴 글', (devs,n0,n1,t))
        ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
