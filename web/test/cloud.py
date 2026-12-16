import asyncio, subprocess, time, json, urllib.request
from playwright.async_api import async_playwright
PORT=8811; MOCK=8812
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
mock=subprocess.Popen(['python3','/home/claude/lulu/test/mock_stt.py',str(MOCK)]); time.sleep(.7)
res=[]
def ok(n,c,i=''): res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+str(i)), flush=True)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(args=['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-audio-capture=/tmp/speech.wav'])
        ctx=await b.new_context(viewport={'width':1400,'height':900}); await ctx.grant_permissions(['microphone'], origin=f'http://localhost:{PORT}')
        pg=await ctx.new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e))); ev=pg.evaluate
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        # 설정 화면에서 외부 API로 바꾸고 서비스·주소·키 넣기
        await ev("lulu.runCommand('prefs')"); await pg.wait_for_timeout(300)
        await pg.locator('.set-nav-btn', has_text='파일').click(); await pg.wait_for_timeout(200)
        await pg.locator('.seg-btn', has_text='문장 단위').click(); await pg.wait_for_timeout(200)
        await pg.locator('select[aria-label="음성 인식 서비스"]').select_option('custom'); await pg.wait_for_timeout(300)
        await pg.locator('input[aria-label="서비스 주소"]').fill(f'http://127.0.0.1:{MOCK}/v1')
        await pg.locator('input[aria-label="모델"]').fill('whisper-1')
        await pg.locator('input[aria-label="API 키"]').fill('bad-key'); await pg.wait_for_timeout(600)
        await pg.locator('.btn', has_text='연결 시험').click(); await pg.wait_for_timeout(800)
        st=await pg.locator('.stt-status').inner_text()
        ok('연결 시험: 틀린 키면 이유를 알려 줌', 'API 키가 맞지 않거나' in st, st)
        await pg.locator('input[aria-label="API 키"]').fill('good-key'); await pg.wait_for_timeout(600)
        await pg.locator('.btn', has_text='연결 시험').click(); await pg.wait_for_timeout(800)
        st=await pg.locator('.stt-status').inner_text()
        ok('연결 시험: 맞는 키면 연결됨', st.startswith('연결됨'), st)
        await pg.screenshot(path='/tmp/cloud_settings.png')
        await pg.locator('.modal-buttons .btn', has_text='닫기').click(); await pg.wait_for_timeout(200)
        keyStored=await ev("localStorage.getItem('lulu.sttKey.custom')")
        ok('키는 설정과 따로 보관(설정 내보내기에 안 섞임)', 'good-key' in (keyStored or '') and 'good-key' not in json.dumps(await ev("lulu.settings")), keyStored)
        # 받아쓰기: 첫 사용 안내 → 문장마다 외부 서비스로
        await ev("lulu.core.newUntitled('','외부.md')"); await pg.wait_for_timeout(150)
        await pg.locator('.tool[data-tool=dictate]').click(); await pg.wait_for_timeout(300)
        title=await pg.locator('.modal-title').inner_text()
        await pg.locator('.modal-buttons .btn', has_text='시작').click(); await pg.wait_for_timeout(5500)
        panel=await ev("document.querySelector('.dict-panel')?.textContent||''")
        await pg.keyboard.press('Alt+d'); await pg.wait_for_timeout(1500)
        t=await ev("lulu.core.getText(lulu.core.activeDoc())")
        log=json.loads(urllib.request.urlopen(f'http://127.0.0.1:{MOCK}/').read())
        good=[l for l in log if l['auth']=='Bearer good-key' and l['path']=='/v1/audio/transcriptions']
        ok('첫 사용 때 외부 전송 안내', title=='외부 음성 인식 사용', title)
        ok('말을 멈출 때마다 외부 서비스로 보내 받아 적음(WAV·모델·한국어)', t.startswith('외부 응답') and t.count('문장입니다.')>=2 and all(l['riff'] and l['model'] and l['lang'] for l in good[1:]), (t, good[-2:]))
        ok('받아쓰기 상자에 서비스 이름', '직접 지정' in panel, panel)
        ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate(); mock.terminate()
print(f'{sum(res)}/{len(res)} passed')
