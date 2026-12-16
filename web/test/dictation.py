import asyncio, subprocess, time
from playwright.async_api import async_playwright
PORT=8782
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+str(i)), flush=True)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(args=['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-audio-capture=/tmp/speech.wav'])
        ctx=await b.new_context(viewport={'width':1400,'height':900}); ctx.set_default_timeout(8000)
        await ctx.grant_permissions(['microphone'], origin=f'http://localhost:{PORT}')
        reqs=[]; ctx.on('request', lambda r: reqs.append(r.url))
        await ctx.route('**/huggingface.co/**', lambda r: r.abort())
        pg=await ctx.new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e))); ev=pg.evaluate
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        await ev("lulu.core.newUntitled('첫 줄: ','받아쓰기.md')"); await pg.wait_for_timeout(150)
        await ev("(()=>{const v=lulu.core.activeView(); v.dispatch({selection:{anchor:v.state.doc.length}}); v.focus(); window.__segs=[]; lulu.settings.dictationPreview=0; let n=0; window.__lulu_dictationMock=(a)=>{ window.__segs.push(a.length/16000); return `문장${++n}입니다.`; }; return 1})()")
        await pg.locator('.tool[data-tool=dictate]').click()
        await pg.wait_for_timeout(600)
        st=await ev("[window.__lulu_dictState, !!document.querySelector('.dict-panel'), document.querySelector('.tool[data-tool=dictate]').getAttribute('aria-pressed')]")
        ok('받아쓰기 시작: 듣는 중 상자·도구 단추 눌림', st==['listening',True,'true'], st)
        await pg.wait_for_timeout(5200)
        await pg.screenshot(path='/tmp/dict.png', clip={'x':0,'y':0,'width':1400,'height':900})
        await pg.keyboard.press('Alt+d'); await pg.wait_for_timeout(800)
        t=await ev("lulu.core.getText(lulu.core.activeDoc())"); segs=await ev("window.__segs")
        ok('말을 멈출 때마다 한 문장씩 커서 자리에 들어감(띄어쓰기 맞춤)', t.startswith('첫 줄: 문장1입니다. 문장2입니다.') and len(segs)>=2 and 1.4<segs[0]<2.6, (t, segs))
        st=await ev("[window.__lulu_dictState, !!document.querySelector('.dict-panel')]")
        ok('Alt+D로 멈춤 → 상자 사라짐', st==['idle',False], st)
        u=await ev("lulu.runCommand('undo'), lulu.core.getText(lulu.core.activeDoc())")
        # 실제 엔진 경로: 모델 서버에 못 닿으면 알림
        await ev("(()=>{ window.__lulu_dictationMock=null; window.__toasts=[]; new MutationObserver(m=>m.forEach(r=>r.addedNodes.forEach(n=>{ if(n.nodeType===1 && n.matches && n.matches('.toast')) window.__toasts.push(n.textContent) }))).observe(document.body,{childList:true,subtree:true}); return 1 })()")
        await pg.locator('.tool[data-tool=dictate]').click(); await pg.wait_for_timeout(300)
        title=await pg.locator('.modal-title').inner_text()
        dlgtxt=await pg.locator('.modal').inner_text()
        ok('내려받기 안내에 엔진 이름·용량 표시', '경량' in dlgtxt and '약 80MB' in dlgtxt, dlgtxt[:160])
        await pg.locator('.modal .btn', has_text='내려받고 시작').click()
        await pg.wait_for_timeout(12000)
        toast=' | '.join(await ev("window.__toasts"))
        hf=[u for u in reqs if 'huggingface.co' in u]
        body=await ev("document.querySelector('.modal')?.textContent||''") if False else ''
        ok('첫 사용 안내 → 기본 엔진(경량 Whisper base)을 받으러 감', title=='받아쓰기 엔진 내려받기' and any('Xenova/whisper-base' in u for u in hf) and not any('large-v3-turbo' in u for u in hf), (title, hf[:3]))
        ok('받지 못하면 인터넷 확인 알림, 상태 원래대로', '인터넷 연결' in toast and await ev("window.__lulu_dictState")=='idle', (toast, await ev("window.__lulu_dictState")))
        # 설정에서 엔진 바꾸기
        await ev("lulu.runCommand('prefs')"); await pg.wait_for_timeout(400)
        await pg.locator('.set-nav-btn', has_text='파일').click(); await pg.wait_for_timeout(300)
        items=await ev("[...document.querySelectorAll('.model-item')].map(i=>[i.querySelector('.model-name').textContent, i.classList.contains('on')])")
        ok('설정에 엔진 4종(초경량·경량·표준·정밀), 기본은 경량', len(items)==4 and [i[0].split(' ')[0] for i in items]==['초경량','경량','표준','정밀'] and items[1][1], items)
        await pg.locator('.model-pick', has_text='초경량').click(); await pg.wait_for_timeout(150)
        v=await ev("[lulu.settings.dictationModel, document.querySelectorAll('.model-item.on').length]")
        ok('엔진을 초경량으로 바꾸면 저장·선택 표시', v==['tiny',1], v)
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
        reqs.clear()
        await ev("window.__toasts=[]")
        await pg.locator('.tool[data-tool=dictate]').click(); await pg.wait_for_timeout(300)
        d2=await pg.locator('.modal').inner_text()
        await pg.locator('.modal .btn', has_text='내려받고 시작').click(); await pg.wait_for_timeout(6000)
        hf2=[u for u in reqs if 'huggingface.co' in u]
        ok('바꾼 엔진(초경량 tiny)으로 안내·내려받기', '초경량' in d2 and '약 40MB' in d2 and any('Xenova/whisper-tiny' in u for u in hf2) and not any('whisper-base' in u for u in hf2), (d2[:120], hf2[:2]))
        print(errs or 'no page errors'); ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
