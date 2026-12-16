import asyncio, subprocess, time, base64, zipfile, io, re
from playwright.async_api import async_playwright
PORT=8864
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): c=bool(c); res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+repr(i)[:300]), flush=True)
PNG=base64.b64encode(open('/home/claude/lulu/test/fixtures/test_photo.png','rb').read()).decode() if __import__('os').path.exists('/home/claude/lulu/test/fixtures/test_photo.png') else None
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); pg=await b.new_page(viewport={'width':1300,'height':850}); ev=pg.evaluate; errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        await ev("lulu.core.newUntitled('# 보고서\\n\\n본문 첫 문단.\\n\\n','r.md')"); await ev("(()=>{ const v=lulu.core.activeView(); v.dispatch({selection:{anchor:v.state.doc.length}}); v.focus(); return 1 })()")
        # 그림 붙여넣기(캡처한 그림을 붙이는 것처럼)
        await ev("""(async(b64)=>{ const bin=atob(b64); const u=new Uint8Array(bin.length); for(let i=0;i<bin.length;i++) u[i]=bin.charCodeAt(i);
          const dt=new DataTransfer(); dt.items.add(new File([u],'image.png',{type:'image/png'}));
          document.querySelector('.cm-content').dispatchEvent(new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true})); })""", PNG)
        await pg.wait_for_timeout(500)
        t=await ev("lulu.core.getText(lulu.core.activeDoc())")
        ok('그림 붙여넣기 → 문서에 그림 링크와 그림 보관', re.search(r'!\[그림1\]\(assets/%EA%B7%B8%EB%A6%BC1\.png\)', t) and await ev("Object.keys(lulu.core.activeDoc().assets||{}).length")==1, t)
        await pg.keyboard.press('Alt+p'); await pg.wait_for_timeout(900)
        nat=await pg.frame_locator('.pv-iframe').locator('img').first.evaluate("i=>i.naturalWidth")
        await pg.keyboard.press('Alt+p')
        ok('미리보기에 그림이 실제로 보임', nat>0, nat)
        # .lulu로 저장(가짜 파일 핸들로 저장 과정 그대로)
        await ev("""(()=>{ window.__saved=null; const h={ kind:'file', name:'보고서.lulu', queryPermission: async()=>'granted', requestPermission: async()=>'granted', isSameEntry: async(o)=>o===h,
            createWritable: async()=>({ write: async(d)=>{ window.__saved=d instanceof Uint8Array?d:new Uint8Array(await new Blob([d]).arrayBuffer()); }, close: async()=>{} }),
            getFile: async()=> new File([window.__saved||new Uint8Array()], '보고서.lulu', {lastModified: 1}) };
          const d=lulu.core.activeDoc(); d.handle=h; d.untitled=false; d.name='보고서.lulu'; return 1 })()""")
        okSave=await ev("lulu.core.saveDoc(lulu.core.activeDoc())")
        saved=await ev("(()=>{ let s=''; const b=window.__saved; for(let i=0;i<b.length;i+=0x8000) s+=String.fromCharCode.apply(null,b.subarray(i,i+0x8000)); return btoa(s) })()")
        z=zipfile.ZipFile(io.BytesIO(base64.b64decode(saved))); names=z.namelist()
        ok('.lulu 저장: 한 파일 안에 글(document.md)·그림(assets/)·정보(lulu.json)', okSave and 'document.md' in names and 'assets/그림1.png' in names and 'lulu.json' in names and '본문 첫 문단' in z.read('document.md').decode(), names)
        # 다시 열기
        await ev("(b64)=>{ const bin=atob(b64); const u=new Uint8Array(bin.length); for(let i=0;i<bin.length;i++) u[i]=bin.charCodeAt(i); return lulu.core.openFileObject(new File([u],'다시열기.lulu')).then(()=>1) }", saved)
        await pg.wait_for_timeout(400)
        re_ok=await ev("(()=>{ const d=lulu.core.activeDoc(); return [d.name, d.lang, Object.keys(d.assets||{}), lulu.core.getText(d).includes('assets/')] })()")
        ok('.lulu 다시 열기: 마크다운 문서로, 그림까지 그대로', re_ok[0]=='다시열기.lulu' and re_ok[1]=='markdown' and re_ok[2]==['그림1.png'] and re_ok[3], re_ok)
        for k in ['hwpx','docx','pptx']:
            arr=await ev(f"(async()=>{{ const b=await window.__lulu_exportBytes('{k}'); let s=''; for(let i=0;i<b.length;i+=0x8000) s+=String.fromCharCode.apply(null,b.subarray(i,i+0x8000)); return btoa(s) }})()")
            zz=zipfile.ZipFile(io.BytesIO(base64.b64decode(arr))); media=[n for n in zz.namelist() if re.match(r'(BinData/|word/media/|ppt/media/lulu)', n) and not n.endswith('/')]
            ok(f'{k.upper()} 내보내기에 문서 속 그림이 들어감', len(media)>=1, zz.namelist()[:20])
        # 그림이 있는 문서를 .md로 저장하려 하면 물어봄
        await ev("(()=>{ const d=lulu.core.activeDoc(); d.handle={ name:'다시열기.md', queryPermission: async()=>'granted', requestPermission: async()=>'granted', getFile: async()=>new File([''],'x'), createWritable: async()=>({write:async()=>{},close:async()=>{}}) }; d.name='다시열기.md'; d.lastModified=0; return 1 })()")
        print('dbg', await ev("(()=>{ const d=lulu.core.activeDoc(); return [d.name, !!d.assets, Object.keys(d.assets||{}).length, d.saving, !!d.handle] })()"))
        pr=asyncio.ensure_future(pg.evaluate("lulu.core.saveDoc(lulu.core.activeDoc())")); await pg.wait_for_timeout(1200)
        asked=await pg.locator('.modal', has_text='그림이 들어 있는 문서').count()
        print('modal text:', (await pg.locator('.modal').all_inner_texts())[:1])
        if asked: await pg.locator('.modal button', has_text='취소').first.click()
        await pr
        ok('그림 있는 문서를 .md로 저장하려 하면 .lulu 저장을 권함', asked==1)
        ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
