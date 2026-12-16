import asyncio, subprocess, time
from playwright.async_api import async_playwright
PORT=8850
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): c=bool(c); res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+repr(i)[:400]), flush=True)
REF='# 서론\n\n선행 연구[3]와 [1, 4]를 보면 [5-7].\n다시 [3].\n\n## 참고문헌\n\n[1] 김, 2020.\n[2] 안 쓴 문헌.\n[3] 이, 2019.\n[4] 박, 2021.\n[5] 최, 2018.\n[6] 정, 2017.\n[7] 강, 2016.\n'
TOC='# 문서\n\n## 가 절\n\n가 내용.\n\n### 가-1\n\n가-1 내용.\n\n## 나 절\n\n나 내용.\n\n## 다 절\n\n다 내용.\n'
TAB='| 구분 | 금액 |\n|---|---:|\n| 가 | 1,000원 |\n| 나 | 2,500원 |\n| **합계** | **3,000원** |\n'
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); pg=await b.new_page(viewport={'width':1400,'height':900}); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e))); ev=pg.evaluate
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        txt=lambda: ev("lulu.core.getText(lulu.core.activeDoc())")
        # 참고문헌
        await ev("(t)=>lulu.core.newUntitled(t,'논문.md')", REF); await ev("lulu.core.activeView().focus()")
        await ev("lulu.runCommand('refs')"); await pg.wait_for_timeout(300)
        info=await pg.locator('.rf-dialog .rf-wrap > p').first.inner_text()
        await pg.locator('.rf-dialog label.check input').check()
        await pg.locator('.rf-dialog .modal-buttons .btn', has_text='번호 정리').click(); await pg.wait_for_timeout(200)
        t=await txt()
        ok('참고문헌: 처음 나온 순서로 다시 매기고·이어진 번호 묶고·안 쓴 문헌 빼기', '연구[1]와 [2, 3]를 보면 [4–6].\n다시 [1].' in t and '[1] 이, 2019.\n[2] 김, 2020.\n[3] 박, 2021.' in t and '안 쓴 문헌' not in t and '바뀌는 번호' in info, (info, t))
        # 목차: 끌어 옮기기·↑↓·접기
        await ev("(t)=>lulu.core.newUntitled(t,'목차.md')", TOC); await ev("lulu.core.activeView().focus()")
        if not await ev("lulu.settings.sidebar"): await pg.keyboard.press('Control+b')
        await pg.wait_for_timeout(200)
        await pg.locator('.side-tab', has_text='목차').click(); await pg.wait_for_timeout(400)
        rows=pg.locator('.toc-row')
        n=await rows.count()
        src=rows.filter(has_text='다 절'); dst=rows.filter(has_text='가 절')
        await src.drag_to(dst, target_position={'x':30,'y':3}); await pg.wait_for_timeout(300)
        t1=await txt()
        ok('목차에서 ‘다 절’을 ‘가 절’ 앞으로 끌면 내용까지 통째로 옮겨짐', t1.index('## 다 절') < t1.index('## 가 절') and '다 내용.' in t1 and t1.index('다 내용.') < t1.index('## 가 절'), (n, t1))
        await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(200)
        r=pg.locator('.toc-row', has_text='나 절'); await r.hover(); await r.locator('button[aria-label="위로"]').click(); await pg.wait_for_timeout(300)
        t2=await txt()
        ok('↑ 단추: 같은 단계 앞 단락(가 절, 하위 절 포함)과 자리 바꾸기', t2.index('## 나 절') < t2.index('## 가 절') and t2.index('### 가-1') > t2.index('## 가 절'), t2)
        await pg.locator('.toc-row', has_text='가 절').locator('.toc-fold').click(); await pg.wait_for_timeout(300)
        ok('▾ 접기: 편집 화면에 접힘 표시', await pg.locator('.cm-foldPlaceholder').count()==1)
        # 표 계산·검산
        await ev("(t)=>lulu.core.newUntitled(t,'표.md')", TAB); await ev("lulu.core.activeView().focus()")
        await pg.keyboard.press('Control+Alt+t'); await pg.wait_for_timeout(300)
        iss=await pg.locator('.tc-issue').all_inner_texts(); st=await pg.locator('.tc-table tbody').inner_text()
        await pg.locator('.tc-dialog .modal-buttons .btn', has_text='틀린 합계 고치기').click(); await pg.wait_for_timeout(200)
        ok('표 검산: 틀린 합계를 찾아 고침(굵게·단위 유지), 합계·평균 표시', len(iss)==1 and '3,500원' in iss[0] and '3,500원' in st and '| **합계** | **3,500원** |' in await txt(), (iss, st, await txt()))
        await ev("lulu.core.newUntitled('| 항목 | 값 |\\n|---|---|\\n| a | 10 |\\n| b | 20 |\\n','표2.md')"); await ev("lulu.core.activeView().focus()")
        await ev("lulu.runCommand('tableCalc')"); await pg.wait_for_timeout(300)
        await pg.locator('.tc-dialog .modal-buttons .btn', has_text='합계 줄 넣기').click(); await pg.wait_for_timeout(200)
        ok('합계 줄 없는 표에 합계 줄 넣기', (await txt()).strip().endswith('| **합계** | **30** |'), await txt())
        await ev("lulu.runCommand('tableCheckAll')"); await pg.wait_for_timeout(200)
        ok('문서의 표 모두 검산', '모두' in await ev("[...document.querySelectorAll('.toast')].map(x=>x.textContent).join('|')"))
        ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
