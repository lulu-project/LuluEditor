import asyncio, subprocess, time, json
from playwright.async_api import async_playwright
PORT=8775
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+str(i)), flush=True)
S={
 'Code.gs':("javascript","// 시트 정리\nfunction onOpen() {\n  const ss = SpreadsheetApp.getActive();\n  var n = 42; let ok = true;\n  ss.addMenu('루루', [{name: '정리', functionName: 'tidy'}]);\n}\n",['keyword','func','value','comment','number']),
 'app.ts':("typescript","interface A { x: number }\nconst f = (a: A): string => `값 ${a.x}`; // 주석\n",['keyword','func','value','comment']),
 'data.json':("json",'{"name": "루루", "n": 3, "ok": true, "x": null}\n',['prop','value','number']),
 'main.py':("python","# 주석\ndef hello(name):\n    return f'안녕 {name}' if True else 1\n",['keyword','func','value','comment','number']),
 'style.css':("css","/* c */\n.box { color: #333; margin: 4px; }\n",['comment','prop','number']),
 'q.sql':("sql","SELECT name, COUNT(*) FROM t WHERE id = 3 -- c\n",['keyword','number','comment']),
 'cfg.yml':("yaml","name: 루루\nport: 8080\n# 주석\n",['prop','comment']),
 'run.sh':("shell","#!/bin/bash\n# 주석\necho \"안녕\" && exit 0\n",['comment','value','keyword']),
 'set.ini':("ini","[main]\n; 주석\nkey=value\n",['comment','prop']),
 'App.java':("java","public class App { int n = 1; /* c */ }\n",['keyword','func','number','comment']),
 'm.c':("cpp","#include <stdio.h>\nint main(){ return 0; } // c\n",['keyword','number','comment']),
 'x.xml':("xml","<?xml version=\"1.0\"?>\n<root a=\"1\"><!-- c --></root>\n",['tag','attr','value','comment']),
}
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); ctx=await b.new_context(viewport={'width':1400,'height':860}); ctx.set_default_timeout(4000)
        pg=await ctx.new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e))); ev=pg.evaluate
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        bad=[]
        for name,(lang,src,kinds) in S.items():
            await ev("([t,n])=>lulu.core.newUntitled(t,n)", [src,name]); await pg.wait_for_timeout(250)
            r=await ev("(kinds)=>({lang: lulu.core.activeDoc().lang, counts: Object.fromEntries(kinds.map(k=>[k, document.querySelectorAll('.cm-content .tok-'+k).length]))})", kinds)
            if r['lang']!=lang or not all(v>0 for v in r['counts'].values()): bad.append((name,r))
            if name=='Code.gs': await pg.screenshot(path='/tmp/gs.png', clip={'x':0,'y':60,'width':900,'height':330})
        ok('확장자별 자동 인식·강조(.gs 포함 12개 형식)', not bad, bad)
        # 형식 직접 바꾸기
        await ev("lulu.core.newUntitled('def a():\\n    return 1','메모.txt')"); await pg.wait_for_timeout(200)
        await pg.locator('.st-btn', has_text='텍스트').click(); await pg.locator('.lang-menu .pop-item', has_text='Python').click(); await pg.wait_for_timeout(200)
        r=await ev("[lulu.core.activeDoc().lang, document.querySelectorAll('.cm-content .tok-keyword').length]")
        ok('상태 표시줄에서 형식(언어) 직접 고르기', r[0]=='python' and r[1]>0, r)
        # 강조 끄기(키워드)
        await pg.locator('.tool[data-tool=synMenu]').click(); await pg.wait_for_timeout(150)
        chips=await ev("[...document.querySelectorAll('.syn-pop .syn-chip')].map(c=>c.textContent)")
        await pg.locator('.syn-pop .syn-chip', has_text='키워드').click(); await pg.wait_for_timeout(100)
        c=await ev("(()=>{const e=document.querySelector('.cm-content .tok-keyword'); return getComputedStyle(e).color===getComputedStyle(e.closest('.cm-line')).color})()")
        await pg.locator('.syn-actions .btn', has_text='모두 켜기').click(); await pg.keyboard.press('Escape')
        ok('코드 문서의 태그 강조 메뉴(키워드·함수·숫자 등)와 끄기', '키워드' in chips and '함수·클래스 이름' in chips and '제목' not in chips and c, (chips,c))
        # 미리보기는 마크다운·HTML만
        await ev("lulu.core.activeView().focus()"); await pg.keyboard.press('Alt+p'); await pg.wait_for_timeout(200)
        ok('코드 문서는 미리보기 대신 안내', await ev("lulu.core.activeDoc().preview")==None)
        print(errs or 'no page errors'); ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
