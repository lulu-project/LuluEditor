import asyncio, subprocess, time, base64, zipfile, re
from playwright.async_api import async_playwright
PORT=8856
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): c=bool(c); res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+repr(i)[:400]), flush=True)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); ctx=await b.new_context(viewport={'width':1400,'height':900})
        await ctx.grant_permissions(['clipboard-read','clipboard-write'], origin=f'http://localhost:{PORT}')
        await ctx.add_init_script("window.print = function(){ try { (window.top.__printed = window.top.__printed || []).push(document.documentElement.outerHTML); } catch(e){} };")
        pg=await ctx.new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e))); ev=pg.evaluate
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        txt=lambda: ev("lulu.core.getText(lulu.core.activeDoc())")
        bytes_of=lambda k: ev(f"(async()=>{{ const b=await window.__lulu_exportBytes('{k}'); let s=''; for(let i=0;i<b.length;i+=0x8000) s+=String.fromCharCode.apply(null,b.subarray(i,i+0x8000)); return btoa(s) }})()")
        # 1. 표 편집
        await ev("lulu.core.newUntitled('앞 문단\\n\\n| 구분 | 금액 |\\n|---|---:|\\n| 가 | 1,000 |\\n','t.md')"); await ev("(()=>{ const v=lulu.core.activeView(); v.dispatch({selection:{anchor:v.state.doc.line(4).from+2}}); v.focus(); return 1 })()")
        await pg.keyboard.press('Control+Alt+e'); await pg.wait_for_timeout(300)
        await pg.locator('.te-cell[data-r="1"][data-c="1"]').click(); await pg.keyboard.press('Tab'); await pg.wait_for_timeout(100)
        await pg.keyboard.type('나'); await pg.keyboard.press('Tab'); await pg.keyboard.type('2,500')
        await pg.locator('.te-tools .btn', has_text='오른쪽에 넣기').click(); await pg.wait_for_timeout(100)
        await pg.locator('.te-cell[data-r="0"][data-c="2"]').fill('비고')
        await pg.locator('.te-dialog .modal-buttons .btn', has_text='바꾸기').click(); await pg.wait_for_timeout(200)
        t=await txt()
        ok('표 편집: Tab으로 새 행, 열 넣기, 오른쪽 정렬 유지, 한글 폭 맞춤', '| 구분 |  금액 | 비고 |' in t and '| 나   | 2,500 |' in t and '| ----: |' in t, t)
        # 2. 수식
        await ev("lulu.core.newUntitled('# 수식\\n\\n에너지는 $E=mc^2$ 이고 값은 $5와 $10 사이.\\n\\n$$\\\\int_0^1 x^2\\\\,dx = \\\\frac{1}{3}$$\\n\\n끝\\n','m.md')"); await ev("lulu.core.activeView().focus()")
        await pg.keyboard.press('Alt+p'); await pg.wait_for_timeout(900)
        fr=pg.frame_locator('.pv-iframe')
        n_in=await fr.locator('.math-inline svg').count(); n_bl=await fr.locator('.math-block svg').count(); body=await fr.locator('body').inner_text()
        await pg.keyboard.press('Alt+p')
        hz=zipfile.ZipFile(__import__('io').BytesIO(base64.b64decode(await bytes_of('hwpx')))); hb=[n for n in hz.namelist() if n.startswith('BinData/')]
        dz=zipfile.ZipFile(__import__('io').BytesIO(base64.b64decode(await bytes_of('docx')))); dxml=dz.read('word/document.xml').decode()
        ok('수식: 미리보기 SVG(글줄 안 1·따로 1), 돈 표기 $5·$10은 그대로, HWPX 그림 2, 워드 그림 2(SVG 포함)', n_in==1 and n_bl==1 and '$5와 $10' in body and len(hb)==2 and dxml.count('<w:drawing>')==2 and 'svgBlip' in dxml, (n_in, n_bl, body[:80], hb, dxml.count('<w:drawing>')))
        # 3. 발표 모드
        await ev("lulu.core.newUntitled('# 발표 제목\\n\\n부제 줄\\n\\n## 첫 장\\n\\n- 하나\\n- 둘\\n\\n## 둘째 장\\n\\n본문\\n\\n# 부록\\n\\n## 마지막\\n\\n끝\\n','p.md')"); await ev("lulu.core.activeView().focus()")
        await pg.keyboard.press('F5'); await pg.wait_for_timeout(600)
        s1=await pg.locator('.pr-stage h1').inner_text(); c1=await pg.locator('.pr-count').inner_text()
        await pg.keyboard.press('ArrowRight'); await pg.wait_for_timeout(300); s2=await pg.locator('.pr-h').inner_text()
        await pg.keyboard.press('End'); await pg.wait_for_timeout(300); s5=await pg.locator('.pr-h').inner_text(); c5=await pg.locator('.pr-count').inner_text()
        await pg.screenshot(path='/tmp/present.png')
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
        ok('발표 모드: F5 표지→내용→끝(5장), Esc로 닫기', s1=='발표 제목' and c1=='1 / 5' and s2=='첫 장' and s5=='마지막' and c5=='5 / 5' and await pg.locator('.pr-root').count()==0, (s1,c1,s2,s5,c5))
        # 4. 워드 템플릿
        data=base64.b64encode(open('/tmp/wordtpl.docx','rb').read()).decode()
        await ev("lulu.runCommand('docxSettings')"); await pg.wait_for_timeout(300)
        async with pg.expect_file_chooser() as fc:
            await pg.locator('.px-dialog .btn', has_text='내 템플릿 넣기').click()
        await (await fc.value).set_files('/tmp/wordtpl.docx'); await pg.wait_for_timeout(500)
        info=await pg.locator('.px-dialog p.muted.small').first.inner_text()
        await pg.locator('.px-dialog .modal-buttons .btn').click()
        await ev("lulu.core.newUntitled('# 제목 하나\\n\\n본문 글.\\n','w.md')"); await ev("lulu.core.activeView().focus()")
        dz=zipfile.ZipFile(__import__('io').BytesIO(base64.b64decode(await bytes_of('docx'))))
        st=dz.read('word/styles.xml').decode(); dx=dz.read('word/document.xml').decode()
        ok('워드 템플릿: 템플릿 스타일(제목 1 빨강)·가로 용지·여백을 씀', 'C0392B' in st.upper() and 'w:orient="landscape"' in dx and re.search(r'<w:pgMar[^>]*w:left="(\d+)"', dx).group(1)=='1701' and 'Heading1' in dx, (info, re.findall(r'<w:pgSz[^>]*>', dx)))
        await ev("lulu.settings.docxUseCustom=false")
        # 5. 인용
        await ev("lulu.runCommand('citeLibrary')"); await pg.wait_for_timeout(300)
        async with pg.expect_file_chooser() as fc:
            await pg.locator('.ct-dialog .btn', has_text='서지 파일 넣기').click()
        await (await fc.value).set_files('/tmp/refs.bib'); await pg.wait_for_timeout(500)
        await pg.locator('.ct-dialog .modal-buttons .btn').click()
        await ev("lulu.core.newUntitled('# 연구\\n\\n선행 연구 [@smith2024]와 [@kim2025, p. 50; @lee2020]를 보면.\\n\\n## 참고문헌\\n','c.md')"); await ev("lulu.core.activeView().focus()")
        await pg.keyboard.press('Control+Alt+p'); await pg.wait_for_timeout(1800)
        h_apa=re.sub(r'<[^>]+>','',(await ev("window.__printed"))[-1])
        await ev("lulu.settings.citeStyle='ieee'"); await ev("lulu.runCommand('pdfDoc')"); await pg.wait_for_timeout(2200)
        h_ieee=re.sub(r'<[^>]+>','',(await ev("window.__printed"))[-1])
        ok('인용 APA: (Smith et al., 2024)·(김장길·이서연, 2025, p. 50; Lee, 2020), 참고문헌 목록', '(Smith et al., 2024)' in h_apa and '(김장길·이서연, 2025, p. 50; Lee, 2020)' in h_apa and 'Smith, J., Doe, J. A., &amp; Park, M. (2024). Soft robotics for industrial sensing.' in h_apa, re.findall(r'\(.{0,40}20\d\d.{0,12}\)', h_apa)[:4])
        ok('인용 IEEE: [1]·[2, p. 50][3], 번호 목록', '연구 [1]와 [2, p. 50][3]' in h_ieee and '[1] J. Smith, J. A. Doe, and M. Park, “Soft robotics for industrial sensing,”' in h_ieee, h_ieee[h_ieee.find('선행'):][:200])
        await ev("lulu.settings.citeStyle='ko'"); await ev("lulu.runCommand('citeBake')"); await pg.wait_for_timeout(300)
        t=await txt()
        ok('인용을 글로 굳히기(국내 학술지형): 김장길·이서연(2025), “…”, 『기술혁신연구』, 33(2), 45-67.', '김장길·이서연(2025), “공공조달 혁신제품 지정 요인 분석”, 『기술혁신연구』, 33(2), 45-67.' in t and '[@' not in t, t[-400:])
        ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
