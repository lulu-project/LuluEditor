import asyncio, subprocess, time, base64
from playwright.async_api import async_playwright
from pptx import Presentation
PORT=8851
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): c=bool(c); res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+repr(i)[:500]), flush=True)
MD='''# 공공조달 시장 진입 상담 질문지

**주식회사 그린시티솔루션 | 2026년 10월**

## 1. 상담 목적

당사는 TOC 연속측정장치를 국가 K-테스트베드에서 성능확인을 받은 뒤 혁신제품 지정을 추진하려 한다.

- 혁신제품 추천 대상 여부와 <파랑>보완할 부분</파랑>
- 플랫폼 인정 기준
  - 세부 기준 하나
- **최초 신청 범위**와 일정

## 2. 회사 및 제품 현황

| 구분 | 내용 |
|---|---|
| 제품 구성 | 6채널 순차측정, 자동세정 |
| 개발 단계 | 개발 완료, 실증 예정 |
| 지식재산 | 등록특허 1건 |

## 3. 긴 목록

''' + '\n'.join(f'- {i}번째 검토 항목: 내용이 조금 긴 문장으로 이어진다' for i in range(1,15)) + '''

# 부록

## 순서도

```mermaid
flowchart LR
  A[수집] --> B[분석] --> C[제어]
```
'''
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); pg=await b.new_page(viewport={'width':1400,'height':900}); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e))); ev=pg.evaluate
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(500)
        await ev("(t)=>lulu.core.newUntitled(t,'상담.md')", MD); await pg.wait_for_timeout(200)
        get=lambda: ev("(async()=>{ const b=await window.__lulu_exportBytes('pptx'); let s=''; for(let i=0;i<b.length;i+=0x8000) s+=String.fromCharCode.apply(null,b.subarray(i,i+0x8000)); return btoa(s) })()")
        open('/tmp/out.pptx','wb').write(base64.b64decode(await get()))
        prs=Presentation('/tmp/out.pptx')
        texts=[' / '.join(sh.text_frame.text[:30] for sh in s.shapes if sh.has_text_frame) for s in prs.slides]
        for x in texts: print('  ', x)
        ok('루루 기본(나누지 않음): 표지·내용·표·긴 목록 한 장·구역·그림, 16:9', len(prs.slides)==6 and '공공조달 시장 진입 상담 질문지' in texts[0] and not any('(계속)' in t for t in texts) and any('부록' in t for t in texts) and prs.slide_width==12192000, texts)
        long=[sh for sh in prs.slides[3].shapes if sh.has_text_frame and len(sh.text_frame.paragraphs)>10][0]
        szs=[r.font.size.pt for p2 in long.text_frame.paragraphs for r in p2.runs if r.font.size]
        ok('넘치는 장(14줄)은 한 장에 두고 글자를 줄여 맞춤', len(long.text_frame.paragraphs)==14 and max(szs)<20, szs[:3])
        await ev("lulu.settings.pptxMaxLines=9")
        open('/tmp/out9.pptx','wb').write(base64.b64decode(await get()))
        p9=Presentation('/tmp/out9.pptx'); t9=[' / '.join(sh.text_frame.text[:30] for sh in s.shapes if sh.has_text_frame) for s in p9.slides]
        ok('9줄로 고르면 (계속) 장으로 나눔', len(p9.slides)==7 and any('(계속)' in t for t in t9), len(p9.slides))
        await ev("lulu.settings.pptxMaxLines=0")
        t0=[sh.text_frame.text for sh in prs.slides[0].shapes if sh.has_text_frame]
        ok('표지: 제목과 부제', '공공조달 시장 진입 상담 질문지' in t0 and any('그린시티솔루션' in x for x in t0), t0)
        tbl=[sh for s in prs.slides for sh in s.shapes if sh.has_table]
        ok('표: 머리 행·자료 3행', len(tbl)==1 and tbl[0].table.cell(0,0).text=='구분' and tbl[0].table.cell(3,1).text=='등록특허 1건', len(tbl))
        pics=[sh for s in prs.slides for sh in s.shapes if sh.shape_type==13]
        ok('순서도는 그림 슬라이드로', len(pics)==1)
        body=[sh for sh in prs.slides[1].shapes if sh.has_text_frame and len(sh.text_frame.paragraphs)>2][0]
        runs=[(r.text, r.font.bold, str(r.font.color.rgb) if r.font.color and r.font.color.type else None) for p in body.text_frame.paragraphs for r in p.runs]
        lv=[p._p.pPr.get('marL') for p in body.text_frame.paragraphs]
        ok('목록 단계·굵게·글자 색 유지', '685800' in lv and any(t=='최초 신청 범위' and bb for t,bb,c in runs) and any(t=='보완할 부분' and c=='1A5FB4' for t,bb,c in runs), (lv, runs))
        # 내 템플릿(파이썬 기본 4:3 영어 레이아웃)
        open('/tmp/mytpl.pptx','wb').write(open('/tmp/mytpl_src.pptx','rb').read())
        data=base64.b64encode(open('/tmp/mytpl.pptx','rb').read()).decode()
        await ev("(d)=>{ const b=Uint8Array.from(atob(d),c=>c.charCodeAt(0)); return lulu.keyfile && true }", data)
        await ev("""(d)=>new Promise(async r=>{ const b=Uint8Array.from(atob(d),c=>c.charCodeAt(0)); const st=await import('/__nope__').catch(()=>null); r(1) })""", data)
        await ev("""(d)=>{ const b=Uint8Array.from(atob(d),c=>c.charCodeAt(0)); window.__tplBytes=b; return 1 }""", data)
        await ev("lulu.runCommand('pptxSettings')"); await pg.wait_for_timeout(400)
        async with pg.expect_file_chooser() as fc:
            await pg.locator('.px-dialog .btn', has_text='내 템플릿 넣기').click()
        await (await fc.value).set_files('/tmp/mytpl.pptx'); await pg.wait_for_timeout(600)
        opts=await pg.locator('.px-dialog select').first.locator('option').all_inner_texts()
        await pg.screenshot(path='/tmp/px.png')
        await pg.locator('.px-dialog .modal-buttons .btn').click(); await pg.wait_for_timeout(200)
        open('/tmp/out2.pptx','wb').write(base64.b64decode(await get()))
        p2=Presentation('/tmp/out2.pptx'); n2=[s.slide_layout.name for s in p2.slides]
        ok('내 템플릿: 그 파일의 레이아웃(영문 이름)으로 만들고, 원래 들어 있던 예시 슬라이드는 뺌', n2[0]=='Title Slide' and 'Section Header' in n2 and 'Title and Content' in n2 and len(p2.slides)==len(prs.slides) and any('Title Slide' in o for o in opts), (n2, opts[:3]))
        ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
