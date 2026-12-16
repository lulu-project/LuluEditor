import asyncio, subprocess, time, re
from playwright.async_api import async_playwright
PORT=8845
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): c=bool(c); res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+repr(i)[:300]), flush=True)
MD='# 공공조달 시장 진입 상담 질문지\n\n**주식회사 그린시티솔루션 | 2026년 10월**\n\n## 1. 상담 목적\n\n당사는 TOC 연속측정장치를 국가 K-테스트베드에서 성능확인을 받은 뒤 혁신제품 지정을 추진하려 한다.\n\n> 1. 혁신제품 추천 대상 여부\n> 2. 플랫폼 인정 기준\n\n## 2. 회사 및 제품 현황\n\n| 구분 | 내용 |\n|---|---|\n| 제품 구성 | 6채널 순차측정, 자동세정 |\n| 개발 단계 | 개발 완료, 실증 예정 |\n| 지식재산 | 등록특허 1건 |\n\n### 2.1 세부\n\n- 항목 하나\n- 항목 둘\n'
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); ctx=await b.new_context(viewport={'width':1400,'height':900})
        await ctx.add_init_script("window.print = function(){ try { (window.top.__printed = window.top.__printed || []).push(document.documentElement.outerHTML); } catch(e){} };")
        pg=await ctx.new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e))); ev=pg.evaluate
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        await ev("(t)=>lulu.core.newUntitled(t,'상담.md')", MD); await ev("lulu.core.activeView().focus()")
        # 기본(흑백)은 예전과 같음
        await pg.keyboard.press('Control+Alt+p'); await pg.wait_for_timeout(1800)
        mono=(await ev("window.__printed"))[-1]
        ok('기본은 흑백 문서(예전과 같음)', 'h1, h2, h3, h4, h5, h6 { line-height: 1.35; margin: 1.1em 0 .45em; break-after: avoid; page-break-after: avoid; color: #000000; }' in mono, mono[mono.find('h1, h2'):][:160])
        # 내보내기 창에서 색 고르기 → 미리보기 색
        await pg.locator('.tool[data-tool=export]').click(); await pg.wait_for_timeout(200)
        await pg.locator('.pop-sub .pc-opt', has_text='미리보기 색').click(); await pg.wait_for_timeout(100)
        await pg.screenshot(path='/tmp/pc_pop.png', clip={'x':900,'y':40,'width':500,'height':640})
        await pg.keyboard.press('Escape')
        ok('내보내기 창에서 색을 고르면 설정에 저장', await ev("lulu.settings.printColors")=='theme')
        out={}
        for k in ['theme','teal','brown']:
            await ev("(k)=>{ lulu.settings.printColors=k; return 1 }", k); await ev("lulu.core.activeView().focus()")
            await pg.keyboard.press('Control+Alt+p'); await pg.wait_for_timeout(1800)
            out[k]=(await ev("window.__printed"))[-1]
            p2=await ctx.new_page(); await p2.set_content(out[k]); await p2.wait_for_timeout(200)
            await p2.pdf(path=f'/tmp/pc_{k}.pdf', format='A4', print_background=True, prefer_css_page_size=True); await p2.close()
        th=re.search(r'th \{ background: (#[0-9a-f]{6})', out['theme']); hd=re.search(r'h1, h2, h3, h4, h5, h6 \{[^}]*color: (#[0-9a-f]{6})', out['theme'])
        ok('미리보기 색: 테마의 제목색·표 머리 바탕·줄무늬·인용 상자가 들어감(흰 바탕)', th and hd and hd.group(1)!='#000000' and 'tbody tr:nth-child(2n)' in out['theme'] and 'border-radius: 6pt' in out['theme'] and 'background: #fff' in out['theme'], (th and th.group(1), hd and hd.group(1)))
        ok('청록·갈색 견본 색이 제목에 들어감', 'color: #0d5c6b' in out['teal'] and 'color: #7a4a1e' in out['brown'])
        # 어두운 테마에서도 '미리보기 색'은 밝은 짝 테마 색으로
        await ev("(()=>{ document.documentElement.dataset.theme='dark'; lulu.settings.printColors='theme'; return 1 })()")
        await ev("lulu.core.activeView().focus()"); await pg.keyboard.press('Control+Alt+p'); await pg.wait_for_timeout(1800)
        dk=(await ev("window.__printed"))[-1]
        tx=re.search(r'body \{ margin: 0; color: (#[0-9a-f]{6})', dk)
        ok('어두운 테마일 때도 글자는 짙은 색(밝은 짝 테마)', tx and int(tx.group(1)[1:3],16)<0x70, tx and tx.group(1))
        await ev("(()=>{ delete document.documentElement.dataset.theme; return 1 })()")
        # 미리보기 더보기: 미리보기 색 그대로
        await ev("lulu.settings.printColors='mono'"); await ev("lulu.core.activeView().focus()"); await pg.keyboard.press('Alt+p'); await pg.wait_for_timeout(800)
        pdfbtn=await pg.locator('.pv-btn', has_text='PDF').count()
        await pg.locator('.pv-bar button[title^="더보기"]').first.click(); await pg.wait_for_timeout(150)
        await pg.locator('.pop-item', has_text='미리보기 색 그대로').click(); await pg.wait_for_timeout(1800)
        last=(await ev("window.__printed"))[-1]
        ok('미리보기 위 PDF 단추·더보기의 ‘미리보기 색 그대로’', pdfbtn==1 and 'tbody tr:nth-child(2n)' in last and await ev("lulu.settings.printColors")=='mono', pdfbtn)
        ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
