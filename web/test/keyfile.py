import asyncio, subprocess, time, json
from playwright.async_api import async_playwright
PORT=8831
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+str(i)), flush=True)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); pg=await (await b.new_context(viewport={'width':1400,'height':900})).new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e))); ev=pg.evaluate
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        await ev("""(()=>{ localStorage.setItem('lulu.sttKey.openai', JSON.stringify({key:'sk-proj-REALKEY1234'})); localStorage.setItem('lulu.sttKey.gemini', JSON.stringify({key:'AIzaGEMINI5678'})); localStorage.setItem('lulu.sttKey.clova', JSON.stringify({key:'clova-secret', keyId:'clova-id'}));
          const s=lulu.settings; s.dictationSource='realtime'; s.rtProvider='gemini'; s.sttPrompt='정션메드, NRL';
          window.__saved=null; window.showSaveFilePicker=async(o)=>({ name:o.suggestedName, createWritable: async()=>({ write: async(d)=>{ window.__saved=typeof d==='string'?d:await new Response(d).text(); window.__savedName=o.suggestedName }, close: async()=>{} }) }); return 1 })()""")
        await ev("lulu.runCommand('prefs')"); await pg.wait_for_timeout(300)
        await pg.locator('.set-nav-btn', has_text='파일').click(); await pg.wait_for_timeout(200)
        await pg.locator('.btn', has_text='암호 걸어 내보내기').click(); await pg.wait_for_timeout(300)
        items=await pg.locator('.kf-list li').all_inner_texts()
        ok('내보낼 키 목록(가려서 표시)', len(items)==3 and any('sk-p…1234' in x for x in items) and not any('REALKEY' in x for x in items), items)
        pws=pg.locator('.kf-dialog input[type=password]')
        await pws.nth(0).fill('abc'); await pws.nth(1).fill('abc'); await pg.locator('.kf-dialog .btn', has_text='내보내기').click(); await pg.wait_for_timeout(200)
        e1=await pg.locator('.kf-err').inner_text()
        pws=pg.locator('.kf-dialog input[type=password]')
        await pws.nth(0).fill('긴암호12345'); await pws.nth(1).fill('긴암호12346'); await pg.locator('.kf-dialog .btn', has_text='내보내기').click(); await pg.wait_for_timeout(200)
        e2=await pg.locator('.kf-err').inner_text()
        ok('짧은 암호·서로 다른 암호는 다시 묻기', '8자' in e1 and '같지 않' in e2, (e1,e2))
        await pg.screenshot(path='/tmp/kf_export.png')
        pws=pg.locator('.kf-dialog input[type=password]')
        await pws.nth(0).fill('긴암호12345'); await pws.nth(1).fill('긴암호12345'); await pg.locator('.kf-dialog .btn', has_text='내보내기').click(); await pg.wait_for_timeout(1500)
        saved=await ev("window.__saved"); name=await ev("window.__savedName")
        ok('암호로 잠근 .lulukey 파일 저장(키가 그대로 보이지 않음)', name.endswith('.lulukey') and saved and 'REALKEY' not in saved and 'GEMINI' not in saved and json.loads(saved)['format']=='lulu-keys', name)
        open('/tmp/keys.lulukey','w').write(saved)
        # 다른 컴퓨터인 셈 치고 키·설정 지우기
        await ev("(()=>{ ['openai','gemini','clova'].forEach(k=>localStorage.removeItem('lulu.sttKey.'+k)); lulu.settings.rtProvider='openai'; lulu.settings.sttPrompt=''; return 1 })()")
        await pg.locator('.modal-buttons .btn', has_text='닫기').click(); await pg.wait_for_timeout(200)
        await ev("lulu.runCommand('prefs')"); await pg.wait_for_timeout(300)
        await pg.locator('.set-nav-btn', has_text='파일').click(); await pg.wait_for_timeout(200)
        async with pg.expect_file_chooser() as fc:
            await pg.locator('.btn', has_text='키 파일 가져오기').click()
        await (await fc.value).set_files('/tmp/keys.lulukey'); await pg.wait_for_timeout(400)
        await pg.locator('.kf-dialog input[type=password]').fill('틀린암호입니다'); await pg.locator('.kf-dialog .btn', has_text='가져오기').click(); await pg.wait_for_timeout(1000)
        e3=await pg.locator('.kf-err').inner_text()
        ok('틀린 암호면 다시 묻기', '암호가 틀렸거나' in e3, e3)
        await pg.locator('.kf-dialog input[type=password]').fill('긴암호12345'); await pg.locator('.kf-dialog .btn', has_text='가져오기').click(); await pg.wait_for_timeout(1200)
        got=await ev("[localStorage.getItem('lulu.sttKey.openai'), localStorage.getItem('lulu.sttKey.gemini'), localStorage.getItem('lulu.sttKey.clova'), lulu.settings.rtProvider, lulu.settings.sttPrompt]")
        ok('맞는 암호면 키 3개와 받아쓰기 설정이 들어감', 'sk-proj-REALKEY1234' in got[0] and 'AIzaGEMINI5678' in got[1] and 'clova-id' in got[2] and got[3]=='gemini' and got[4]=='정션메드, NRL', got)
        t=await ev("[...document.querySelectorAll('.toast')].map(x=>x.textContent).join('|')")
        ok('가져온 결과 알림', '키 3개를 가져왔습니다' in t, t)
        ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
