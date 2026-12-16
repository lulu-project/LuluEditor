import asyncio, subprocess, time
from playwright.async_api import async_playwright
PORT=8771
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+str(i)), flush=True)
MD=open('/tmp/doc.md').read()+'\n\n| 항목 | 값 |\n|---|---|\n| 시장 규모 | 1,200억 원 |\n| 성장률 | 8.4% |\n\n```\n코드 블록\n```\n\n[링크](https://example.com) <b>태그</b>\n'
HT='<!doctype html>\n<html>\n<head><title>시험</title><style>p{color:red}</style></head>\n<body>\n<!-- 주석 -->\n<h1 class="t" id="a">HTML 제목</h1>\n<p>본문 &amp; 엔티티</p>\n<script>document.body.insertAdjacentHTML("beforeend","<div id=injected>X</div>")</script>\n</body>\n</html>\n'
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); ctx=await b.new_context(viewport={'width':1440,'height':900}); ctx.set_default_timeout(4000)
        await ctx.grant_permissions(['clipboard-read','clipboard-write'], origin=f'http://localhost:{PORT}')
        pg=await ctx.new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
        ev=pg.evaluate
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        await ev("(t)=>{ lulu.core.newUntitled(t,'보고서.md'); }", MD); await pg.wait_for_timeout(300)
        r=await ev("(()=>{ const d=lulu.core.activeDoc(); return [d.lang, document.querySelectorAll('.cm-content .tok-heading').length, document.querySelectorAll('.cm-content .tok-strong').length, document.querySelectorAll('.cm-content .tok-code').length, document.querySelectorAll('.cm-content .tok-url, .cm-content .tok-link').length, document.querySelectorAll('.cm-content .tok-tag').length]})()")
        ok('마크다운 태그 종류별 강조(제목·굵게·코드·링크·HTML 태그)', r[0]=='markdown' and all(x>0 for x in r[1:]), r)
        await ev("lulu.core.activeView().focus()"); await pg.keyboard.press('Alt+p'); await pg.wait_for_timeout(700)
        fr=pg.frame_locator('.pv-iframe')
        h1=await fr.locator('h1').inner_text(); tbl=await fr.locator('table td').count(); scr=await ev("document.querySelector('.pv-iframe').getAttribute('sandbox')")
        ok('미리보기 열기(Alt+P): 제목·표 렌더링, 스크립트 차단', h1=='기술가치평가 보고서' and tbl==4 and scr=='allow-same-origin', (h1,tbl,scr))
        await pg.screenshot(path='/tmp/pv_md.png')
        await ev("(()=>{const v=lulu.core.activeView(); v.dispatch({changes:{from:2,insert:'새 '}})})()"); await pg.wait_for_timeout(600)
        ok('입력하면 미리보기 즉시 반영', (await fr.locator('h1').inner_text())=='새 기술가치평가 보고서')
        await fr.locator('h2').nth(1).dblclick(); await pg.wait_for_timeout(200)
        ln=await ev("lulu.core.activeView().state.doc.lineAt(lulu.core.activeView().state.selection.main.head).number")
        ok('미리보기에서 더블클릭 → 원문 줄로 이동', ln==12, ln)
        await ev("lulu.runCommand('prefs')") if False else None
        await pg.locator('.tool[data-tool=synMenu]').click(); await pg.wait_for_timeout(150)
        await pg.locator('.syn-chip', has_text='제목').click(); await pg.wait_for_timeout(150)
        c=await ev("(()=>{const e=document.querySelector('.cm-content .tok-heading'); return [getComputedStyle(e).color, getComputedStyle(e.closest('.cm-line')).color, getComputedStyle(e).fontWeight]})()")
        ok('태그 강조 끄기(제목) → 본문 글자로', c[0]==c[1] and c[2]=='400', c)
        await pg.screenshot(path='/tmp/syn_pop.png')
        await pg.locator('.syn-actions .btn', has_text='모두 켜기').click(); await pg.keyboard.press('Escape')
        await pg.locator('.pv-btn', has_text='구글독스용 복사').click(); await pg.wait_for_timeout(300)
        clip=await ev("""(async()=>{ const it=(await navigator.clipboard.read())[0]; const h=await (await it.getType('text/html')).text(); const t=await (await it.getType('text/plain')).text();
          return {types:it.types.join(','), h1:/<h1>새 기술가치평가 보고서<\\/h1>/.test(h), table:/<table[^>]*border="1"/.test(h) && /<th style="border:1px solid #000000/.test(h), color:/color|background|font-family|class=|data-line|<img|<code/.test(h), strong:/<strong>정밀 가공 기술<\\/strong>/.test(h), plain:t.includes('시장 규모'), html:h.slice(0,300)} })()""")
        ok('구글독스용 복사: 제목·굵게·표(테두리) 유지, 색·배경·글꼴·코드 서식 제거', 'text/html' in clip['types'] and clip['h1'] and clip['table'] and clip['strong'] and not clip['color'] and clip['plain'], clip)
        n=await ev("(async()=>{ const m=await import('data:text/javascript,'); return 0 })()") if False else 0
        size=await ev("(async()=>{ const b=await window.__lulu_png(); return b ? b.size : 0 })()")
        ok('미리보기 PNG 만들기', size>5000, size)
        # HTML 문서
        await ev("(t)=>{ lulu.core.newUntitled(t,'페이지.html'); }", HT); await pg.wait_for_timeout(300)
        r=await ev("(()=>[lulu.core.activeDoc().lang, ...['tok-tag','tok-attr','tok-value','tok-comment','tok-other'].map(c=>document.querySelectorAll('.cm-content .'+c).length)])()")
        ok('HTML 태그·속성·값·주석·문서 정보 강조', r[0]=='html' and all(x>0 for x in r[1:]), r)
        await ev("lulu.core.activeView().focus()"); await pg.keyboard.press('Alt+p'); await pg.wait_for_timeout(700)
        fr2=pg.frame_locator('.pane:not([data-preview=""]) .pv-iframe')
        t1=await fr2.locator('h1').inner_text(); inj=await fr2.locator('#injected').count()
        ok('HTML 미리보기(기본은 스크립트 차단)', t1=='HTML 제목' and inj==0, (t1,inj))
        await pg.locator('.pv-btn', has_text='스크립트 실행').click(); await pg.wait_for_timeout(700)
        sb=await ev("document.querySelector('.pane[data-preview=side] .pv-iframe').getAttribute('sandbox')")
        ok('스크립트 실행 켜면 다른 출처로 격리된 실행', sb=='allow-scripts allow-popups allow-modals', sb)
        await pg.screenshot(path='/tmp/pv_html.png')
        await pg.locator('.pv-btn[title^="미리보기만"]').click(); await pg.wait_for_timeout(200)
        vis=await ev("[getComputedStyle(document.querySelector('.pane[data-preview=only] .pane-editor')).display]")
        ok('미리보기만 크게 보기', vis==['none'], vis)
        # 텍스트 문서도 바로 미리보기(v0.10.2부터), 형식 전환하면 강조
        await ev("lulu.core.newUntitled('# 제목\\n본문','메모.txt')"); await pg.wait_for_timeout(200)
        await ev("lulu.core.activeView().focus()"); await pg.keyboard.press('Alt+p'); await pg.wait_for_timeout(200)
        a=await ev("lulu.core.activeDoc().preview")
        await pg.locator('.st-btn', has_text='텍스트').click(); await pg.locator('.lang-menu .pop-item', has_text='마크다운').click(); await pg.wait_for_timeout(200)
        b2=await ev("[lulu.core.activeDoc().lang, document.querySelectorAll('.cm-content .tok-heading').length]")
        ok('텍스트 문서도 바로 미리보기, 상태 표시줄로 마크다운 전환하면 강조', a=='side' and b2[0]=='markdown' and b2[1]>0, (a,b2))
        print(errs or 'no page errors'); ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
