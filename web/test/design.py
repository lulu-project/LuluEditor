import asyncio, subprocess, time, json
from playwright.async_api import async_playwright
PORT=8768
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd='/home/claude/lulu/dist',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
URL=f'http://localhost:{PORT}/index.html'
res=[]
def ok(n,c,i=''): res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+str(i)), flush=True)
DOC=open('/tmp/doc.md').read()
AUDIT='''(()=>{
 const rgb=s=>{const m=s.match(/[\\d.]+/g); return m?m.slice(0,3).map(Number):[0,0,0]};
 const lum=c=>c.map(v=>{v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4)}).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
 const cr=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
 const bgOf=el=>{while(el){const c=getComputedStyle(el).backgroundColor; const m=c.match(/rgba\\([^)]*,\\s*([\\d.]+)\\)/); if(c&&c!=='transparent'&&!(m&&+m[1]<0.5)) return rgb(c); el=el.parentElement} return [255,255,255]};
 const out=[];
 const chk=(sel,need,label)=>{const el=document.querySelector(sel); if(!el) return; const r=cr(rgb(getComputedStyle(el).color),bgOf(el)); out.push([label,+r.toFixed(2),need,r>=need-0.01])};
 chk('.menu-btn',4.5,'메뉴'); chk('.tool',4.5,'도구 단추'); chk('.tab:not(.active) .tab-name',4.5,'비활성 탭'); chk('.tab.active .tab-name',4.5,'활성 탭');
 chk('.st-item',4.5,'상태 표시줄'); chk('.cm-line',4.5,'본문'); chk('.cm-gutterElement:not(:first-child)',3,'줄 번호'); chk('.theme-btn',4.5,'테마 단추');
 chk('.fp-count',4.5,'찾기 개수'); chk('.tog',4.5,'찾기 옵션');
 return out })()'''
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); ctx=await b.new_context(viewport={'width':1440,'height':900}); ctx.set_default_timeout(4000)
        pg=await ctx.new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e)))
        ev=pg.evaluate
        await pg.goto(URL); await pg.wait_for_timeout(500)
        # 1 초기 기본값
        d=await ev("(()=>{const s=lulu.settings, cs=getComputedStyle(document.documentElement); const hh=sel=>Math.round(document.querySelector(sel).getBoundingClientRect().height); return {theme:document.documentElement.dataset.themeId, bg:cs.getPropertyValue('--bg').trim(), density:s.density, fs:s.fontSize, lh:s.lineHeight, width:s.widthMode, ln:s.lineNumbers, al:s.activeLine, wrap:s.wrap, ws:s.showWhitespace, side:s.sidebar, status:s.statusBar, tab:hh('.tabbar'), tool:hh('.toolbar'), st:hh('.statusbar'), sidebarVisible: !document.querySelector('.sidebar').hidden}})()")
        ok('기본값: Pure White·보통 밀도·16px·행간 1.6·표준 너비·사이드바 닫힘', d['theme']=='pure-white' and d['bg']=='#FFFFFF' and d['density']=='comfortable' and d['fs']==16 and d['lh']==1.6 and d['width']=='standard' and d['ln'] and d['al'] and d['wrap'] and not d['ws'] and not d['side'] and not d['sidebarVisible'] and d['status'], d)
        ok('높이(디자인 1차): 탭 36·도구 막대 48·상태 표시줄 28', d['tab']==36 and d['tool']==48 and d['st']==28, d)
        await ev("(t)=>{ lulu.core.newUntitled(t,'보고서.md'); lulu.core.newUntitled('둘째 문서','회의록.txt'); lulu.core.activateDoc(lulu.core.app.docs[0]); lulu.core.app.docs[0].isMd=true; lulu.core.reconfigureAll(); }", DOC)
        await pg.wait_for_timeout(200)
        await pg.keyboard.press('Control+f'); await pg.keyboard.type('가공'); await pg.wait_for_timeout(300)
        # 2 테마 10종 적용 + 실제 화면 대비 점검
        ids=await ev("lulu.find && Object.values(window.lulu).length && (await import('data:text/javascript,')) ? [] : []") if False else None
        themes=['pure-white','soft-ivory','nordic-blue','mint-breeze','rose-paper','slate-dark','midnight-navy','deep-forest','graphite','high-contrast']
        bad=[]
        for t in themes:
            await ev(f"window.__lulu_choose && window.__lulu_choose('{t}')")
            await pg.wait_for_timeout(320)
            r=await ev("(()=>{const cs=getComputedStyle(document.documentElement); return [document.documentElement.dataset.themeId, cs.getPropertyValue('--bg').trim(), getComputedStyle(document.querySelector('.cm-editor')).backgroundColor]})()")
            a=await ev(AUDIT)
            fails=[x for x in a if not x[3]]
            if r[0]!=t or fails: bad.append((t,r,fails))
            if t in ('pure-white','midnight-navy','high-contrast','soft-ivory'): await pg.screenshot(path=f'/tmp/th_{t}.png')
        ok('테마 10종 전환 + 실제 화면 글자 대비(WCAG AA)', not bad, bad)
        # 3 시스템 자동
        await ev("window.__lulu_choose('pure-white'); lulu.settings.themeMode='system'; lulu.settings.darkTheme='deep-forest'; window.__lulu_apply()")
        await pg.emulate_media(color_scheme='dark'); await pg.wait_for_timeout(150)
        t1=await ev("document.documentElement.dataset.themeId")
        await pg.emulate_media(color_scheme='light'); await pg.wait_for_timeout(150)
        t2=await ev("document.documentElement.dataset.themeId")
        ok('시스템 설정에 따라 라이트/다크 테마 자동 전환', t1=='deep-forest' and t2=='pure-white', (t1,t2))
        await ev("lulu.settings.themeMode='light'; window.__lulu_apply()")
        # 4 특수문자 삽입 + Tab 이동
        await pg.keyboard.press('Control+h'); await pg.wait_for_timeout(150)
        await ev("lulu.find.F.mode='normal'")
        await pg.locator('.find-panel textarea').nth(0).fill('')
        await pg.locator('.fp-special').first.click(); await pg.locator('.pop-menu .pop-item', has_text='Windows 줄바꿈').click(); await pg.wait_for_timeout(100)
        v=await pg.locator('.find-panel textarea').nth(0).input_value(); m=await ev('lulu.find.F.mode')
        ok('특수문자 삽입 도우미(\\r\\n) + 확장 문자 모드 자동 켬', v=='\\r\\n' and m=='extended', (v,m))
        await pg.locator('.find-panel textarea').nth(0).focus(); await pg.keyboard.press('Tab')
        f=await ev("document.activeElement === document.querySelectorAll('.find-panel textarea')[1]")
        await pg.keyboard.press('Shift+Tab'); f2=await ev("document.activeElement === document.querySelectorAll('.find-panel textarea')[0]")
        ok('찾기↔바꾸기 입력창 Tab 이동', f and f2)
        await pg.keyboard.press('Escape')
        # 5 찾기 열고 닫아도 커서·스크롤 유지
        await ev("(()=>{ const big=Array.from({length:600},(_, i)=>'줄 '+i).join('\\n')+'\\n목표어 여기'; lulu.core.newUntitled(big,'긴 문서.txt'); const v=lulu.core.activeView(); v.dispatch({selection:{anchor:3}}); v.scrollDOM.scrollTop=0; })()")
        await pg.wait_for_timeout(200)
        await pg.keyboard.press('Control+f'); await pg.keyboard.type('목표어'); await pg.wait_for_timeout(400)
        mid=await ev("lulu.core.activeView().scrollDOM.scrollTop")
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(150)
        after=await ev("[lulu.core.activeView().scrollDOM.scrollTop, lulu.core.activeView().state.selection.main.from, document.activeElement.closest('.cm-editor')!=null]")
        ok('찾기 입력 중 결과 위치로 스크롤, 닫으면 원래 커서·스크롤로 복귀', mid>1000 and after[0]<5 and after[1]==3 and after[2], (mid,after))
        # 6 편집 너비 한 번 클릭 전환
        await pg.locator('.st-btn', has_text='표준 편집').click(); await pg.wait_for_timeout(100)
        mw=await ev("getComputedStyle(document.querySelector('.cm-content')).maxWidth")
        ok('상태 표시줄 클릭 한 번으로 편집 너비 전환(표준→편안한 읽기: 한 줄 50자 폭 = 856px)', mw=='856px', mw)
        await ev("lulu.settings.widthMode='standard'; window.__lulu_apply()")
        # 7 설정 화면: 밀도·글자·테마 저장 후 다시 열어도 유지
        await ev("lulu.runCommand('prefs')"); await pg.wait_for_timeout(200)
        await pg.locator('.seg-btn', has_text='넉넉하게').click()
        await pg.locator('.theme-card', has_text='Midnight Navy').locator('.tc-main').click()
        await pg.locator('.theme-card', has_text='Soft Ivory').locator('.tc-star').click()
        await pg.locator('.set-nav-btn', has_text='편집').click(); await pg.wait_for_timeout(100)
        await pg.locator('.seg-btn', has_text='편안하게 1.65').click()
        await pg.screenshot(path='/tmp/set_edit.png')
        await pg.locator('.set-nav-btn', has_text='단축키').click(); await pg.wait_for_timeout(100)
        await pg.screenshot(path='/tmp/set_keys.png')
        # 8 단축키 바꾸기: 줄 번호로 이동 → Alt+G, 예약 키 거부
        row=pg.locator('.key-row', has_text='줄 번호로 이동')
        await row.locator('button', has_text='변경').click(); await pg.keyboard.press('Control+w'); await pg.wait_for_timeout(150)
        rej=await ev("!('gotoLine' in lulu.settings.keyOverrides)")
        await row.locator('button', has_text='변경').click(); await pg.keyboard.press('Alt+g'); await pg.wait_for_timeout(150)
        kv=await ev("lulu.settings.keyOverrides.gotoLine")
        await pg.locator('.modal.settings .modal-buttons .btn.primary').click(); await pg.wait_for_timeout(150)
        await ev("lulu.core.activeView().focus()"); await pg.keyboard.press('Alt+g'); await pg.wait_for_timeout(200)
        title=await pg.locator('.modal-title').inner_text() if await pg.locator('.modal-title').count() else ''
        await pg.keyboard.press('Escape')
        ok('단축키 사용자 지정(예약 키 거부, 새 키 동작)', rej and kv=='Alt-KeyG' and title=='줄 번호로 이동', (rej,kv,title))
        await pg.reload(); await pg.wait_for_timeout(700)
        s=await ev("[lulu.settings.density, document.documentElement.dataset.themeId, lulu.settings.lineHeight, lulu.settings.favThemes, Math.round(document.querySelector('.tabbar').getBoundingClientRect().height), lulu.settings.keyOverrides.gotoLine]")
        ok('설정이 다시 열어도 유지(밀도·테마·행간·즐겨찾는 테마·단축키)', s[0]=='spacious' and s[1]=='midnight-navy' and s[2]==1.65 and 'soft-ivory' in s[3] and s[4]>=41 and s[5]=='Alt-KeyG', s)
        await pg.screenshot(path='/tmp/after_reload.png')
        # 9 도구 막대 사용자 지정
        await ev("lulu.runCommand('prefs')"); await pg.wait_for_timeout(200)
        await pg.locator('.tool-edit-row', has_text='실행 취소').locator('input').uncheck()
        await pg.locator('.seg-btn', has_text='아이콘과 글자').click(); await pg.wait_for_timeout(150)
        tb=await ev("[!!document.querySelector('.toolbar [data-tool=undo]'), document.querySelectorAll('.toolbar .tool span').length >= document.querySelectorAll('.toolbar .tool').length]")
        await pg.locator('button', has_text='기본 배치 복원').click(); await pg.wait_for_timeout(100)
        tb2=await ev("!!document.querySelector('.toolbar [data-tool=undo]')")
        ok('도구 막대 단추 숨김·글자 표시·기본 배치 복원', tb==[False,True] and tb2, (tb,tb2))
        # 10 사용자 정의 테마: 복제 → 대비 미달 → 추천 색 → 저장
        await pg.locator('button', has_text='현재 테마 복제해서 만들기').click(); await pg.wait_for_timeout(250)
        hexin=pg.locator('.token-row[data-token=text] .hex'); await hexin.fill('#3A4152'); await pg.wait_for_timeout(150)
        fails1=await pg.locator('table.contrast tr.fail').count()
        await pg.screenshot(path='/tmp/theme_editor.png')
        while await pg.locator('table.contrast tr.fail').count():
            await pg.locator('table.contrast tr.fail button').first.click(); await pg.wait_for_timeout(80)
        fails2=await pg.locator('table.contrast tr.fail').count()
        await pg.locator('.token-row[data-token=accent] .hex').fill('#F0A050'); await pg.wait_for_timeout(100)
        live=await ev("getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()")
        await pg.locator('.modal.theme-dialog .btn.primary').click(); await pg.wait_for_timeout(300)
        cur=await ev("[document.documentElement.dataset.themeId.startsWith('custom-'), JSON.parse(localStorage.getItem('lulu.customThemes')).length]")
        ok('사용자 테마: 대비 경고→추천 색으로 해결→실시간 미리보기→저장·적용', fails1>0 and fails2==0 and live=='#F0A050' and cur==[True,1], (fails1,fails2,live,cur))
        await pg.locator('.modal.settings .modal-buttons .btn.primary').click()
        # 11 집중 모드: 찾기 사용 가능, Esc 순서
        await ev("window.__lulu_choose('pure-white')")
        await pg.keyboard.press('F9'); await pg.wait_for_timeout(150)
        await pg.keyboard.press('Control+f'); await pg.wait_for_timeout(150)
        vis=await ev("[getComputedStyle(document.querySelector('.menubar')).display, !document.querySelector('.find-panel').hidden]")
        await pg.screenshot(path='/tmp/focus.png')
        await pg.keyboard.press('Escape'); a1=await ev("[document.body.classList.contains('focus-mode'), document.querySelector('.find-panel').hidden]")
        await pg.keyboard.press('Escape'); a2=await ev("document.body.classList.contains('focus-mode')")
        ok('집중 모드: 메뉴 숨김·찾기 사용 가능·Esc는 찾기 먼저 닫고 다음에 복귀', vis==['none',True] and a1==[True,True] and a2==False, (vis,a1,a2))
        # 12 반응형
        await pg.set_viewport_size({'width':980,'height':760}); await pg.wait_for_timeout(200)
        await pg.screenshot(path='/tmp/narrow.png')
        lab=await ev("getComputedStyle(document.querySelector('.tool.with-text span') || document.body).display")
        ok('노트북 폭에서 도구 막대 글자 자동 정리', lab=='none', lab)
        print(errs or 'no page errors')
        ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
