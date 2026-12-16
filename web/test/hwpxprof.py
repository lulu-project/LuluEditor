import asyncio, subprocess, time, base64, zipfile, re, sys, json, warnings
from playwright.async_api import async_playwright
warnings.filterwarnings('ignore')
sys.path.insert(0,'/mnt/skills/plugins/hwpx-filler/scripts')
from hwpx_lib import verify
from hwpx import HwpxDocument
PORT=8805
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
MD='# 대제목\n\n## 1. 개요\n\n본문 문단.\n\n- 첫 단계\n - 둘째 단계(한 칸)\n  - 셋째 단계\n- 다시 첫 단계\n\n| 가 | 나 |\n|---|---|\n| 1 | 2 |\n'
res=[]
def ok(n,c,i=''): res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+str(i)), flush=True)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); pg=await (await b.new_context(viewport={'width':1400,'height':1000})).new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e))); ev=pg.evaluate
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        await ev("(t)=>lulu.core.newUntitled(t,'s.md')", MD); await pg.wait_for_timeout(200)
        await ev("lulu.runCommand('hwpxStyles')"); await pg.wait_for_timeout(400)
        async def setname(label, val):
            inp=pg.locator('.hs-table tr', has=pg.locator('th', has_text=label)).locator('input.field').first
            await inp.fill(val)
        await setname('제목 1','□ 대제목'); await setname('제목 2','개요 2'); await setname('목록 1단계','본문'); await setname('목록 2단계','목록2단')
        await pg.locator('.hs-table tr', has=pg.locator('th', has_text='목록 1단계')).locator('.hs-bullet').fill('○')
        await pg.locator('.hs-table tr', has=pg.locator('th', has_text='목록 2단계')).locator('.hs-bullet').fill('-')
        await pg.locator('.hs-border', has_text='가로선만').click(); await pg.wait_for_timeout(100)
        await pg.screenshot(path='/tmp/hsp.png')
        await pg.locator('.modal-buttons .btn', has_text='닫기').click(); await pg.wait_for_timeout(200)
        arr=await ev("(async()=>{ const b=await window.__lulu_exportBytes('hwpx'); let s=''; for(let i=0;i<b.length;i+=0x8000) s+=String.fromCharCode.apply(null,b.subarray(i,i+0x8000)); return btoa(s) })()")
        open('/tmp/p1.hwpx','wb').write(base64.b64decode(arr))
        z=zipfile.ZipFile('/tmp/p1.hwpx'); s=z.read('Contents/section0.xml').decode(); h=z.read('Contents/header.xml').decode()
        styles={m.group(2):(m.group(1),m.group(3)) for m in re.finditer(r'<hh:style id="(\d+)" type="PARA" name="([^"]+)" engName="[^"]*" paraPrIDRef="(\d+)"',h)}
        top=re.sub(r'<hp:tbl .*?</hp:tbl>','',s,flags=re.S)
        paras=[(m.group(1),m.group(2),''.join(re.findall(r'<hp:t>(.*?)</hp:t>',m.group(3)))) for m in re.finditer(r'<hp:p [^>]*paraPrIDRef="(\d+)" styleIDRef="(\d+)"[^>]*>(.*?)</hp:p>',top,re.S)]
        byid={v[0]:k for k,v in styles.items()}
        got={t:byid.get(sid) for _,sid,t in paras if t}
        ok('없는 이름(□ 대제목·목록2단)은 새 스타일로 만들어 연결', '□ 대제목' in styles and '목록2단' in styles and int(styles['□ 대제목'][0])>=23 and got.get('대제목')=='□ 대제목', (styles.keys(), got))
        ok('있는 이름(개요 2)은 그 스타일에 연결하되 자동 번호 없는 루루 모양으로 정의', got.get('1. 개요')=='개요 2' and 'heading type="OUTLINE"' not in re.search(r'<hh:paraPr id="%s"[\s\S]*?</hh:paraPr>'%styles['개요 2'][1],h).group(0), styles['개요 2'])
        ok('목록: ‘-’ 1단계=본문·○, 한 칸 들여씀 2단계=목록2단·-, 3단계=바탕글·기본 기호', got.get('○ 첫 단계')=='본문' and got.get('- 둘째 단계(한 칸)')=='목록2단' and got.get('▪ 셋째 단계')=='바탕글' and got.get('○ 다시 첫 단계')=='본문', got)
        bf=re.search(r'<hp:tc [^>]*borderFillIDRef="(\d+)"',s).group(1); bx=re.search(r'<hh:borderFill id="%s"[\s\S]*?</hh:borderFill>'%bf,h).group(0)
        ok('표 가로선만', 'leftBorder type="NONE"' in bx and 'topBorder type="SOLID"' in bx)
        v=verify('/tmp/p1.hwpx'); HwpxDocument.open('/tmp/p1.hwpx'); ok('HWPX 구조 점검·열기', not v, v)
        # 유형: 새 유형 만들기 → 바뀐 설정이 따로 저장되는지
        await ev("lulu.runCommand('hwpxStyles')"); await pg.wait_for_timeout(300)
        await pg.locator('.hs-prof .btn', has_text='새 유형').click(); await pg.wait_for_timeout(200)
        await pg.locator('.modal input').last.fill('보고서형'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300)
        sel=await ev("[...document.querySelectorAll('#hs-prof-sel option')].map(o=>[o.textContent,o.selected])")
        empty=await ev("[...document.querySelectorAll('.hs-table input.field:not(.hs-bullet)')].every(i=>!i.value)")
        ok('새 유형: 목록에 추가·선택, 설정은 비어 있음(모두 바탕글)', ['보고서형',True] in sel and len(sel)==2 and empty, sel)
        # JSON 저장(가로채기) → 불러오기
        await ev("""(()=>{ window.__saved=null; window.showSaveFilePicker=async()=>({ name:'x.json', createWritable: async()=>({ write: async(d)=>{ window.__saved = typeof d==='string'? d : await new Response(d).text() }, close: async()=>{} }) }); return 1 })()""")
        await pg.locator('#hs-prof-sel').select_option(label='기본 유형'); await pg.wait_for_timeout(200)
        await pg.locator('.hs-io .btn', has_text='이 유형 JSON으로 저장').click(); await pg.wait_for_timeout(500)
        j=json.loads(await ev("window.__saved"))
        ok('유형 JSON 저장: 이름·스타일·기호·표 테두리', j['format']=='lulu-hwpx-style' and j['profiles'][0]['styles'].get('h1')=='□ 대제목' and j['profiles'][0]['bullets'][:2]==['○','-'] and j['profiles'][0]['tableBorder']=='horizontal', j)
        j['profiles'][0]['name']='가져온 유형'; open('/tmp/prof.json','w').write(json.dumps(j,ensure_ascii=False))
        async with pg.expect_file_chooser() as fc:
            await pg.locator('.hs-io .btn', has_text='JSON 불러오기').click()
        await (await fc.value).set_files('/tmp/prof.json'); await pg.wait_for_timeout(400)
        sel=await ev("[...document.querySelectorAll('#hs-prof-sel option')].map(o=>[o.textContent,o.selected])")
        h1=await ev("document.querySelector('.hs-table input.field').value")
        ok('JSON 불러오기: 새 유형으로 추가되고 선택됨', ['가져온 유형',True] in sel and len(sel)==3 and h1=='□ 대제목', (sel,h1))
        await pg.locator('.modal-buttons .btn', has_text='닫기').click(); await pg.wait_for_timeout(200)
        await ev("lulu.core.activeView().focus()")
        await pg.reload(); await pg.wait_for_timeout(600)
        keep=await ev("[lulu.settings.hwpxProfiles.length, lulu.settings.hwpxProfiles.find(p=>p.id===lulu.settings.hwpxActive).name]")
        ok('다시 열어도 유형 목록·선택 유지', keep==[3,'가져온 유형'], keep)
        ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
