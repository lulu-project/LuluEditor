import asyncio, subprocess, time
from playwright.async_api import async_playwright
from PIL import Image
PORT=8862
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): c=bool(c); res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+repr(i)[:300]), flush=True)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); pg=await b.new_page(viewport={'width':1200,'height':700}); ev=pg.evaluate
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        for theme in ['themeLight','themeDark']:
            await ev(f"lulu.runCommand('{theme}')"); await pg.wait_for_timeout(200)
            await ev("lulu.core.newUntitled('첫째 줄 글자를 마우스로 끌어서 고르기 시험\\n둘째 줄\\n','s.txt')"); await pg.wait_for_timeout(200)
            ln=pg.locator('.cm-line').first; box=await ln.bounding_box()
            await pg.mouse.move(box['x']+20, box['y']+box['height']/2); await pg.mouse.down(); await pg.mouse.move(box['x']+260, box['y']+box['height']/2, steps=8); await pg.mouse.up(); await pg.wait_for_timeout(200)
            sel=await ev("(()=>{ const s=lulu.core.activeView().state.selection.main; return s.to-s.from })()")
            bgline=await ev("getComputedStyle(document.querySelector('.cm-activeLine')||document.body).backgroundColor")
            selbg=await ev("getComputedStyle(document.querySelector('.cm-focused .cm-selectionBackground')).backgroundColor")
            await pg.screenshot(path=f'/tmp/sel_{theme}.png', clip={'x':box['x'],'y':box['y'],'width':300,'height':box['height']})
            im=Image.open(f'/tmp/sel_{theme}.png').convert('RGB'); px=im.load(); W,H=im.size
            target=tuple(int(selbg[selbg.index('(')+1:-1].split(',')[i]) for i in range(3))
            hits=sum(1 for x in range(0,W,3) for y in range(0,H,3) if all(abs(px[x,y][i]-target[i])<6 for i in range(3)))
            ok(f'{theme}: 같은 줄을 마우스로 끌면 선택 색이 보임', sel>5 and bgline in ('rgba(0, 0, 0, 0)','transparent') and hits>40, (sel, bgline, selbg, hits))
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
