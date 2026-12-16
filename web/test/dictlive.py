# 말하는 중 미리 보기(커서 자리 흐린 글) + 쉬지 않고 길게 말할 때 정해진 길이마다 먼저 넣기
import asyncio, subprocess, time
from playwright.async_api import async_playwright
PORT=8783
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+str(i)), flush=True)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(args=['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-audio-capture=/tmp/longspeech.wav'])
        ctx=await b.new_context(viewport={'width':1400,'height':900}); ctx.set_default_timeout(8000)
        await ctx.grant_permissions(['microphone'], origin=f'http://localhost:{PORT}')
        pg=await ctx.new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e))); ev=pg.evaluate
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        # 설정 화면에 새 항목
        await ev("lulu.runCommand('prefs')"); await pg.wait_for_timeout(400)
        await pg.locator('.set-nav-btn', has_text='파일').click(); await pg.wait_for_timeout(300)
        txt=await ev("document.querySelector('.modal').textContent")
        ok('설정에 ‘한 번에 넣는 최대 길이’·‘말하는 중 미리 보기’ 항목', '한 번에 넣는 최대 길이' in txt and '말하는 중 미리 보기' in txt and '2초마다' in txt, txt[:100])
        await pg.locator('.seg button, .seg .seg-btn', has_text='6초').first.click(); await pg.wait_for_timeout(100)
        await pg.locator('.seg button, .seg .seg-btn', has_text='1.5초마다').first.click(); await pg.wait_for_timeout(100)
        v=await ev("[lulu.settings.dictationMaxSec, lulu.settings.dictationPreview]")
        ok('고르면 저장됨(6초, 1.5초마다)', v==[6,1500], v)
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
        await ev("lulu.core.newUntitled('회의 메모: ','받아쓰기.md')"); await pg.wait_for_timeout(150)
        await ev("""(()=>{const v=lulu.core.activeView(); v.dispatch({selection:{anchor:v.state.doc.length}}); v.focus();
          window.__calls=[]; window.__ghosts=[]; let n=0;
          window.__lulu_dictationMock=(a)=>{ const s=a.length/16000; window.__calls.push(s); return new Promise(r=>setTimeout(()=>r(`[${s.toFixed(1)}초]`),150)); };
          setInterval(()=>{ const g=document.querySelector('.cm-dict-ghost'); if(g) window.__ghosts.push([g.textContent.trim(), lulu.core.getText(lulu.core.activeDoc()).includes(g.textContent.trim())]); },200);
          return 1})()""")
        await pg.locator('.tool[data-tool=dictate]').click()
        await pg.wait_for_timeout(3200)
        g1=await ev("[document.querySelector('.cm-dict-ghost')?.textContent||'', document.querySelector('.dict-panel .dict-live')?.textContent||'', lulu.core.getText(lulu.core.activeDoc())]")
        await pg.screenshot(path='/tmp/dictlive.png', clip={'x':0,'y':0,'width':1400,'height':900})
        ok('말하는 도중(3초) 커서 자리에 흐린 미리 보기 글이 보이고 문서에는 아직 안 들어감', '초]' in g1[0] and g1[2]=='회의 메모: ', g1)
        ok('받아쓰기 상자에도 같은 미리 보기 글', g1[1].strip()==g1[0].strip(), g1)
        await pg.wait_for_timeout(4800)
        t=await ev("lulu.core.getText(lulu.core.activeDoc())")
        ok('쉬지 않고 말해도 6초쯤 되면 먼저 확정해 넣음', t.startswith('회의 메모: [') and '초]' in t, t)
        await pg.wait_for_timeout(5000)
        await pg.keyboard.press('Alt+d'); await pg.wait_for_timeout(1200)
        t=await ev("lulu.core.getText(lulu.core.activeDoc())"); calls=await ev("window.__calls"); gh=await ev("window.__ghosts")
        finals=[x for x in t.replace('회의 메모: ','').split(' ') if x]
        print('  문서:', t); print('  엔진 호출 길이(초):', [round(c,1) for c in calls])
        fl=[float(x.strip('[]초')) for x in finals]
        ok('확정 조각은 모두 6초 이하, 14초 말이 3조각 안팎으로 나뉨', fl and max(fl)<=6.1 and 2<=len(fl)<=4, fl)
        ok('미리 보기를 여러 번 함(확정보다 엔진 호출이 많음)', len(calls)>len(fl)+2, (len(calls), len(fl)))
        ok('미리 보기 글은 문서에 들어간 적 없음(흐린 글 따로)', gh and not any(x[1] and x[0] not in finals for x in gh), gh[:5])
        st=await ev("[window.__lulu_dictState, !!document.querySelector('.cm-dict-ghost')]")
        ok('멈추면 흐린 글 사라짐', st==['idle',False], st)
        h0=await ev("lulu.runCommand('undo'), lulu.core.getText(lulu.core.activeDoc())")
        ok('되돌리기 가능', len(h0)<len(t), h0)
        # 미리 보기 끄기
        await ev("lulu.settings.dictationPreview=0; window.__calls=[]; 1")
        await pg.locator('.tool[data-tool=dictate]').click(); await pg.wait_for_timeout(3000)
        g=await ev("[!!document.querySelector('.cm-dict-ghost'), window.__calls.length]")
        await pg.keyboard.press('Alt+d'); await pg.wait_for_timeout(800)
        ok('미리 보기를 끄면 흐린 글·추가 엔진 호출 없음', g==[False,0], g)
        print(errs or 'no page errors'); ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
