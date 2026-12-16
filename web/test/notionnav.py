# 노션 링크 따라가기: 미리보기·편집기에서 노션 페이지 링크를 누르면 앱 안에서 열림, 뒤로·상위·링크 목록
import asyncio, subprocess, time
from playwright.async_api import async_playwright
PORT=8793
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): c=bool(c); res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+repr(i)[:400]), flush=True)
MOCK=open('/home/claude/lulu/test/notionmock.js',encoding='utf-8').read(); PNG=open('/home/claude/lulu/dist/test_photo.png','rb').read()
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); ctx=await b.new_context(viewport={'width':1360,'height':860}, device_scale_factor=2); ctx.set_default_timeout(6000)
        await ctx.add_init_script(MOCK+"\n;window.__nm=createNotionMock(location.origin); window.__lulu_notionMock=async(m,p,b,u)=>window.__nm.handle(m,p,b,u); window.__opened=[]; window.open=(u)=>{window.__opened.push(u); return null};")
        await ctx.route('**/img/**', lambda r: r.fulfill(status=200, content_type='image/png', body=PNG))
        pg=await ctx.new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e))); ev=pg.evaluate
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        active="lulu.core.activeDoc().name"; ntabs="lulu.core.app.docs.filter(d=>d.notion).length"; gets="__nm.log.filter(x=>x[0]==='GET'&&/markdown$/.test(x[1])).length"
        ok('노션 문서가 아니면 노션 줄이 안 보임', await ev("document.querySelector('.notion-bar').hidden"))
        await ev("lulu.runCommand('notionImport')"); await pg.wait_for_timeout(400)
        await pg.locator('.nt-item', has_text='주간 회의').dblclick(); await pg.wait_for_timeout(900)
        bar=await ev("(()=>{const b=document.querySelector('.notion-bar'); return {hidden:b.hidden, title:b.querySelector('.nb-title')?.textContent, dis:[...b.querySelectorAll('.nb-nav')].map(x=>x.disabled)}})()")
        ok('가져오면 노션 줄(뒤로·상위·새로 고침·제목)이 보임, 처음엔 뒤로·상위 꺼짐', bar=={'hidden':False,'title':'주간 회의','dis':[True,True,False]}, bar)
        await ev("document.activeElement && lulu.core.activeView().focus()"); await pg.keyboard.press('Alt+p'); await pg.wait_for_timeout(900)
        fr=pg.frame_locator('.pv-iframe')
        await fr.locator('a', has_text='하위 페이지').dispatch_event('click'); await pg.wait_for_timeout(1200)
        ok('미리보기에서 하위 페이지 링크를 누르면 앱 안에서 그 페이지가 열림', await ev(active)=='하위 페이지.md' and await ev(ntabs)==2 and await ev("__opened.length")==0, [await ev(active), await ev("__opened")])
        pv=await fr.locator('h2').first.inner_text()
        ok('들어간 페이지가 미리보기에 마크다운으로 보임', pv=='세부 내용', pv)
        bar=await ev("[...document.querySelectorAll('.notion-bar .nb-nav')].map(x=>x.disabled)")
        ok('들어간 뒤 뒤로·상위 켜짐', bar==[False,False,False], bar)
        await pg.screenshot(path='/tmp/nt_nav.png')
        await fr.locator('a', has_text='루루 메모함').dispatch_event('click'); await pg.wait_for_timeout(1200)
        ok('본문 속 페이지 언급 링크도 따라감', await ev(active)=='루루 메모함.md' and await ev(ntabs)==3)
        g0=await ev(gets)
        await pg.locator('.notion-bar .nb-nav').nth(0).click(); await pg.wait_for_timeout(500)
        a1=await ev(active)
        await pg.locator('.notion-bar .nb-nav').nth(0).click(); await pg.wait_for_timeout(500)
        ok('← 뒤로: 들어온 순서대로 되돌아감(이미 연 페이지는 다시 받지 않음)', a1=='하위 페이지.md' and await ev(active)=='주간 회의.md' and await ev(gets)==g0, [a1, await ev(active), g0, await ev(gets)])
        # 편집기에서 Ctrl+클릭
        box=await ev("(()=>{const v=lulu.core.activeView(); const i=v.state.doc.toString().indexOf('하위 페이지]'); const c=v.coordsAtPos(i+2); return {x:c.left+3,y:(c.top+c.bottom)/2}})()")
        await pg.keyboard.down('Control'); await pg.mouse.click(box['x'], box['y']); await pg.keyboard.up('Control'); await pg.wait_for_timeout(700)
        ok('편집기에서 Ctrl+클릭으로도 들어감(열린 탭 재사용)', await ev(active)=='하위 페이지.md' and await ev(ntabs)==3, await ev(active))
        await pg.locator('.notion-bar .nb-nav').nth(1).click(); await pg.wait_for_timeout(500)
        ok('↑ 상위 페이지로', await ev(active)=='주간 회의.md')
        await pg.locator('.notion-bar .nb-btn', has_text='이 페이지의 링크').click(); await pg.wait_for_timeout(300)
        items=await pg.locator('.pop-menu .pop-item').all_inner_texts()
        ok('‘이 페이지의 링크’에 하위 페이지 목록', items==['📄 하위 페이지'], items)
        await pg.keyboard.press('Escape'); await pg.mouse.click(700, 500)
        # 닫은 페이지는 다시 받아서 엶
        await ev("lulu.core.closeDoc(lulu.core.app.docs.find(d=>d.name==='하위 페이지.md'),{force:true})"); await pg.wait_for_timeout(300)
        await fr.locator('a', has_text='하위 페이지').dispatch_event('click'); await pg.wait_for_timeout(1200)
        ok('닫았던 페이지는 링크를 누르면 다시 가져옴', await ev(active)=='하위 페이지.md' and await ev(gets)==g0+1, [await ev(active), await ev(gets), g0])
        # 노션이 아닌 링크는 기본 브라우저
        await ev("(()=>{const v=lulu.core.activeView(); v.dispatch({changes:{from:v.state.doc.length,insert:'\\n\\n[바깥 링크](https://example.com/a)'}}); return 1})()"); await pg.wait_for_timeout(900)
        await fr.locator('a', has_text='바깥 링크').dispatch_event('click'); await pg.wait_for_timeout(400)
        ok('노션이 아닌 링크는 기본 브라우저로', await ev("__opened")==['https://example.com/a'] and await ev(active)=='하위 페이지.md', await ev("__opened"))
        ok('고치면 노션 줄의 올리기 단추가 강조됨', await ev("document.querySelector('.nb-push').classList.contains('dirty')"))
        # 다시 열어도 뒤로 정보 유지
        await ev("lulu.core.persistNow && lulu.core.persistNow()"); await pg.wait_for_timeout(900); await pg.reload(); await pg.wait_for_timeout(1200)
        await ev("lulu.core.activateDoc(lulu.core.app.docs.find(d=>d.name==='하위 페이지.md'))"); await pg.wait_for_timeout(400)
        ok('프로그램을 다시 열어도 뒤로·상위가 남음', await ev("[...document.querySelectorAll('.notion-bar .nb-nav')].map(x=>x.disabled)")==[False,False,False])
        print(errs or 'no page errors'); ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
