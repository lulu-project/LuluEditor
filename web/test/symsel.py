import asyncio, subprocess, time, io
from PIL import Image
from playwright.async_api import async_playwright
PORT=8774
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+str(i)), flush=True)
def hexrgb(s): s=s.strip().lstrip('#'); return tuple(int(s[i:i+2],16) for i in (0,2,4))
def dist(a,b): return sum(abs(x-y) for x,y in zip(a,b))
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); ctx=await b.new_context(viewport={'width':1400,'height':860}); ctx.set_default_timeout(4000)
        pg=await ctx.new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e))); ev=pg.evaluate
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        await ev("lulu.core.newUntitled('가나다라마바사          아자차카타파하\\n둘째 줄 문장입니다\\n```\\n코드 블록 안의 글자          끝\\n```','sel.md')"); await pg.wait_for_timeout(200)
        # 선택 영역이 현재 줄·코드 블록에서도 보이는지 (모든 테마, 화면 픽셀로 확인)
        bad=[]
        for t in ['pure-white','soft-ivory','nordic-blue','mint-breeze','rose-paper','slate-dark','midnight-navy','deep-forest','graphite','high-contrast']:
            await ev(f"window.__lulu_choose('{t}')"); await pg.wait_for_timeout(320)
            for line,(a,bb) in [(1,(0,26)),(4,(0,25))]:
                await ev(f"(()=>{{const v=lulu.core.activeView(); const l=v.state.doc.line({line}); v.dispatch({{selection:{{anchor:l.from+{a},head:l.from+{bb}}}}}); v.focus();}})()")
                await pg.wait_for_timeout(80)
                # 공백 구간(글자 없는 곳)의 가운데 좌표
                box=await ev(f"(()=>{{const v=lulu.core.activeView(); const l=v.state.doc.line({line}); const i=v.state.doc.sliceString(l.from,l.to).indexOf('     '); const c1=v.coordsAtPos(l.from+i+1), c2=v.coordsAtPos(l.from+i+4); return [(c1.left+c2.left)/2, (c1.top+c1.bottom)/2]}})()")
                png=await pg.screenshot(clip={'x':box[0]-2,'y':box[1]-2,'width':4,'height':4})
                px=Image.open(io.BytesIO(png)).convert('RGB').getpixel((2,2))
                bg=hexrgb(await ev("getComputedStyle(document.documentElement).getPropertyValue('--bg')"))
                sel=hexrgb(await ev("getComputedStyle(document.documentElement).getPropertyValue('--sel')"))
                if dist(px,bg) < 40 or dist(px,sel) > 40: bad.append((t,line,px,bg,sel))
            if t in ('soft-ivory','graphite'): await pg.screenshot(path=f'/tmp/sel_{t}.png', clip={'x':0,'y':100,'width':900,'height':260})
        ok('모든 테마: 현재 줄·코드 블록에서도 선택 영역이 선명하게 보임(화면 픽셀 확인)', not bad, bad)
        await ev("window.__lulu_choose('pure-white')")
        # 특수 기호 막대
        await pg.locator('.tool[data-tool=symbols]').click(); await pg.wait_for_timeout(200)
        vis=await ev("!document.querySelector('.symbar').hidden")
        await ev("(()=>{const v=lulu.core.activeView(); v.dispatch({selection:{anchor:0}}); v.focus();})()")
        await pg.locator('.sym-head', has_text='화살표').click(); await pg.locator('.sym', has_text='→').first.click(); await pg.wait_for_timeout(100)
        t1=await ev("lulu.core.getText(lulu.core.activeDoc()).slice(0,3)")
        focus=await ev("!!document.activeElement.closest('.cm-editor')")
        acc=await ev("[document.querySelectorAll('.sym-sec.open').length, document.querySelector('.sym-sec.open .sym-head').textContent]")
        ok('기호 막대 펼치기·아코디언(한 분류씩 열림)·커서 위치에 삽입·편집 창 포커스 유지', vis and t1=='→가나' and focus and acc==[1,'화살표'], (vis,t1,focus,acc))
        await ev("(()=>{const v=lulu.core.activeView(); const l=v.state.doc.line(2); v.dispatch({selection:{anchor:l.from, head:l.from+2}}); v.focus();})()")
        await pg.locator('.sym-head', has_text='괄호·따옴표').click(); await pg.locator('.sym', has_text='「」').click(); await pg.wait_for_timeout(100)
        t2=await ev("lulu.core.activeView().state.doc.line(2).text")
        ok('짝 기호는 선택한 글자를 감쌈', t2.startswith('「둘째」'), t2)
        rec=await ev("[...document.querySelectorAll('.sym-recent .sym')].map(b=>b.textContent)")
        ok('최근 쓴 기호가 앞에 모임', rec[:2]==['「」','→'], rec)
        await pg.keyboard.press('Control+f'); await pg.wait_for_timeout(100)
        await pg.locator('.sym', has_text='→').first.click(); await pg.wait_for_timeout(100)
        fv=await pg.locator('.find-panel textarea').nth(0).input_value()
        ok('찾기 입력창에 커서가 있으면 그 입력창에 삽입', '→' in fv, fv)
        await pg.keyboard.press('Escape')
        await pg.locator('.sym-head', has_text='내 기호').click(); await pg.locator('.sym-add').click(); await pg.wait_for_timeout(100)
        await pg.locator('.modal input').fill('▣ (주)'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(150)
        mine=await ev("lulu.settings.mySymbols")
        ok('내 기호 추가', mine==['▣','(주)'], mine)
        await pg.screenshot(path='/tmp/symbar.png', clip={'x':0,'y':0,'width':1400,'height':260})
        await pg.reload(); await pg.wait_for_timeout(600)
        keep=await ev("[!document.querySelector('.symbar').hidden, lulu.settings.recentSymbols.length]")
        ok('다시 열어도 기호 막대·최근 기호 유지', keep[0] and keep[1]>=2, keep)
        ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
