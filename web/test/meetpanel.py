# 회의록 창(오른쪽): 회의 정보 고치기 · 빠른 입력 · 안건 · 할 일 담당/기한/완료 · 답변 · 종류 바꾸기 · 지우기 · 글과 양방향
import asyncio, subprocess, time, os
from playwright.async_api import async_playwright
PORT=8795; DIST=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','dist')
srv=subprocess.Popen(['python3','-m','http.server',str(PORT),'--bind','127.0.0.1'],cwd=DIST,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(.5)
res=[]
def ok(n,c,i=''): c=bool(c); res.append(c); print(('PASS ' if c else 'FAIL ')+n+('' if c else ' — '+repr(i)[:500]), flush=True)
SHOT=os.environ.get('SHOT','/tmp')
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(); ctx=await b.new_context(viewport={'width':1440,'height':900}, device_scale_factor=2); ctx.set_default_timeout(6000)
        pg=await ctx.new_page(); errs=[]; pg.on('pageerror',lambda e: errs.append(str(e))); ev=pg.evaluate
        await pg.goto(f'http://localhost:{PORT}/index.html'); await pg.wait_for_timeout(600)
        T="lulu.core.getText(lulu.core.activeDoc())"
        ok('처음엔 회의록 창이 닫혀 있음', await ev("document.querySelector('.meet-panel').hidden"))
        await pg.keyboard.press('Control+Alt+k'); await pg.wait_for_timeout(400)
        ok('Ctrl+Alt+K로 열림, 열린 문서가 없으면 안내와 ‘새 회의록 만들기’', await ev("!document.querySelector('.meet-panel').hidden") and await pg.locator('.mp-empty .btn').inner_text()=='새 회의록 만들기')
        await pg.locator('.mp-empty .btn').click(); await pg.wait_for_timeout(400)
        await pg.locator('.mt-form input[type=text]').first.fill('주간 업무 회의')
        await pg.locator('.mt-form input[type=time]').first.fill('14:00')
        await pg.locator('.mt-form input[placeholder^="예: 본관"]').fill('본관 3층 회의실')
        await pg.locator('.mt-form input[placeholder^="쉼표"]').fill('김민준, 이서연')
        await pg.locator('.mt-form textarea').fill('예산 검토\n일정 조정')
        await pg.locator('.modal .btn.primary').click(); await pg.wait_for_timeout(700)
        hero=await ev("({t:document.querySelector('.mp-title').value, place:document.querySelector('[data-key=place]').value, chips:[...document.querySelectorAll('.mp-chip')].map(c=>c.firstChild.textContent), ag:[...document.querySelectorAll('.mp-ag-title')].map(a=>a.value||a.textContent), stat:[...document.querySelectorAll('.mp-stat b')].map(x=>x.textContent)})")
        ok('새 회의록을 만들면 창에 회의 정보·참석자·안건 카드가 뜸', hero=={'t':'주간 업무 회의','place':'본관 3층 회의실','chips':['김민준','이서연'],'ag':['예산 검토','일정 조정'],'stat':['2','0','0','0']}, hero)
        # 회의 정보 고치기
        await pg.locator('.mp-title').fill('예산 회의'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(350)
        t=await ev(T); ok('회의명 고치면 글의 제목·표가 같이 바뀜', t.startswith('# 회의록 — 예산 회의\n') and '| 회의명 | 예산 회의 |' in t, t[:120])
        await pg.locator('[data-key=person]').fill('박지호'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(350)
        t=await ev(T); ok('참석자 더하기(인원 수 자동)', '| 참석자 | 김민준, 이서연, 박지호 (3명) |' in t, [l for l in t.split('\n') if '참석자' in l])
        ok('더한 뒤에도 이름 칸에 그대로 커서가 있음(이어서 적기)', await ev("document.activeElement?.dataset?.key")=='person')
        await pg.locator('.mp-chip', has_text='이서연').locator('button').click(); await pg.wait_for_timeout(350)
        t=await ev(T); ok('참석자 빼기', '| 참석자 | 김민준, 박지호 (2명) |' in t)
        await ev("lulu.runCommand('undo')"); await pg.wait_for_timeout(350)
        ok('Ctrl+Z로 되돌리면 창도 따라옴', await pg.locator('.mp-chip').count()==3)
        await pg.locator('[data-key=end]').fill('15:30'); await pg.locator('[data-key=end]').blur(); await pg.wait_for_timeout(350)
        t=await ev(T); ok('끝 시각 넣기', '14:00~15:30 |' in t, [l for l in t.split('\n') if '일시' in l])
        # 빠른 입력
        cap=pg.locator('.mp-cap-in')
        await pg.locator('.mp-capture .mp-sel').first.select_option('0')
        await cap.click(); await cap.type('내년 예산안 초안 공유'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(350)
        ok('입력 뒤 칸이 비고 커서가 그대로 남음', await ev("document.activeElement?.dataset?.key")=='cap' and await cap.input_value()=='')
        await pg.locator('.mp-kind', has_text='질문').click(); await cap.type('장비비는 얼마까지 가능한가?'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300)
        await pg.keyboard.press('Alt+ArrowDown'); await pg.wait_for_timeout(200); await pg.locator('.mp-cap-in').type('장비비 3억 원으로 확정'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(300)
        await pg.locator('.mp-kind', has_text='할 일').click(); await pg.wait_for_timeout(150)
        await pg.locator('[data-key=capwho]').select_option('이서연'); await pg.locator('[data-key=capdue]').fill('12/20')
        await pg.locator('.mp-cap-in').type('견적서 받기'); await pg.locator('.mp-send').click(); await pg.wait_for_timeout(400)
        t=await ev(T); sec=t[t.index('### ① 예산 검토'):t.index('### ② 일정 조정')]
        print('  첫 안건 칸:\n'+sec)
        ok('종류별로 고른 안건 칸에 기호와 함께 차례로 들어감', sec.strip().split('\n')[2:]==['□ [메모] 내년 예산안 초안 공유','□ [질문] 장비비는 얼마까지 가능한가?','□ [결정] 장비비 3억 원으로 확정','□ [할 일] 견적서 받기  (담당: 이서연, 기한: 12/20)'], sec)
        st=await ev("[...document.querySelectorAll('.mp-stat')].map(x=>x.textContent)")
        ok('숫자 칸: 결정 1 · 할 일 0/1 · 답변 대기 1', st==['2안건','1결정','0/1할 일','1답변 대기'], st)
        # 답변
        await pg.locator('.mp-item.k-q .mp-ans-in').first.fill('3억 원 안쪽'); await pg.locator('.mp-item.k-q .mp-ans-in').first.press('Enter'); await pg.wait_for_timeout(400)
        t=await ev(T); ok('질문 아래 답변 달기(답변 대기 0)', '□ [질문] 장비비는 얼마까지 가능한가?\n  ○ [답변] 3억 원 안쪽\n' in t and '질문 1' in await pg.locator('.mp-stat').nth(3).inner_text(), t[t.index('[질문]'):t.index('[질문]')+80])
        # 할 일: 완료·담당·기한
        row=pg.locator('.mp-item.k-t')
        await row.locator('select.mp-pill').select_option('박지호'); await pg.wait_for_timeout(300)
        await pg.locator('.mp-item.k-t .mp-duein').fill('12/22'); await pg.locator('.mp-item.k-t .mp-duein').press('Enter'); await pg.wait_for_timeout(300)
        await pg.locator('.mp-item.k-t .mp-check').check(); await pg.wait_for_timeout(350)
        t=await ev(T); ok('할 일의 담당·기한·완료를 카드에서 바꿈', '□ [완료] 견적서 받기  (담당: 박지호, 기한: 12/22)' in t and '1/1' in await pg.locator('.mp-stat').nth(2).inner_text(), [l for l in t.split('\n') if '견적서' in l])
        # 글 고치기(두 번 누르기) · 종류 바꾸기 · 지우기
        await pg.locator('.mp-item.k-d .mp-text').dblclick(); await pg.wait_for_timeout(250)
        await pg.locator('.mp-edit').fill('장비비 2억 5천만 원으로 확정'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(350)
        t=await ev(T); ok('두 번 눌러 글 고치기', '□ [결정] 장비비 2억 5천만 원으로 확정' in t)
        await pg.locator('.mp-item.k-m .mp-tagbtn').click(); await pg.wait_for_timeout(200)
        await pg.locator('.mp-menu button', has_text='결정').click(); await pg.wait_for_timeout(350)
        t=await ev(T); ok('종류 바꾸기(메모→결정)', '□ [결정] 내년 예산안 초안 공유' in t)
        await pg.screenshot(path=SHOT+'/meetpanel_1.png')
        # 안건 더하기·이름 바꾸기
        await pg.locator('.mp-ag-add').fill('인사 안내'); await pg.locator('.mp-ag-add').press('Enter'); await pg.wait_for_timeout(400)
        t=await ev(T); ok('안건 더하면 안건 목록과 논의 칸이 함께 생김', '③ 인사 안내' in t and '### ③ 인사 안내' in t and await pg.locator('.mp-agenda').count()==3, t[t.index('## 1. 안건'):t.index('## 2.')])
        a=pg.locator('[data-key=ag1]'); await a.fill('일정·워크숍'); await a.press('Enter'); await pg.wait_for_timeout(350)
        t=await ev(T); ok('안건 이름 바꾸면 논의 칸 제목도', '② 일정·워크숍' in t and '### ② 일정·워크숍' in t)
        # 글 → 창
        await ev("(()=>{const v=lulu.core.activeView(); const t=v.state.doc.toString(); const i=t.indexOf('### ③ 인사 안내'); const l=v.state.doc.lineAt(i); const at=v.state.doc.line(l.number+2).to; v.dispatch({changes:{from:at,insert:'[메모] 글에서 직접 적은 메모'}}); v.focus(); return 1})()")
        await pg.wait_for_timeout(500)
        ok('글에서 직접 적은 것도 창에 바로 나타남', await pg.locator('.mp-agenda').nth(2).locator('.mp-text').inner_text()=='글에서 직접 적은 메모')
        # 줄로 가기
        await pg.locator('.mp-item.k-t .mp-text').click(); await pg.wait_for_timeout(250)
        ln=await ev("(()=>{const v=lulu.core.activeView(); return v.state.doc.lineAt(v.state.selection.main.head).text})()")
        ok('카드를 누르면 글의 그 줄로 감', '견적서 받기' in ln, ln)
        # 지우기
        n0=await pg.locator('.mp-item').count()
        await pg.locator('.mp-item.k-q').hover(); await pg.locator('.mp-item.k-q .mp-tools button').nth(1).click(); await pg.wait_for_timeout(350)
        t=await ev(T); ok('질문을 지우면 딸린 답변도 함께, Ctrl+Z 안내', '[질문]' not in t and '[답변]' not in t and await pg.locator('.mp-item').count()==n0-1 and 'Ctrl+Z' in await pg.locator('.toast').last.inner_text())
        await pg.locator('.mp-seg button', has_text='안건별').focus(); await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(350)
        ok('창 안에서 Ctrl+Z를 눌러도 되돌려짐', await pg.locator('.mp-item.k-q').count()==1)
        # 종류별 보기
        await pg.locator('.mp-seg button', has_text='종류별').click(); await pg.wait_for_timeout(250)
        g=await ev("[...document.querySelectorAll('.mp-group')].map(g=>g.querySelector('.mp-ag-title').textContent+':'+g.querySelectorAll('.mp-item').length)")
        ok('종류별 보기', g==['결정한 것:2','할 일:1','질문과 답변:1','메모:1'], g)
        await pg.screenshot(path=SHOT+'/meetpanel_2.png')
        # 회의 끝내기
        await pg.locator('.mp-foot .btn', has_text='정리 칸에 반영').click(); await pg.wait_for_timeout(400)
        t=await ev(T); ok('정리 칸에 반영', '## 3. 결정 사항\n\n① 내년 예산안 초안 공유\n② 장비비 2억 5천만 원으로 확정' in t, t[t.index('## 3.'):t.index('## 3.')+160])
        ok('정리 칸에 들어간 줄은 창에서 두 번 세지 않음', await pg.locator('.mp-stat').nth(1).inner_text()=='2\n결정')
        # 다시 열어도 유지, 닫기
        await pg.reload(); await pg.wait_for_timeout(1200)
        ok('다시 열어도 창이 열려 있고 내용 유지', await ev("!document.querySelector('.meet-panel').hidden") and await pg.locator('.mp-title').input_value()=='예산 회의')
        await pg.locator('.mp-x').click(); await pg.wait_for_timeout(250)
        ok('닫기', await ev("document.querySelector('.meet-panel').hidden && document.querySelector('.meet-panel + *') === null"))
        # 회의록이 아닌 문서
        await ev("lulu.core.newUntitled('그냥 메모장','메모.txt')"); await pg.keyboard.press('Control+Alt+j'); await pg.wait_for_timeout(700)
        ok('Ctrl+Alt+J: 창이 열리고 입력 칸에 커서', await ev("document.activeElement?.dataset?.key")=='cap' and '회의록이 아닙니다' in await pg.locator('.mp-empty').inner_text())
        await pg.keyboard.type('전화 메모'); await pg.keyboard.press('Enter'); await pg.wait_for_timeout(350)
        t=await ev(T); ok('회의록이 아닌 문서에는 끝에 표시와 함께 들어감', t.startswith('그냥 메모장\n') and t.rstrip().endswith('[메모] 전화 메모'), t)
        # 좁은 화면
        await pg.set_viewport_size({'width':820,'height':800}); await pg.wait_for_timeout(300)
        r=await ev("(()=>{const r=document.querySelector('.meet-panel').getBoundingClientRect(); return [getComputedStyle(document.querySelector('.meet-panel')).position, Math.round(r.right), document.documentElement.scrollWidth<=820]})()")
        ok('좁은 화면에서는 위에 겹쳐 뜨고 가로로 넘치지 않음', r==['fixed',820,True], r)
        print(errs or 'no page errors'); ok('페이지 오류 없음', not errs, errs)
        await b.close()
try: asyncio.run(main())
finally: srv.terminate()
print(f'{sum(res)}/{len(res)} passed')
