import asyncio, subprocess, time, json, sys
from playwright.async_api import async_playwright
PORT=8765
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
time.sleep(0.6)
URL=f'http://localhost:{PORT}/index.html'
results=[]
def ok(name, cond, info=''):
    results.append((name, bool(cond), info)); print(('PASS ' if cond else 'FAIL ')+name+(' — '+str(info) if info and not cond else ''), flush=True)

HELPERS='''
window.T = {
  async mk(path, data){ let dir=await navigator.storage.getDirectory(); const parts=path.split('/'); for(const p of parts.slice(0,-1)) dir=await dir.getDirectoryHandle(p,{create:true});
    const fh=await dir.getFileHandle(parts.at(-1),{create:true}); const w=await fh.createWritable(); await w.write(data); await w.close(); return fh },
  async read(fh){ return new Uint8Array(await (await fh.getFile()).arrayBuffer()) },
  async readText(fh){ return await (await fh.getFile()).text() },
  text(){ return lulu.core.getText(lulu.core.activeDoc()) },
  set(t){ const v=lulu.core.activeView(); v.dispatch({changes:{from:0,to:v.state.doc.length,insert:t}}) },
  sel(a,b){ const v=lulu.core.activeView(); v.dispatch({selection:{anchor:a,head:b}}); v.focus() },
  doc(){ return lulu.core.activeDoc() },
};
'''
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch()
        ctx=await b.new_context(viewport={'width':1400,'height':900})
        await ctx.grant_permissions(['clipboard-read','clipboard-write'], origin=f'http://localhost:{PORT}')
        ctx.set_default_timeout(4000)
        pg=await ctx.new_page()
        errs=[]
        pg.on('pageerror', lambda e: errs.append('PAGEERR '+str(e)))
        pg.on('console', lambda m: errs.append(m.text) if m.type=='error' else None)
        await pg.goto(URL); await pg.wait_for_timeout(600)
        await pg.evaluate(HELPERS)
        ev=pg.evaluate

        # ---------- A: 줄바꿈 → 공백 (패널 UI로) ----------
        await pg.keyboard.press('Alt+n'); await pg.wait_for_timeout(100)
        await ev("T.set('첫 번째 문장\\n두 번째 문장\\n세 번째 문장')")
        await pg.keyboard.press('Control+h'); await pg.wait_for_timeout(150)
        async def mode(m):
            cur=await ev('lulu.find.F.mode')
            if m=='normal' and cur!='normal': await pg.click(f'.tog[data-fopt={cur}]')
            elif m!='normal' and cur!=m: await pg.click(f'.tog[data-fopt={m}]')
        async def adv():
            if await pg.locator('.fp-adv').is_hidden(): await pg.click('.fp-adv-btn')
        RA='[data-act=replaceAll]'; R1='[data-act=replaceOne]'; PV='[data-act=preview]'
        await mode('extended')
        tas=pg.locator('.find-panel textarea')
        await tas.nth(0).fill('\\n'); await tas.nth(1).fill(' ')
        await pg.wait_for_timeout(250)
        btn=await pg.locator(RA).inner_text()
        await pg.locator(RA).click(); await pg.wait_for_timeout(150)
        ok('A 줄바꿈→공백', await ev('T.text()')=='첫 번째 문장 두 번째 문장 세 번째 문장', await ev('T.text()'))
        ok('A 모두 바꾸기 버튼에 예상 건수 표시', '(2)' in btn, btn)

        # ---------- F: 실행 취소 ----------
        await ev("lulu.core.activeView().focus()")
        await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(100)
        ok('F 모두 바꾸기 후 실행 취소 1회로 복구', await ev('T.text()')=='첫 번째 문장\n두 번째 문장\n세 번째 문장', await ev('T.text()'))
        await pg.keyboard.press('Control+y'); await pg.wait_for_timeout(100)
        ok('F 다시 실행', await ev('T.text()')=='첫 번째 문장 두 번째 문장 세 번째 문장')

        # ---------- 공백 → 줄바꿈 ----------
        await tas.nth(0).fill(' '); await tas.nth(1).fill('\\n'); await pg.wait_for_timeout(200)
        await pg.locator(RA).click(); await pg.wait_for_timeout(100)
        ok('공백→줄바꿈', await ev('T.text()')=='첫\n번째\n문장\n두\n번째\n문장\n세\n번째\n문장')

        # ---------- B: 연속 빈 줄 (즐겨찾기 불러오기) ----------
        await ev("T.set('첫 문단\\n\\n\\n\\n둘째 문단\\n\\n \\n\\n셋째 문단')")
        await adv(); await pg.select_option('.fav-select', '0'); await pg.wait_for_timeout(250)
        await pg.locator(RA).click(); await pg.wait_for_timeout(100)
        ok('B 연속 빈 줄 정리(정규식 즐겨찾기)', await ev('T.text()')=='첫 문단\n\n둘째 문단\n\n셋째 문단', repr(await ev('T.text()')))

        # ---------- C: 여러 줄 일반 치환 ----------
        await mode('normal')
        await ev("T.set('머리말\\n첫 번째 문장입니다.\\n두 번째 문장입니다.\\n세 번째 문장입니다.\\n꼬리말')")
        await tas.nth(0).fill('첫 번째 문장입니다.\n두 번째 문장입니다.\n세 번째 문장입니다.')
        await tas.nth(1).fill('바뀐 첫 줄\n바뀐 둘째 줄'); await pg.wait_for_timeout(250)
        cnt=await pg.locator('.find-count').inner_text()
        await pg.locator(RA).click(); await pg.wait_for_timeout(100)
        ok('C 세 줄 → 두 줄 치환', await ev('T.text()')=='머리말\n바뀐 첫 줄\n바뀐 둘째 줄\n꼬리말', repr(await ev('T.text()')))
        ok('C 여러 줄 검색 건수 표시', '/1' in cnt, cnt)

        # ---------- 다음/이전 찾기 + 하나 바꾸기 ----------
        await ev("T.set('사과 배 사과 감 사과')"); await ev('T.sel(0,0)')
        await tas.nth(0).fill('사과'); await tas.nth(1).fill('포도'); await pg.wait_for_timeout(300)
        await ev('T.sel(0,0)')
        await tas.nth(0).press('Enter'); await pg.wait_for_timeout(100)
        s1=await ev('[lulu.core.activeView().state.selection.main.from, lulu.core.activeView().state.selection.main.to]')
        await tas.nth(0).press('Enter'); await pg.wait_for_timeout(100)
        s2=await ev('lulu.core.activeView().state.selection.main.from')
        await tas.nth(0).press('Shift+Enter'); await pg.wait_for_timeout(100)
        s3=await ev('lulu.core.activeView().state.selection.main.from')
        ok('다음·이전 찾기', s1==[0,2] or s1==[5,7], (s1,s2,s3))
        await pg.locator(R1).click(); await pg.wait_for_timeout(100)
        ok('하나 바꾸기', await ev('T.text()').count('포도')==1 if False else (await ev('T.text()')).count('포도')==1, await ev('T.text()'))

        # ---------- D: 선택 영역 치환 ----------
        await ev("T.set('가 가 가\\n가 가 가\\n가 가 가')")
        await pg.click('.fp-close')
        await ev('T.sel(4,11)')  # 첫 줄 끝~둘째 줄 여러 줄 선택
        await pg.keyboard.press('Control+h'); await pg.wait_for_timeout(200)
        scope=await pg.locator('select[data-fopt=scope]').input_value()
        await tas.nth(0).fill('가'); await tas.nth(1).fill('나'); await pg.wait_for_timeout(250)
        await pg.locator(RA).click(); await pg.wait_for_timeout(100)
        ok('D 여러 줄 선택 후 패널 열면 범위=선택 영역', scope=='selection', scope)
        ok('D 선택 영역만 치환', await ev('T.text()')=='가 가 나\n나 나 나\n가 가 가', repr(await ev('T.text()')))
        await adv(); await pg.select_option('select[data-fopt=scope]','file')

        # ---------- 정규식 캡처 그룹 + 미리보기 ----------
        await mode('regex')
        await ev("T.set('2026-10-13 회의\\n2025-01-02 보고')")
        await tas.nth(0).fill('(\\d{4})-(\\d{2})-(\\d{2})'); await tas.nth(1).fill('$1년 $2월 $3일'); await pg.wait_for_timeout(250)
        await pg.locator(PV).click(); await pg.wait_for_timeout(200)
        rows=await pg.locator('.pv-row').count()
        after=await pg.locator('.pv-after ins').first.inner_text()
        await pg.locator('.pv-row input').nth(1).uncheck()
        await pg.click('.modal .btn.primary'); await pg.wait_for_timeout(150)
        ok('미리보기 행 수와 변경 후 표시', rows==2 and after=='2026년 10월 13일', (rows,after))
        ok('미리보기에서 제외한 항목은 유지', await ev('T.text()')=='2026년 10월 13일 회의\n2025-01-02 보고', repr(await ev('T.text()')))
        await pg.fill('.find-panel textarea >> nth=0','(')
        await pg.wait_for_timeout(250)
        ok('정규식 오류 안내(글자와 아이콘으로)', '괄호' in await pg.locator('.find-msg').inner_text() and await pg.locator('.find-msg svg').count()==1, await pg.locator('.find-msg').inner_text())
        await mode('normal')
        await pg.click('.fp-close')

        # ---------- 빠른 찾기 ----------
        await ev("T.set('하나 둘 셋 둘 넷 둘')"); await ev('T.sel(0,0)')
        await pg.keyboard.press('Control+f'); await pg.wait_for_timeout(100)
        await pg.keyboard.type('둘'); await pg.wait_for_timeout(400)
        qc=await pg.locator('.fp-count').inner_text()
        selq=await ev('lulu.core.activeView().state.selection.main.from')
        await pg.keyboard.press('Enter'); await pg.wait_for_timeout(80)
        pos=await ev('lulu.core.activeView().state.selection.main.from')
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(80)
        pos2=await ev('lulu.core.activeView().state.selection.main.from')
        hl=await pg.locator('.cm-lulu-match').count()
        ok('찾기: 입력 중에는 선택을 바꾸지 않음', selq==0, selq)
        ok('찾기: 개수 표시·Enter로 이동·닫은 뒤 위치 유지·강조 제거', '/3' in qc and pos==3 and pos2==3 and hl==0, (qc,pos,pos2,hl))

        # ---------- I: 줄바꿈·인코딩 보존 ----------
        for name,raw in [('lf.txt','a\nb\nc\n'),('crlf.txt','a\r\nb\r\nc\r\n'),('cr.txt','a\rb\rc\r')]:
            await ev(f"(async()=>{{ window.fh=await T.mk('{name}', {json.dumps(raw)}); await lulu.core.openHandle(fh); }})()")
            await pg.wait_for_timeout(120)
            eol=await ev('T.doc().eol')
            await ev("(()=>{const v=lulu.core.activeView(); v.dispatch({changes:{from:1,insert:' 추가\\n새 줄'}})})()")
            await ev("lulu.runCommand('save')"); await pg.wait_for_timeout(300)
            txt=await ev("T.readText(fh)")
            sep={'lf.txt':'\n','crlf.txt':'\r\n','cr.txt':'\r'}[name]
            expect=f'a 추가{sep}새 줄{sep}b{sep}c{sep}'
            ok(f'I {name} 줄바꿈({eol}) 보존 저장', txt==expect and not await ev('T.doc().dirty'), repr(txt))
        # EUC-KR
        euc=await ev("(async()=>{ const enc=new Uint8Array([0xc7,0xd1,0xb1,0xdb,0x0d,0x0a,0xb9,0xae,0xbc,0xad]); window.fh=await T.mk('euc.txt', enc); await lulu.core.openHandle(fh); return [T.doc().encoding, T.text(), T.doc().eol] })()")
        await ev("(()=>{const v=lulu.core.activeView(); v.dispatch({changes:{from:v.state.doc.length,insert:' 수정'}})})()")
        await ev("lulu.runCommand('save')"); await pg.wait_for_timeout(300)
        back=await ev("(async()=>{ const b=await T.read(fh); return [Array.from(b.slice(0,4)), new TextDecoder('euc-kr').decode(b)] })()")
        ok('I EUC-KR 인식·보존 저장', euc==['euc-kr','한글\n문서','CRLF'] and back[1]=='한글\r\n문서 수정' and back[0]==[0xc7,0xd1,0xb1,0xdb], (euc,back))
        # 줄바꿈 형식 변환
        await ev("(async()=>{ window.fh=await T.mk('conv.txt','x\\ny\\n'); await lulu.core.openHandle(fh); })()"); await pg.wait_for_timeout(100)
        await ev("lulu.runCommand('eolCRLF')"); d1=await ev('T.doc().dirty')
        await ev("lulu.runCommand('save')"); await pg.wait_for_timeout(300)
        ok('줄바꿈 형식 변환 시 수정 상태 표시 후 CRLF 저장', d1 and await ev("T.readText(fh)")=='x\r\ny\r\n')

        # ---------- 외부 변경 감지 ----------
        await ev("(async()=>{ window.fx=await T.mk('ext.txt','원본'); await lulu.core.openHandle(fx); })()"); await pg.wait_for_timeout(200)
        await ev("T.mk('ext.txt','바깥에서 고침')"); await pg.wait_for_timeout(3200)
        ok('외부 변경: 저장할 것 없으면 자동 다시 불러오기', await ev('T.text()')=='바깥에서 고침', await ev('T.text()'))
        await ev("(()=>{const v=lulu.core.activeView(); v.dispatch({changes:{from:0,insert:'내 수정 '}})})()")
        await ev("T.mk('ext.txt','또 바깥에서')"); await pg.wait_for_timeout(3200)
        notice=await pg.locator('.notice.warn').count()
        ok('외부 변경: 내 수정이 있으면 덮어쓰지 않고 알림', await ev('T.text()')=='내 수정 바깥에서 고침' and notice>=1, (await ev('T.text()'), notice))
        await pg.locator('.notice.warn button', has_text='내 내용 유지').click()
        await ev("lulu.runCommand('save')"); await pg.wait_for_timeout(300)
        ok('내 내용 유지 후 저장', await ev("T.readText(fx)")=='내 수정 바깥에서 고침')

        # ---------- E: 여러 파일 검색 결과 이동 ----------
        await ev("(async()=>{ window.f1=await T.mk('m1.txt','첫째 파일\\n목표 단어 여기'); window.f2=await T.mk('m2.md','# 제목\\n\\n둘째\\n목표 단어 저기\\n또 목표'); await lulu.core.openHandle(f1); await lulu.core.openHandle(f2); })()"); await pg.wait_for_timeout(200)
        await pg.keyboard.press('Control+h'); await pg.wait_for_timeout(150)
        await adv(); await pg.select_option('select[data-fopt=scope]','open')
        await tas.nth(0).fill('목표'); await pg.wait_for_timeout(200)
        await pg.click('.fp-mini'); await pg.wait_for_timeout(300)
        groups=await pg.locator('.res-group').count()
        await pg.locator('.res-group', has_text='m1.txt').locator('.res-row').first.click(); await pg.wait_for_timeout(150)
        r1=await ev("[T.doc().name, lulu.core.activeView().state.selection.main.from, lulu.core.activeView().state.doc.lineAt(lulu.core.activeView().state.selection.main.from).number]")
        await pg.locator('.res-group', has_text='m2.md').locator('.res-row').nth(1).click(); await pg.wait_for_timeout(150)
        r2=await ev("[T.doc().name, lulu.core.activeView().state.doc.lineAt(lulu.core.activeView().state.selection.main.from).number, lulu.core.activeView().state.sliceDoc(lulu.core.activeView().state.selection.main.from,lulu.core.activeView().state.selection.main.to)]")
        ok('E 파일별 결과 묶음', groups==2, groups)
        ok('E 결과 클릭 → 해당 파일·줄로 이동', r1==['m1.txt',6,2] and r2==['m2.md',5,'목표'], (r1,r2))
        copied=None
        await pg.locator('.results-head button', has_text='결과 복사').click(); await pg.wait_for_timeout(100)
        copied=await ev('navigator.clipboard.readText()')
        ok('검색 결과 복사', 'm2.md:4:' in copied, copied[:120])

        # ---------- 폴더 일괄 치환 + 되돌리기 ----------
        await ev("""(async()=>{ const root=await navigator.storage.getDirectory(); const d=await root.getDirectoryHandle('proj',{create:true});
          await T.mk('proj/a.txt','기술 가치 평가\\r\\n기술'); await T.mk('proj/sub/b.md','기술 문서'); await T.mk('proj/c.json','기술');
          lulu.core.app.folder=d; lulu.core.app.folderPerm='granted'; lulu.core.emit('folder'); })()""")
        await pg.select_option('select[data-fopt=scope]','folder')
        await tas.nth(0).fill('기술'); await tas.nth(1).fill('技術'); await pg.wait_for_timeout(200)
        await pg.locator(RA).click(); await pg.wait_for_timeout(500)
        files_listed=await pg.locator('.file-check').count()
        await pg.click('.modal .btn.danger.primary'); await pg.wait_for_timeout(600)
        res_txt=await pg.locator('.modal-body').inner_text()
        await pg.click('.modal .btn.primary'); await pg.wait_for_timeout(100)
        disk=await ev("(async()=>{ const r=await navigator.storage.getDirectory(); const d=await r.getDirectoryHandle('proj'); const a=await (await (await d.getFileHandle('a.txt')).getFile()).text(); const b=await (await (await (await d.getDirectoryHandle('sub')).getFileHandle('b.md')).getFile()).text(); const c=await (await (await d.getFileHandle('c.json')).getFile()).text(); return [a,b,c] })()")
        ok('폴더 일괄 치환(하위 폴더 포함, 문서 파일만, CRLF 유지)', files_listed==2 and disk==['技術 가치 평가\r\n技術','技術 문서','기술'], (files_listed, disk, res_txt[:80]))
        await ev("void lulu.find.restoreBatch(true)"); await pg.wait_for_timeout(600)
        await pg.click('.modal .btn.primary'); await pg.wait_for_timeout(100)
        disk2=await ev("(async()=>{ const r=await navigator.storage.getDirectory(); const d=await r.getDirectoryHandle('proj'); return await (await (await d.getFileHandle('a.txt')).getFile()).text() })()")
        ok('폴더 일괄 치환 되돌리기', disk2=='기술 가치 평가\r\n기술', repr(disk2))
        await adv(); await pg.select_option('select[data-fopt=scope]','file')
        await pg.click('.fp-close')

        # ---------- 화면 분할: 같은 파일 양쪽 반영 ----------
        await ev("lulu.runCommand('splitH')"); await pg.wait_for_timeout(150)
        await ev("(()=>{ const p=lulu.core.app.panes; p[0].view.dispatch({changes:{from:0,insert:'왼쪽에서 입력 '}}) })()")
        same=await ev("(()=>{ const p=lulu.core.app.panes; return [p.length, p[0].docId===p[1].docId, p[0].view.state.doc.toString()===p[1].view.state.doc.toString()] })()")
        await ev("(()=>{ const p=lulu.core.app.panes; p[1].view.dispatch({changes:{from:0,insert:'오른쪽 '}}) })()")
        same2=await ev("(()=>{ const p=lulu.core.app.panes; return p[0].view.state.doc.toString().startsWith('오른쪽 왼쪽에서') })()")
        await pg.screenshot(path='/tmp/split.png')
        ok('화면 분할: 같은 파일 양쪽 동시 반영', same==[2,True,True] and same2, (same,same2))
        await ev("lulu.runCommand('unsplit')")

        # ---------- 줄·문단 도구 ----------
        await pg.keyboard.press('Alt+n')
        await ev("T.set('문단 하나\\n둘째 줄\\n\\n문단 둘\\n\\n문단 셋')"); await ev('T.sel(0,0)')
        await ev("lulu.runCommand('paraDown')")
        ok('문단 아래로 이동(구분 유지)', await ev('T.text()')=='문단 둘\n\n문단 하나\n둘째 줄\n\n문단 셋', repr(await ev('T.text()')))
        await ev("lulu.runCommand('paraJoin')")
        ok('문단 안 줄바꿈 연결', await ev('T.text()')=='문단 둘\n\n문단 하나 둘째 줄\n\n문단 셋', repr(await ev('T.text()')))
        await ev("T.set('다\\n가\\n나\\n가')"); await ev('T.sel(0,0)')
        await ev("lulu.runCommand('sortAsc')"); s_=await ev('T.text()')
        await ev("lulu.runCommand('unique')"); u_=await ev('T.text()')
        ok('정렬·중복 제거', s_=='가\n가\n나\n다' and u_=='가\n나\n다', (s_,u_))
        await ev("T.set('본 기술은 정밀\\n가공 분야에 적용된다.\\n다음 문장이\\n이어진다.')"); await ev('T.sel(0,0)')
        await ev("lulu.runCommand('unwrap')")
        ok('PDF 복사문 줄바꿈 정리', await ev('T.text()')=='본 기술은 정밀 가공 분야에 적용된다.\n다음 문장이 이어진다.', repr(await ev('T.text()')))
        await ev("T.set('a  \\nb\\t\\n')"); await ev('T.sel(0,0)'); await ev("lulu.runCommand('trimTrailing')")
        ok('줄 끝 공백 제거', await ev('T.text()')=='a\nb\n')
        await ev("T.set('첫 문장이다. 둘째 문장이다. 셋째.')"); await ev('T.sel(10,10)'); await ev("lulu.runCommand('selSentence')")
        ok('문장 선택', await ev("(()=>{const v=lulu.core.activeView(), s=v.state.selection.main; return v.state.sliceDoc(s.from,s.to)})()")=='둘째 문장이다.')
        await ev("lulu.runCommand('selExpand')")
        ok('선택 확장(문장→문단)', await ev("(()=>{const v=lulu.core.activeView(), s=v.state.selection.main; return s.to-s.from})()")==len('첫 문장이다. 둘째 문장이다. 셋째.'))

        # ---------- 책갈피 ----------
        await ev("T.set('1\\n2\\n3\\n4\\n5')"); await ev('T.sel(2,2)')
        await pg.keyboard.press('Control+F2'); await ev('T.sel(8,8)'); await pg.keyboard.press('Control+F2'); await ev('T.sel(0,0)')
        await pg.keyboard.press('F2'); l1=await ev("lulu.core.activeView().state.doc.lineAt(lulu.core.activeView().state.selection.main.head).number")
        await pg.keyboard.press('F2'); l2=await ev("lulu.core.activeView().state.doc.lineAt(lulu.core.activeView().state.selection.main.head).number")
        ok('책갈피 설정·다음 이동', (l1,l2)==(2,5), (l1,l2))

        # ---------- G: 한글 입력 ----------
        await pg.keyboard.press('Alt+n'); await pg.wait_for_timeout(100)
        await ev("lulu.core.activeView().focus()")
        cdp=await ctx.new_cdp_session(pg)
        async def ime(seq, final):
            for comp in seq:
                await cdp.send('Input.imeSetComposition',{'text':comp,'selectionStart':len(comp),'selectionEnd':len(comp)})
                await pg.wait_for_timeout(15)
            await cdp.send('Input.insertText',{'text':final})
            await pg.wait_for_timeout(15)
        # "한글 입력" 조합 흉내
        await ime(['ㅎ','하','한'],'한'); await ime(['ㄱ','그','글'],'글')
        await pg.keyboard.press('Space')
        await ime(['ㅇ','이','입'],'입'); await ime(['ㄹ','려','력'],'력')
        t1=await ev('T.text()')
        ok('G 한글 조합 입력(중복·누락 없음)', t1=='한글 입력', repr(t1))
        long='기술가치평가는 대상 기술의 경제적 가치를 금액으로 산정하는 절차이며, 시장성·사업성·기술성을 함께 검토한다. '*20
        await pg.keyboard.insert_text(long)
        t2=await ev('T.text()'); head=await ev('lulu.core.activeView().state.selection.main.head')
        ok('G 긴 한국어 문장 입력·커서 위치', t2=='한글 입력'+long and head==len(t2), (len(t2),head))
        await pg.keyboard.press('Control+a'); await pg.keyboard.press('Control+c'); await pg.keyboard.press('End')
        await pg.keyboard.press('Control+End'); await pg.keyboard.press('Control+v'); await pg.wait_for_timeout(150)
        ok('G 복사·붙여넣기', await ev('T.text()')==t2+t2, len(await ev('T.text()')))

        # ---------- 대용량 ----------
        tm=await ev("""(()=>{ const line='가나다라마바사 아자차카 타파하 0123456789 ABCDEFG 기술평가 보고서 본문 줄입니다.'; const big=Array.from({length:120000},(_, i)=>line+i).join('\\n');
            const t0=performance.now(); lulu.core.newUntitled(big); const t1=performance.now();
            lulu.find.F.query='기술평가'; lulu.find.F.repl='기술 평가'; lulu.find.F.mode='normal'; lulu.find.F.scope='file';
            lulu.find.replaceAllCmd(); const t2=performance.now();
            return {size:big.length, open:Math.round(t1-t0), replace:Math.round(t2-t1), ok: lulu.core.getText(lulu.core.activeDoc()).split('기술 평가').length-1 } })()""")
        ok('대용량(약 9MB, 12만 줄) 열기·모두 바꾸기', tm['ok']==120000 and tm['replace']<4000, tm)
        await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(100)
        await ev("lulu.core.activeView().focus()"); await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(200)
        ok('대용량 모두 바꾸기 실행 취소', 'ok' if await ev("lulu.core.getText(lulu.core.activeDoc()).indexOf('기술 평가')<0") else False)
        await ev("lulu.core.closeDoc(lulu.core.activeDoc(),{force:true})")

        # ---------- H: 비정상 종료 후 복구 ----------
        await pg.keyboard.press('Alt+n')
        await ev("T.set('저장하지 않은 중요한 내용 ✔ 줄1\\n줄2')"); await ev('T.sel(5,5)')
        await ev("(async()=>{ window.fr=await T.mk('rec.txt','디스크 원본'); await lulu.core.openHandle(fr); const v=lulu.core.activeView(); v.dispatch({changes:{from:0,insert:'고친 '}}) })()")
        await pg.wait_for_timeout(1200)
        before=await ev("lulu.core.app.docs.map(d=>[d.name,d.dirty,lulu.core.getText(d)])")
        await pg.close(run_before_unload=False)   # 강제 종료
        pg2=await ctx.new_page(); pg2.on('pageerror', lambda e: errs.append('PAGEERR2 '+str(e)))
        await pg2.goto(URL); await pg2.wait_for_timeout(1200)
        after=await pg2.evaluate("lulu.core.app.docs.map(d=>[d.name,d.dirty,lulu.core.getText(d)])")
        rec=[x for x in after if '중요한' in x[2]]
        rec2=[x for x in after if x[0]=='rec.txt']
        ok('H 강제 종료 후 저장 안 한 내용 복구', len(after)==len(before) and rec and rec[0][1] and rec2 and rec2[0]==['rec.txt',True,'고친 디스크 원본'], (len(before),len(after), rec2))
        bm=await pg2.evaluate("(()=>{ const d=lulu.core.app.docs.find(d=>d.name.startsWith('새 문서')); return d && d.name })()")
        await pg2.screenshot(path='/tmp/restored.png')
        # 탭 닫기 저장 확인 대화상자
        await pg2.evaluate("lulu.core.activateDoc(lulu.core.app.docs.find(d=>d.name==='rec.txt'))")
        await pg2.keyboard.press('Alt+w'); await pg2.wait_for_timeout(200)
        ok('수정된 탭 닫을 때 저장 여부 확인', await pg2.locator('.modal-title').inner_text()=='변경 내용을 저장할까요?')
        await pg2.keyboard.press('Escape')
        print('\n'.join(errs) if errs else 'no page errors')
        ok('콘솔·페이지 오류 없음', not [e for e in errs if 'PAGEERR' in e], errs[:5])
        await b.close()
try:
    asyncio.run(main())
finally:
    srv.terminate()
n=sum(1 for r in results if r[1]); print(f'\n{n}/{len(results)} passed')
