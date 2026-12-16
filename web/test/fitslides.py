import asyncio, subprocess, time, base64, io
from playwright.async_api import async_playwright
from pptx import Presentation
PORT=8860
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): c=bool(c); res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+repr(i)[:300]), flush=True)
LONG='\n'.join(f'- {i}번째 항목: 소제목 아래 본문이 길게 이어지는 경우를 시험하는 문장이다' for i in range(1,26))
MD=f'# 발표\n\n부제\n\n## 짧은 장\n\n- 하나\n- 둘\n\n## 긴 장\n\n### 소제목\n\n{LONG}\n\n끝 문단이다.\n'
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); pg=await b.new_page(viewport={'width':1440,'height':900}); ev=pg.evaluate; errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        await ev("(t)=>lulu.core.newUntitled(t,'f.md')", MD); await ev("lulu.core.activeView().focus()")
        await pg.keyboard.press('F5'); await pg.wait_for_timeout(500)
        await pg.keyboard.press('ArrowRight'); await pg.wait_for_timeout(300)
        short=await ev("(()=>{ const b=document.querySelector('.pr-body'); return [b.style.fontSize, b.scrollHeight<=b.clientHeight+1] })()")
        await pg.keyboard.press('ArrowRight'); await pg.wait_for_timeout(400)
        longf=await ev("(()=>{ const b=document.querySelector('.pr-body'); return [parseFloat(b.style.fontSize), b.scrollHeight<=b.clientHeight+1, b.clientHeight] })()")
        await pg.screenshot(path='/tmp/fit_present.png')
        await pg.keyboard.press('Escape')
        ok('발표 모드: 짧은 장은 그대로(100%), 긴 장은 본문 칸 안에 맞게 줄임', short==['100%', True] and longf[1] and 30<longf[0]<100, (short, longf))
        arr=await ev("(async()=>{ const b=await window.__lulu_exportBytes('pptx'); let s=''; for(let i=0;i<b.length;i+=0x8000) s+=String.fromCharCode.apply(null,b.subarray(i,i+0x8000)); return btoa(s) })()")
        open('/tmp/fit.pptx','wb').write(base64.b64decode(arr)); prs=Presentation('/tmp/fit.pptx')
        def body_pt(sl):
            bx=[sh for sh in sl.shapes if sh.has_text_frame and len(sh.text_frame.paragraphs)>=2]
            szs=[r.font.size.pt for p2 in bx[0].text_frame.paragraphs for r in p2.runs if r.font.size] if bx else []
            return max(szs) if szs else None
        s_short=body_pt(prs.slides[1]); s_long=body_pt(prs.slides[2])
        ratio=s_long/s_short
        ok('PPTX: 같은 장 수(3), 긴 장 글자 배율이 발표 모드와 거의 같음', len(prs.slides)==3 and abs(ratio*100-longf[0])<4, (len(prs.slides), s_short, s_long, round(ratio*100,1), longf[0]))
        ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
