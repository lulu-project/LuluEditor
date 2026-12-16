import asyncio, subprocess, time, base64, zipfile, re, sys, warnings
from playwright.async_api import async_playwright
warnings.filterwarnings('ignore')
sys.path.insert(0,'/mnt/skills/plugins/hwpx-filler/scripts')
from hwpx_lib import verify
PORT=8808
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
SRC='첫째 줄.\n둘째 줄.\n\n빈 줄 다음.\n\n\n빈 줄 두 개 다음.\n- 목록 하나\n- 목록 둘\n\n- 띄운 목록\n마지막 줄.'
res=[]
def ok(n,c,i=''): res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+str(i)), flush=True)
def paras(path):
    s=zipfile.ZipFile(path).read('Contents/section0.xml').decode()
    return [(''.join(re.findall(r'<hp:t>(.*?)</hp:t>',m.group(1))).replace('<hp:lineBreak/>','⏎') or '〔빈〕') for m in re.finditer(r'<hp:p [^>]*>(.*?)</hp:p>',s,re.S)]
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); ctx=await b.new_context(viewport={'width':1400,'height':900})
        await ctx.grant_permissions(['clipboard-read','clipboard-write'], origin=f'http://localhost:{PORT}')
        pg=await ctx.new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e))); ev=pg.evaluate
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        await ev("(t)=>{ lulu.settings.previewBreaks=true; lulu.core.newUntitled(t,'규칙.md'); return 1 }", SRC); await pg.wait_for_timeout(200)
        async def export(rule, kind='hwpx'):
            await ev("(r)=>{ const s=lulu.settings; const pr=s.hwpxProfiles.find(x=>x.id===s.hwpxActive)||s.hwpxProfiles[0]; pr.lineRule=r; return 1 }", rule)
            arr=await ev(f"(async()=>{{ const b=await window.__lulu_exportBytes('{kind}'); let s=''; for(let i=0;i<b.length;i+=0x8000) s+=String.fromCharCode.apply(null,b.subarray(i,i+0x8000)); return btoa(s) }})()")
            path=f'/tmp/lr_{rule}.{kind}'; open(path,'wb').write(base64.b64decode(arr)); return path
        await ev("lulu.runCommand('hwpxStyles')"); await pg.wait_for_timeout(300)
        rules=await ev("[...document.querySelectorAll('.hs-rule')].map(r=>[r.querySelector('b').textContent, r.getAttribute('aria-checked')])")
        ok('유형 창에 줄 나눔 규칙 3가지, 기본은 ‘엔터 한 번 = 한 문단’', len(rules)==3 and rules[0]==['엔터 한 번 = 한 문단 (추천)','true'], rules)
        await pg.screenshot(path='/tmp/lr_dialog.png')
        await pg.locator('.modal-buttons .btn', has_text='닫기').click(); await pg.wait_for_timeout(200)
        P=paras(await export('md'))
        ok('마크다운 표준: 붙은 줄은 이어 붙이고 강제 줄바꿈(⏎)은 없음(‘줄바꿈 그대로’ 켜져 있어도)', P[:3]==['첫째 줄. 둘째 줄.','빈 줄 다음.','빈 줄 두 개 다음.'] and not any('⏎' in x for x in P) and '〔빈〕' not in P, P)
        P=paras(await export('line'))
        ok('엔터 한 번 = 한 문단: 줄마다 문단, 빈 문단 없음, 목록 아래 줄도 따로', P==['첫째 줄.','둘째 줄.','빈 줄 다음.','빈 줄 두 개 다음.','• 목록 하나','• 목록 둘','• 띄운 목록','마지막 줄.'], P)
        path=await export('raw'); P=paras(path)
        ok('원문 그대로: 빈 줄 개수만큼 빈 문단', P==['첫째 줄.','둘째 줄.','〔빈〕','빈 줄 다음.','〔빈〕','〔빈〕','빈 줄 두 개 다음.','• 목록 하나','• 목록 둘','〔빈〕','• 띄운 목록','마지막 줄.'], P)
        ok('원문 그대로 HWPX 구조 점검', not verify(path))
        x=zipfile.ZipFile(await export('raw','docx')).read('word/document.xml').decode()
        body=x[x.find('<w:body>'):]
        texts=[''.join(re.findall(r'<w:t[^>]*>([^<]*)</w:t>',m)) for m in re.findall(r'<w:p/>|<w:p[ >].*?</w:p>',body,re.S)]
        ok('워드도 같은 규칙(원문 그대로: 빈 문단 4개)', sum(1 for t in texts if not t)==4 and '첫째 줄.' in texts and '둘째 줄.' in texts, texts)
        # 미리보기
        await ev("(()=>{ const s=lulu.settings; s.hwpxProfiles.find(x=>x.id===s.hwpxActive).lineRule='line'; lulu.core.activeView().focus(); return 1 })()")
        await pg.keyboard.press('Alt+p'); await pg.wait_for_timeout(800)
        fr=pg.frame_locator('.pv-iframe')
        n=await fr.locator('.blk p').count(); first=await fr.locator('.blk p').first.inner_text()
        ok('미리보기도 규칙을 따름(엔터 한 번 = 한 문단: 첫째 줄이 혼자 한 문단)', first=='첫째 줄.' and n>=4, (first,n))
        ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
