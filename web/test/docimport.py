import asyncio, subprocess, time, base64
from playwright.async_api import async_playwright
PORT=8849
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): c=bool(c); res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+repr(i)[:500]), flush=True)
MD='# 보고서 제목\n\n## 1. 개요\n\n본문에 **굵은 글**과 *기울임*, <파랑>파란 글</파랑>, <형광>형광</형광>이 있다.\n\n- 첫째 항목\n- 둘째 항목\n\n| 구분 | 금액 |\n|---|---|\n| 가 | 1,000 |\n| 나 | 2,000 |\n\n### 세부\n\n끝 문단.\n'
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); pg=await b.new_page(viewport={'width':1400,'height':900}); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e))); ev=pg.evaluate
        await pg.add_init_script("delete window.showOpenFilePicker; window.showOpenFilePicker = undefined;")
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        await ev("(t)=>lulu.core.newUntitled(t,'원본.md')", MD); await pg.wait_for_timeout(200)
        for kind in ['hwpx','docx']:
            arr=await ev(f"(async()=>{{ const b=await window.__lulu_exportBytes('{kind}'); let s=''; for(let i=0;i<b.length;i+=0x8000) s+=String.fromCharCode.apply(null,b.subarray(i,i+0x8000)); return btoa(s) }})()")
            open(f'/tmp/rt.{kind}','wb').write(base64.b64decode(arr))
        # 열기 창으로 HWPX 가져오기(브라우저 파일 고르기 경로)
        for f, chk in [('/tmp/rt.hwpx', 'hwpx'), ('/tmp/rt.docx', 'docx'), ('/tmp/word_sample.docx', 'word')]:
            async with pg.expect_file_chooser() as fc:
                await ev("lulu.runCommand('open')")
            await (await fc.value).set_files(f); await pg.wait_for_timeout(900)
            name=await ev("lulu.core.activeDoc().name"); t=await ev("lulu.core.getText(lulu.core.activeDoc())"); lang=await ev("lulu.core.activeDoc().lang")
            print('---', chk, name, lang); print(t[:600])
            if chk in ('hwpx','docx'):
                need=['# 보고서 제목','## 1. 개요','**굵은 글**','*기울임*','<파랑>파란 글</파랑>','<형광>형광</형광>','\n- 첫째 항목\n- 둘째 항목\n\n','| 구분 | 금액 |','| 나 | 2,000 |','### 세부']; print('빠짐:', [x for x in need if x not in t] + ([] if lang=='markdown' else ['lang']) + ([] if name=='rt.md' else ['name '+name]))
                ok(f'{chk} 왕복: 제목·굵게·기울임·글자 색·형광·목록·표가 마크다운으로', lang=='markdown' and name=='rt.md' and '# 보고서 제목' in t and '## 1. 개요' in t and '**굵은 글**' in t and '*기울임*' in t and '<파랑>파란 글</파랑>' in t and '<형광>형광</형광>' in t and '\n- 첫째 항목\n- 둘째 항목\n\n' in t and '| 구분 | 금액 |' in t and '| 나 | 2,000 |' in t and '### 세부' in t, t)
            else:
                ok('워드에서 만든 파일: 워드 제목·글머리 목록·번호 목록·합친 칸·색', '# 워드 제목' in t and '## 두 번째 제목' in t and '- 첫째 항목' in t and '1. 번호 하나' in t and '**굵은 글**' in t and '<파랑>파란 글</파랑>' in t and '| 구분 | 금액 |' in t, t)
        # 옛 형식 안내
        open('/tmp/old.hwp','wb').write(b'\xd0\xcf\x11\xe0fake')
        async with pg.expect_file_chooser() as fc:
            await ev("lulu.runCommand('open')")
        await (await fc.value).set_files('/tmp/old.hwp'); await pg.wait_for_timeout(500)
        t=await ev("[...document.querySelectorAll('.toast')].map(x=>x.textContent).join('|')")
        ok('옛 HWP는 HWPX로 저장하라고 안내', 'HWPX' in t and '옛 형식' in t, t)
        ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
