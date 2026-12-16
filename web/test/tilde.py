import asyncio, subprocess, time, base64, zipfile, re
from playwright.async_api import async_playwright
PORT=8835
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+str(i)[:400]), flush=True)
MD='# 일정\n\n사업 기간은 3월~5월이고 참여 인원은 10~20명이다.\n\n- 1차: 4~6주\n- 2차: ~~취소된 일정~~\n\n| 구분 | 기간 |\n|---|---|\n| 준비 | 1~2주 |\n'
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); ctx=await b.new_context(viewport={'width':1400,'height':900})
        await ctx.grant_permissions(['clipboard-read','clipboard-write'], origin=f'http://localhost:{PORT}')
        await ctx.add_init_script("window.print = function(){ try { (window.top.__printed = window.top.__printed || []).push(document.documentElement.outerHTML); } catch(e){} };")
        pg=await ctx.new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e))); ev=pg.evaluate
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        await ev("(t)=>lulu.core.newUntitled(t,'일정.md')", MD); await ev("lulu.core.activeView().focus()")
        await pg.keyboard.press('Alt+p'); await pg.wait_for_timeout(900)
        fr=pg.frame_locator('.pv-iframe')
        dels=await fr.locator('del, s').all_inner_texts(); body=await fr.locator('body').inner_text()
        ok('미리보기: 범위 물결표는 그대로, ~~두 개~~만 취소선', dels==['취소된 일정'] and '3월~5월' in body and '10~20명' in body and '1~2주' in body, (dels, body[:200]))
        arr=await ev("(async()=>{ const b=await window.__lulu_exportBytes('hwpx'); let s=''; for(let i=0;i<b.length;i+=0x8000) s+=String.fromCharCode.apply(null,b.subarray(i,i+0x8000)); return btoa(s) })()")
        open('/tmp/tilde.hwpx','wb').write(base64.b64decode(arr))
        z=zipfile.ZipFile('/tmp/tilde.hwpx'); sec=z.read('Contents/section0.xml').decode(); hd=z.read('Contents/header.xml').decode()
        strikeIds={m.group(1) for m in re.finditer(r'<hh:charPr id="(\d+)"[^>]*>(?:(?!</hh:charPr>).)*<hh:strikeout shape="(?!NONE)',hd,re.S)}
        struck=[''.join(re.findall(r'<hp:t>(.*?)</hp:t>',m.group(2))) for m in re.finditer(r'<hp:run charPrIDRef="(\d+)"[^>]*>(.*?)</hp:run>',sec,re.S) if m.group(1) in strikeIds]
        ok('HWPX: 범위 물결표 글자 그대로, 취소선은 ~~두 개~~ 부분만', '3월~5월' in sec and '10~20명' in sec and '1~2주' in sec and struck==['취소된 일정'], struck)
        await ev("lulu.runCommand('pdfDoc')"); await pg.wait_for_timeout(2500)
        html=(await ev("window.__printed||['']"))[-1]
        ok('PDF·인쇄: 같은 규칙', re.findall(r'<s>(.*?)</s>',html)==['취소된 일정'] and '3월~5월' in html, re.findall(r'<s>(.*?)</s>',html))
        ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
