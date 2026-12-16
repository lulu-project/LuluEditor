import asyncio, subprocess, time, base64, zipfile, re, io
from playwright.async_api import async_playwright
from PIL import Image
PORT=8863
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): c=bool(c); res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+repr(i)[:300]), flush=True)
def svg(w,h,attrs): return f'<svg xmlns="http://www.w3.org/2000/svg" {attrs}><rect x="2" y="2" width="{w-4}" height="{h-4}" rx="12" fill="#E8F2FC" stroke="#3578AF" stroke-width="2"/><text x="20" y="40" font-family="Malgun Gothic, sans-serif" font-size="22" fill="#19314E">그림 글자</text></svg>'
MD='# 그림\n\n'+svg(1160,660,'width="1160" height="660" viewBox="0 0 1160 660"')+'\n\n그림 1. 넓은 그림\n\n'+svg(600,1600,'width="600" height="1600" viewBox="0 0 600 1600"')+'\n\n그림 2. 아주 긴 그림\n\n'+svg(200,100,'width="200" height="100" viewBox="0 0 200 100"')+'\n\n그림 3. 작은 그림\n\n'+svg(453,302,'width="120mm" height="80mm"')+'\n\n그림 4. mm 단위 그림\n'
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); pg=await b.new_page(viewport={'width':1200,'height':800}); ev=pg.evaluate; errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        await ev("(t)=>lulu.core.newUntitled(t,'g.md')", MD); await pg.wait_for_timeout(200)
        arr=await ev("(async()=>{ const b=await window.__lulu_exportBytes('hwpx'); let s=''; for(let i=0;i<b.length;i+=0x8000) s+=String.fromCharCode.apply(null,b.subarray(i,i+0x8000)); return btoa(s) })()")
        z=zipfile.ZipFile(io.BytesIO(base64.b64decode(arr))); sec=z.read('Contents/section0.xml').decode()
        szs=[(int(a)/283.465, int(b2)/283.465) for a,b2 in re.findall(r'<hp:sz width="(\d+)"[^>]*height="(\d+)"', sec)]
        pngs=[Image.open(io.BytesIO(z.read(n))).size for n in sorted(x for x in z.namelist() if x.startswith('BinData/'))]
        print('mm', [(round(a),round(b2)) for a,b2 in szs], 'px', pngs)
        figs=[s for s in szs if s[0] > 20][:4]
        ok('넓은 그림: 본문 폭(155mm)에 맞춤, 비율 유지', abs(figs[0][0]-155)<1 and abs(figs[0][1]-155*660/1160)<1, figs[0])
        ok('아주 긴 그림: 쪽 높이(215mm)를 넘지 않음', figs[1][1]<=215.5 and abs(figs[1][0]-215*600/1600)<1, figs[1])
        ok('작은 그림: 억지로 늘리지 않음(60mm)', abs(figs[2][0]-60)<1, figs[2])
        ok('mm 단위 그림: 본래 크기 120mm 그대로', abs(figs[3][0]-120)<1.5 and abs(figs[3][1]-80)<1.5, figs[3])
        ok('그림 파일은 선명하게(넓은 그림 가로 2400px)', pngs[0][0]>=2300, pngs)
        await ev("lulu.core.activeView().focus()")
        ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
