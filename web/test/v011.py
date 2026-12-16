import asyncio, subprocess, time, re, base64, zipfile
from playwright.async_api import async_playwright
PORT=8847
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): c=bool(c); res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+repr(i)[:300]), flush=True)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); ctx=await b.new_context(viewport={'width':1400,'height':900})
        await ctx.grant_permissions(['clipboard-read','clipboard-write'], origin=f'http://localhost:{PORT}')
        await ctx.add_init_script("window.print = function(){ try { (window.top.__printed = window.top.__printed || []).push(document.documentElement.outerHTML); } catch(e){} };")
        pg=await ctx.new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e))); ev=pg.evaluate
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        txt=lambda: ev("lulu.core.getText(lulu.core.activeDoc())")
        sel=lambda a,b2: ev("([a,b])=>{ const v=lulu.core.activeView(); v.dispatch({selection:{anchor:a, head:b}}); v.focus(); return 1 }", [a,b2])
        # 1. 글자 색
        await ev("lulu.core.newUntitled('# 안내\\n\\n중요한 내용은 마감일입니다.\\n\\n| 항목 | 값 |\\n|---|---|\\n| 금액 | 100 |\\n','메일.md')")
        t=await txt(); i=t.index('마감일'); await sel(i, i+3); await pg.keyboard.press('Control+Alt+1')
        t=await txt(); i=t.index('중요한'); await sel(i, i+3); await pg.keyboard.press('Control+Alt+4')
        t=await txt(); await pg.wait_for_timeout(200)
        mk=await ev("[...document.querySelectorAll('.cm-mk')].map(e=>e.getAttribute('style'))")
        ok('Ctrl+Alt+1 파랑·Ctrl+Alt+4 형광펜: 태그로 감싸고 편집 화면에 색 표시', '<파랑>마감일</파랑>' in t and '<형광>중요한</형광>' in t and any('26, 95, 180' in (x or '') for x in mk) and any('255, 243, 163' in (x or '') for x in mk), (t[:80], mk))
        await sel(t.index('<파랑>')+4, t.index('</파랑>')); await pg.keyboard.press('Control+Alt+1')
        ok('같은 색 다시 누르면 풀기', '<파랑>' not in await txt() and '마감일' in await txt())
        await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(100)
        # 2. 미리보기·PDF·HWPX·DOCX에 색
        await pg.keyboard.press('Alt+p'); await pg.wait_for_timeout(800)
        span=await pg.frame_locator('.pv-iframe').locator('span[style*="1a5fb4"]').inner_text()
        await pg.keyboard.press('Alt+p')
        await ev("lulu.core.activeView().focus()"); await pg.keyboard.press('Control+Alt+p'); await pg.wait_for_timeout(1800)
        ph=(await ev("window.__printed||['']"))[-1]
        arr=await ev("(async()=>{ const b=await window.__lulu_exportBytes('hwpx'); let s=''; for(let i=0;i<b.length;i+=0x8000) s+=String.fromCharCode.apply(null,b.subarray(i,i+0x8000)); return btoa(s) })()")
        open('/tmp/mk.hwpx','wb').write(base64.b64decode(arr)); z=zipfile.ZipFile('/tmp/mk.hwpx'); hd=z.read('Contents/header.xml').decode(); sec=z.read('Contents/section0.xml').decode()
        arr=await ev("(async()=>{ const b=await window.__lulu_exportBytes('docx'); let s=''; for(let i=0;i<b.length;i+=0x8000) s+=String.fromCharCode.apply(null,b.subarray(i,i+0x8000)); return btoa(s) })()")
        open('/tmp/mk.docx','wb').write(base64.b64decode(arr)); dx=zipfile.ZipFile('/tmp/mk.docx').read('word/document.xml').decode()
        ok('미리보기·PDF·HWPX·워드에 글자 색(태그는 안 보임)', span=='마감일' and 'color:#1a5fb4">마감일' in ph and 'textColor="#1a5fb4"' in hd and 'shadeColor="#fff3a3"' in hd and '파랑' not in sec and 'w:color w:val="1a5fb4"' in dx and 'w:fill="fff3a3"' in dx, (span, 'color:#1a5fb4' in ph, 'textColor="#1a5fb4"' in hd, 'w:color w:val="1a5fb4"' in dx))
        # 3. MD 지우기에서 태그 빠짐
        await ev("lulu.core.newUntitled('<빨강>경고</빨강> **굵게**','x.md')"); await ev("lulu.core.activeView().focus()")
        await pg.locator('.tool[data-tool=mdStrip]').click(); await pg.wait_for_timeout(150)
        ok('MD 지우기: 글자 색 태그도 빠짐', await txt()=='경고 굵게', await txt())
        # 4. 메일용 서식 복사
        await ev("(()=>{ const d=lulu.core.app.docs.find(d=>d.name==='메일.md'); lulu.core.activateDoc(d); const v=lulu.core.activeView(); v.dispatch({selection:{anchor:0}}); v.focus(); return 1 })()")
        await pg.keyboard.press('Control+Alt+m'); await pg.wait_for_timeout(700)
        await pg.locator('.mail-dialog .pc-opt', has_text='청록').click(); await pg.wait_for_timeout(500)
        h1=await pg.frame_locator('.mail-frame').locator('h1').get_attribute('style')
        await pg.screenshot(path='/tmp/mail.png')
        await pg.locator('.mail-dialog .modal-buttons .btn', has_text='서식 그대로 복사').click(); await pg.wait_for_timeout(400)
        clip=await ev("(async()=>{ const it=(await navigator.clipboard.read())[0]; return [it.types, await (await it.getType('text/html')).text(), await (await it.getType('text/plain')).text()] })()")
        html=clip[1]
        ok('메일 복사: 모든 서식이 요소에 직접(인라인) — 제목색·글자 색·형광·표 테두리, 일반 글도 함께', 'color:#0d5c6b' in (h1 or '') and 'text/html' in clip[0] and 'color:#1a5fb4' in html and 'background:#fff3a3' in html and re.search(r'<td style="border:1px solid', html) and '<style' not in html and '<파랑>' not in clip[2] and '마감일' in clip[2], (h1, html[:200], clip[2][:60]))
        # 5. 보고서 번호
        await ev("lulu.core.newUntitled('Ⅰ. 개요\\n1. 배경\\n다. 셋\\n1. 둘\\nⅠ. 둘째','r.txt')"); await ev("lulu.core.activeView().focus()")
        await pg.keyboard.press('Alt+Shift+n'); await pg.wait_for_timeout(150)
        a=await txt()
        await ev("lulu.core.newUntitled('# 큰 제목\\n## 1. 상담 목적\\n### 세부\\n## 현황','h.md')"); await ev("lulu.core.activeView().focus()")
        await ev("lulu.runCommand('toReport')"); await pg.wait_for_timeout(150); b2=await txt()
        await ev("lulu.runCommand('toHeadings')"); await pg.wait_for_timeout(150); c2=await txt()
        ok('보고서 번호 다시 매기기·# 제목↔보고서 번호', a=='Ⅰ. 개요\n1. 배경\n가. 셋\n2. 둘\nⅡ. 둘째' and b2=='Ⅰ. 큰 제목\n1. 상담 목적\n가. 세부\n2. 현황' and c2=='# Ⅰ. 큰 제목\n## 1. 상담 목적\n### 가. 세부\n## 2. 현황', (a,b2,c2))
        # 6. 표기 흔들림
        await ev("lulu.core.newUntitled('TOC-U는 좋다. TOCU를 쓰고 TOC-U로 잰다. 그린시티솔루션과 그린시티 솔루션.','v.txt')"); await ev("lulu.core.activeView().focus()")
        await ev("lulu.runCommand('variants')"); await pg.wait_for_timeout(300)
        n=await pg.locator('.vr-row').count()
        await pg.locator('.vr-dialog .modal-buttons .btn', has_text='모두 맞추기').click(); await pg.wait_for_timeout(200)
        ok('표기 흔들림: 찾아서 가장 많이 쓴 모양으로 맞춤', n==2 and await txt()=='TOC-U는 좋다. TOC-U를 쓰고 TOC-U로 잰다. 그린시티솔루션과 그린시티솔루션.', (n, await txt()))
        # 7. 웹판에서 휴대폰·작업 묶음 안내
        await ev("lulu.runCommand('phone')"); await pg.wait_for_timeout(300)
        t=await ev("[...document.querySelectorAll('.toast')].map(x=>x.textContent).join('|')")
        ok('웹판: 휴대폰 보내기는 설치판 안내', '설치판' in t, t)
        tb=await ev("[...document.querySelectorAll('.tool[data-tool]')].map(t=>t.dataset.tool)")
        ok('도구 막대에 글자 색·메일 복사', 'markColor' in tb and 'mailCopy' in tb, tb)
        ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
