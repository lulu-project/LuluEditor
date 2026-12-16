import asyncio, subprocess, time, base64, zipfile, re
from playwright.async_api import async_playwright
PORT=8781
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+str(i)), flush=True)
MD='''# 보고서

## 1. 시장

시장 규모는 표 3과 그림 2를 참조한다.

표 3. 시장 규모

| 구분 | 값 |
|---|---|
| 국내 | 1,200억 원 |

```mermaid
flowchart LR
  A[조사] --> B[산정]
```

그림 2. 평가 절차

## 2. 기술

기술 설명 문단이다. 기술 설명 문단이다.
'''
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); ctx=await b.new_context(viewport={'width':1400,'height':900}); ctx.set_default_timeout(8000)
        await ctx.grant_permissions(['clipboard-read','clipboard-write'], origin=f'http://localhost:{PORT}')
        pg=await ctx.new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e))); ev=pg.evaluate
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        # ② 캡션
        await ev("(t)=>lulu.core.newUntitled(t,'보고서.md')", MD); await pg.wait_for_timeout(200)
        arr=await ev("(async()=>{ const b=await window.__lulu_exportBytes('hwpx'); let s=''; for(let i=0;i<b.length;i+=0x8000) s+=String.fromCharCode.apply(null,b.subarray(i,i+0x8000)); return btoa(s) })()")
        open('/tmp/cap.hwpx','wb').write(base64.b64decode(arr))
        s=zipfile.ZipFile('/tmp/cap.hwpx').read('Contents/section0.xml').decode()
        txt=' / '.join(t for t in re.findall(r'<hp:t>(.*?)</hp:t>', s))
        ok('HWPX 캡션: <표 1> 시장 규모(위)·<그림 1> 평가 절차(아래), 본문 참조 번호·조사 맞춤', '&lt;표 1&gt; 시장 규모' in txt and '&lt;그림 1&gt; 평가 절차' in txt and '표 1과 그림 1을 참조' in txt and '표 3. 시장 규모' not in txt and txt.index('&lt;표 1&gt;') < txt.index('국내'), txt[:300])
        await ev("lulu.runCommand('copyDocs')"); await pg.wait_for_timeout(2500)
        h=await ev("(async()=>{ const it=(await navigator.clipboard.read())[0]; return await (await it.getType('text/html')).text() })()")
        ok('구글독스용 복사에도 캡션(가운데·굵게)', '<p align="center"><strong>&lt;표 1&gt; 시장 규모</strong></p>' in h, h[:200])
        # ③ 엑셀 붙여넣기
        await ev("lulu.core.newUntitled('앞 문단\\n','표.md')"); await pg.wait_for_timeout(200)
        await ev("(()=>{ const v=lulu.core.activeView(); v.dispatch({selection:{anchor:v.state.doc.length}}); v.focus(); const dt=new DataTransfer(); dt.setData('text/plain','구분\\t금액\\t비고\\n시장 규모\\t1,200\\t\"여러\\n줄\"\\n성장률\\t8.4%\\t-\\n'); v.contentDOM.dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt, bubbles:true, cancelable:true})); return 1 })()")
        await pg.wait_for_timeout(200)
        t=await ev("lulu.core.getText(lulu.core.activeDoc())")
        ok('엑셀 칸 붙여넣기 → 마크다운 표(칸 안 줄바꿈은 <br>)', '| 구분      | 금액  |' in t and '여러<br>줄' in t and t.count('\n|')>=3, t)
        await pg.locator('.toast-act', has_text='원래 글자로').click(); await pg.wait_for_timeout(100)
        t2=await ev("lulu.core.getText(lulu.core.activeDoc())")
        ok('알림의 ‘원래 글자로’로 되돌리기', '구분\t금액' in t2 and '|' not in t2, t2)
        await ev("lulu.core.newUntitled('| 항목 | 값 |\\n|:-:|--:|\\n| 시장 규모 | 1 |\\n| 성장률 | 8.4% |','정리.md')"); await pg.wait_for_timeout(150)
        await ev("(()=>{const v=lulu.core.activeView(); v.dispatch({selection:{anchor:3}}); v.focus(); return 1})()"); await pg.keyboard.press('Alt+Shift+t'); await pg.wait_for_timeout(150)
        t3=await ev("lulu.core.getText(lulu.core.activeDoc())")
        L=t3.split('\n'); print(t3)
        ok('표 칸 맞춤 정리(가운데·오른쪽 정렬 유지)', L[1].startswith('| :') and L[1].rstrip().endswith(': |') and L[2]=='| 시장 규모 |    1 |' and L[3]=='|  성장률   | 8.4% |', L)
        # ⑤ 분량
        await ev("(t)=>lulu.core.newUntitled(t,'분량.md')", MD); await pg.wait_for_timeout(200)
        await ev("lulu.runCommand('sideToc')"); await pg.wait_for_timeout(400)
        rows=await ev("[...document.querySelectorAll('.toc-row')].map(r=>[r.querySelector('.toc-item').textContent, r.querySelector('.toc-count').textContent])")
        tot=await ev("document.querySelector('.toc-total').textContent")
        ok('목차에 장·절별 글자 수와 전체 글자 수', len(rows)==3 and all(r[1] for r in rows) and '전체' in tot, (rows,tot))
        await pg.locator('.toc-row', has_text='2. 기술').locator('.toc-count').click(); await pg.wait_for_timeout(100)
        await pg.locator('.modal input').fill('10'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(200)
        over=await ev("[...document.querySelectorAll('.toc-row.over')].map(r=>r.querySelector('.toc-count').textContent)")
        ok('목표 분량을 넘으면 빨간색 ‘초과’ 표시', len(over)==1 and '초과' in over[0], over)
        await pg.screenshot(path='/tmp/toc.png', clip={'x':0,'y':60,'width':700,'height':400})
        await ev("lulu.core.newUntitled(`Ⅰ. 평가 개요\\n1. 평가 목적\\n본문입니다.\\n가. 대상\\n○ 항목\\n2. 시장\\n시장 본문`, '평가서.txt')"); await pg.wait_for_timeout(500)
        rows2=await ev("[...document.querySelectorAll('.toc-row .toc-item')].map(r=>r.textContent)")
        ok('일반 문서(.txt)도 Ⅰ.·1.·가. 제목으로 목차·분량', rows2==['Ⅰ. 평가 개요','1. 평가 목적','가. 대상','2. 시장'], rows2)
        print(errs or 'no page errors'); ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
