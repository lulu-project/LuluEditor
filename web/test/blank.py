import asyncio, subprocess, time, base64, zipfile, re
from playwright.async_api import async_playwright
srv=subprocess.Popen(['python3','-m','http.server','8780','--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); pg=await b.new_page(); pg.set_default_timeout(8000); ev=pg.evaluate
        await pg.goto('http://localhost:8780/index.html'); await pg.wait_for_timeout(500)
        for name, src in [('blank.md', open('/tmp/blank.md').read()), ('exp.md', open('/tmp/exp.md').read())]:
            await ev("([t,n])=>lulu.core.newUntitled(t,n)", [src, name]); await pg.wait_for_timeout(200)
            for kind in ['hwpx','docx']:
                arr=await ev(f"(async()=>{{ const b=await window.__lulu_exportBytes('{kind}'); let s=''; for(let i=0;i<b.length;i+=0x8000) s+=String.fromCharCode.apply(null,b.subarray(i,i+0x8000)); return btoa(s) }})()")
                open(f'/tmp/{name}.{kind}','wb').write(base64.b64decode(arr))
        await b.close()
asyncio.run(main()); srv.terminate()
bad=0
for name in ['blank.md','exp.md']:
    s=zipfile.ZipFile(f'/tmp/{name}.hwpx').read('Contents/section0.xml').decode()
    top=re.sub(r'<hp:tbl .*?</hp:tbl>','[표]',s,flags=re.S); top=re.sub(r'<hp:pic .*?</hp:pic>','[그림]',top,flags=re.S)
    paras=re.findall(r'<hp:p [^>]*>(.*?)</hp:p>',top,re.S)
    print('==', name, 'HWPX 문단', len(paras))
    for i,p in enumerate(paras):
        t=''.join(re.findall(r'<hp:t>(.*?)</hp:t>',p,re.S)).replace('<hp:lineBreak/>','⏎')
        extra='[표]' if '[표]' in p else '[그림]' if '[그림]' in p else ''
        empty = not t.strip() and not extra
        bad += empty
        print(f'  {i:2d}', ('secPr+' if 'secPr' in p else ''), repr(t[:45]), extra, 'EMPTY!' if empty else '')
    x=zipfile.ZipFile(f'/tmp/{name}.docx').read('word/document.xml').decode()
    body=x[x.find('<w:body>'):]
    top=re.sub(r'<w:tbl>.*?</w:tbl>','[표]',body,flags=re.S)
    ps=re.findall(r'<w:p>(.*?)</w:p>|<w:p [^>]*>(.*?)</w:p>',top,re.S)
    empties=sum(1 for a,b2 in ps if not re.search(r'<w:t[ >]|<w:drawing',(a or b2)))
    print('  DOCX 빈 문단', empties)
print('빈 HWPX 문단 수', bad)
