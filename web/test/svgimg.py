import asyncio, subprocess, time, base64, zipfile, re
from playwright.async_api import async_playwright
PORT=8853
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): c=bool(c); res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+repr(i)[:400]), flush=True)
SVG='<svg xmlns="http://www.w3.org/2000/svg" width="1160" height="660" viewBox="0 0 1160 660" role="img"><rect x="0" y="0" width="1160" height="660" rx="12" fill="#FFFFFF" stroke="#D5E0EA"/><rect x="62" y="170" width="275" height="130" rx="13" fill="#FFF0E4" stroke="#C36A36"/><text x="79" y="201" font-family="Malgun Gothic, sans-serif" font-size="20" font-weight="700" fill="#19314E">제1재생기</text></svg>'
B64=open('/tmp/svgdoc_b64.txt').read()
MD=f'''# 기술 검토

중요한 구조적 전제: 제1재생기와 증발기는 별도 구획임
<!-- SVG 그림 1: 자기완결형 인라인 SVG -->
{SVG.replace('><', '>\n<')}
그림 1. 주요 기기 역할 개념도

![현장 사진](test_photo.png)

![인터넷 그림](http://localhost:{PORT}/test_photo.png)

![데이터 그림](data:image/png;base64,{B64})

<img src="http://localhost:{PORT}/test_photo.png" alt="img 태그">

끝 문단.
'''
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); ctx=await b.new_context(viewport={'width':1400,'height':900})
        await ctx.add_init_script("window.print = function(){ try { (window.top.__printed = window.top.__printed || []).push(document.documentElement.outerHTML); } catch(e){} };")
        pg=await ctx.new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e))); ev=pg.evaluate
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        await ev("(t)=>lulu.core.newUntitled(t,'검토.md')", MD); await pg.wait_for_timeout(200)
        out={}
        for k in ['hwpx','docx','pptx']:
            arr=await ev(f"(async()=>{{ const b=await window.__lulu_exportBytes('{k}'); let s=''; for(let i=0;i<b.length;i+=0x8000) s+=String.fromCharCode.apply(null,b.subarray(i,i+0x8000)); return btoa(s) }})()")
            open(f'/tmp/si.{k}','wb').write(base64.b64decode(arr)); out[k]=zipfile.ZipFile(f'/tmp/si.{k}')
        hb=[n for n in out['hwpx'].namelist() if n.startswith('BinData/')]
        sec=out['hwpx'].read('Contents/section0.xml').decode()
        ok('HWPX: SVG 그림 1 + 인터넷 그림 2 + 데이터 그림 1 = 그림 4개(문서 옆 파일은 웹판에서 자리 표시), SVG 글자는 본문에 안 나옴', len(hb)==4 and '<svg' not in sec and 'font-family' not in sec and '[그림: 현장 사진]' in sec and '주요 기기 역할 개념도' in sec, (hb, re.findall(r'\[그림[^<]*', sec)))
        dm=[n for n in out['docx'].namelist() if n.startswith('word/media/')]
        ok('워드: SVG는 벡터(.svg)와 대체 PNG 함께', any(n.endswith('.svg') for n in dm) and out['docx'].read('word/document.xml').decode().count('<w:drawing>')==4 and 'svgBlip' in out['docx'].read('word/document.xml').decode(), dm)
        pm=[n for n in out['pptx'].namelist() if n.startswith('ppt/media/')]
        ok('PPTX: SVG 벡터·PNG 함께, 그림 슬라이드', any(n.endswith('.svg') for n in pm) and sum(n.endswith('.png') for n in pm)>=4, pm)
        await ev("lulu.core.activeView().focus()"); await pg.keyboard.press('Control+Alt+p'); await pg.wait_for_timeout(2500)
        html=(await ev("window.__printed||['']"))[-1]
        ok('PDF: 그림 4개가 들어감', html.count('<img')>=4 and '[그림: 현장 사진]' in html, html.count('<img'))
        ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
