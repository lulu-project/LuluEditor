// 회의록 구조 읽기·고치기 단위 시험 (node test/meetmodel.test.mjs)
import { parseMeeting, setInfo, setWhen, setPeople, addItem, addAnswer, editItem, removeItem, addAgenda, renameAgenda, applyChanges, parseWhen, formatWhen, parsePeople } from '../src/app/tools/meetmodel.js';
let ok = 0, bad = 0;
const chk = (c, m, info) => { c ? ok++ : bad++; console.log((c ? 'ok   ' : 'FAIL ') + m + (c ? '' : '\n     ' + JSON.stringify(info))); };
const ap = (t, r) => applyChanges(t, r.changes);
const T = `# 회의록 — 주간 업무 회의

| 항목 | 내용 |
|---|---|
| 회의명 | 주간 업무 회의 |
| 일시 | 2026.12.16.(수) 14:00~ |
| 장소 | 본관 3층 회의실 |
| 참석자 | 김민준, 이서연, 박지호 (3명) |
| 작성자 | 김민준 |

## 1. 안건

① 예산 검토
② 일정 조정

## 2. 논의 내용

### ① 예산 검토

□ 내년 예산안 초안 공유
□ [질문] 장비비는 얼마까지 가능한가?
  ○ [답변] 3억 원 안쪽
□ [결정] 장비비 3억 원으로 확정
□ [할 일] 견적서 받기  (담당: 이서연, 기한: 12/20)

### ② 일정 조정

□ [메모] 1월 둘째 주 워크숍
□ [질문] 장소는 어디로?
□ [완료] 회의실 예약  (담당: 박지호, 기한: )

## 3. 결정 사항

① [결정] 이건 정리 칸이라 세지 않음

## 4. 할 일

## 5. 질문·메모

## 6. 다음 회의

- 일시: 
- 장소: 
`;
let m = parseMeeting(T);
chk(m.isMeeting && m.title === '주간 업무 회의', '제목');
chk(m.when.date === '2026-12-16' && m.when.start === '14:00' && m.when.end === '', '일시 풀기', m.when);
chk(m.people.join('|') === '김민준|이서연|박지호' && m.info['장소'].value === '본관 3층 회의실', '참석자·장소');
chk(m.agendas.map(a => a.text).join('|') === '예산 검토|일정 조정' && m.sections.length === 2 && m.sections[1].agenda === 1, '안건 2개와 논의 칸 짝', m.sections);
chk(m.items.length === 6 && m.items.map(i => i.kind).join(',') === '질문,결정,할 일,메모,질문,할 일', '항목 6개(정리 칸의 것은 세지 않음, 답변은 질문에 붙음)', m.items.map(i => i.kind));
chk(m.items[0].answers.length === 1 && m.items[0].answers[0].text === '3억 원 안쪽' && m.items[0].section === 0, '질문에 답변 붙음');
chk(m.items[2].who === '이서연' && m.items[2].due === '12/20' && m.items[2].text === '견적서 받기' && !m.items[2].done, '할 일 담당·기한', m.items[2]);
chk(m.items[5].done && m.items[5].who === '박지호' && m.items[5].due === '', '완료 항목');
chk(JSON.stringify(m.count) === JSON.stringify({ d: 1, t: 2, done: 1, q: 2, wait: 1, m: 1 }), '개수(답변 대기 1)', m.count);
// 머리 정보
let t = ap(T, setInfo(T, '회의명', '예산 회의'));
chk(t.startsWith('# 회의록 — 예산 회의\n') && t.includes('| 회의명 | 예산 회의 |'), '회의명 고치면 제목 줄도 같이');
t = ap(T, setWhen(T, { date: '2026-12-17', start: '10:00', end: '11:30' }));
chk(t.includes('| 일시 | 2026.12.17.(목) 10:00~11:30 |') && parseMeeting(t).when.end === '11:30', '일시 고치기');
t = ap(T, setPeople(T, ['김민준', '이서연', '박지호', '최유나']));
chk(t.includes('| 참석자 | 김민준, 이서연, 박지호, 최유나 (4명) |'), '참석자 더하면 인원 수도');
t = ap('# 회의록 — 빈 것\n\n본문', setInfo('# 회의록 — 빈 것\n\n본문', '장소', '온라인'));
chk(t.includes('| 항목 | 내용 |\n|---|---|\n| 장소 | 온라인 |') && t.endsWith('본문'), '표가 없으면 새로 만듦', t);
chk(ap(T, setInfo(T, '장소', 'A|B')).includes('| 장소 | A/B |'), '표를 깨는 글자는 바꿈');
// 항목 넣기
let r = addItem(T, '결정', '워크숍은 1월 14일', { section: 1 });
t = ap(T, r);
chk(t.includes('□ [완료] 회의실 예약  (담당: 박지호, 기한: )\n□ [결정] 워크숍은 1월 14일\n\n## 3. 결정 사항') && t.split('\n')[r.line] === '□ [결정] 워크숍은 1월 14일', '안건 칸 끝에 같은 기호로 넣음, 줄 번호 돌려줌', r);
t = ap(T, addItem(T, '할 일', '참석 확인', { section: 0, who: '김민준', due: '12/18' }));
chk(t.includes('□ [할 일] 견적서 받기  (담당: 이서연, 기한: 12/20)\n□ [할 일] 참석 확인  (담당: 김민준, 기한: 12/18)\n\n### ② 일정 조정'), '할 일에 담당·기한');
const E = '# 회의록 — 새\n\n## 1. 안건\n\n① \n\n## 2. 논의 내용\n\n□ \n\n## 3. 결정 사항\n';
t = ap(E, addItem(E, '메모', '첫 메모'));
chk(t.includes('## 2. 논의 내용\n\n□ [메모] 첫 메모\n\n## 3.'), '비어 있는 기호 줄은 채움', t);
t = ap(t, addItem(t, '질문', '둘째'));
chk(t.includes('□ [메모] 첫 메모\n□ [질문] 둘째\n\n## 3.'), '그다음은 아래에 이어서');
const N = '# 회의록 — 번호\n\n## 2. 논의 내용\n\n1. 가\n2. 나\n\n## 3. 결정 사항\n';
chk(ap(N, addItem(N, '결정', '다')).includes('2. 나\n3. [결정] 다\n'), '번호 기호는 다음 번호로');
const P = '그냥 메모장\n';
chk(ap(P, addItem(P, '메모', '끝에', { token: '□' })) === '그냥 메모장\n□ [메모] 끝에\n', '회의록이 아니면 문서 끝에');
chk(addItem(T, '메모', '   ').changes.length === 0, '빈 글은 넣지 않음');
// 답변
t = ap(T, addAnswer(T, m.items[4].line, '2층 세미나실'));
chk(t.includes('□ [질문] 장소는 어디로?\n  ○ [답변] 2층 세미나실\n□ [완료]') && parseMeeting(t).count.wait === 0, '답변 달기(한 단계 안쪽), 답변 대기 0');
t = ap(T, addAnswer(T, m.items[0].line, '단, 부가세 별도'));
chk(t.includes('  ○ [답변] 3억 원 안쪽\n  ○ [답변] 단, 부가세 별도\n□ [결정]'), '답변이 이미 있으면 그 뒤에');
// 고치기
t = ap(T, editItem(T, m.items[2].line, { who: '박지호', due: '12/22' }));
chk(t.includes('□ [할 일] 견적서 받기  (담당: 박지호, 기한: 12/22)'), '담당·기한 바꾸기');
t = ap(T, editItem(T, m.items[2].line, { done: true }));
chk(t.includes('□ [완료] 견적서 받기  (담당: 이서연, 기한: 12/20)'), '완료 표시');
t = ap(T, editItem(T, m.items[1].line, { text: '장비비 2억 5천으로 확정' }));
chk(t.includes('□ [결정] 장비비 2억 5천으로 확정\n'), '글 고치기(기호 유지)');
t = ap(T, editItem(T, m.items[3].line, { kind: '결정' }));
chk(t.includes('□ [결정] 1월 둘째 주 워크숍') && parseMeeting(t).count.d === 2, '종류 바꾸기(메모→결정)');
t = ap(T, editItem(T, m.items[0].answers[0].line, { text: '2억 원 안쪽' }));
chk(t.includes('  ○ [답변] 2억 원 안쪽'), '답변 글 고치기');
t = ap(T, removeItem(T, m.items[0].line));
chk(!t.includes('장비비는 얼마까지') && !t.includes('3억 원 안쪽') && t.includes('□ 내년 예산안 초안 공유\n□ [결정]'), '질문 지우면 딸린 답변도');
// 안건
t = ap(T, addAgenda(T, '인사 안내', { token: '□' }));
let m2 = parseMeeting(t);
chk(m2.agendas.length === 3 && m2.agendas[2].text === '인사 안내' && m2.sections.length === 3 && t.includes('### ③ 인사 안내\n\n□ \n\n## 3. 결정 사항'), '안건 더하면 목록과 논의 칸이 함께', t.slice(t.indexOf('### ②')));
t = ap(E, addAgenda(E, '첫 안건', { token: '□' }));
chk(t.includes('## 1. 안건\n\n① 첫 안건\n') && t.includes('### ① 첫 안건'), '비어 있는 ① 줄을 채움', t);
t = ap(T, renameAgenda(T, 0, '예산·장비'));
chk(t.includes('① 예산·장비\n② 일정 조정') && t.includes('### ① 예산·장비'), '안건 이름 바꾸면 논의 칸 제목도');
chk(JSON.stringify(parseWhen('2026. 3. 5. 09:00~10:30')) === JSON.stringify({ date: '2026-03-05', start: '09:00', end: '10:30' }) && formatWhen({ date: '2026-03-05', start: '09:00', end: '' }) === '2026.03.05.(목) 09:00~' && parseWhen('2026.03.05.(목) 09:00~').start === '09:00', '일시 형식 왕복');
chk(parsePeople('김민준、 이서연 (2명)').length === 2 && parseMeeting('').items.length === 0 && !parseMeeting('안녕').isMeeting, '빈 글·다른 구분자');
// 큰 문서
const big = T.replace('### ② 일정 조정', Array.from({ length: 3000 }, (_, i) => `□ [메모] 줄 ${i}`).join('\n') + '\n\n### ② 일정 조정');
const t0 = Date.now(); const mb = parseMeeting(big); chk(mb.count.m === 3001 && Date.now() - t0 < 300, `항목 3천 개도 빠르게(${Date.now() - t0}ms)`);
console.log(`\n${ok} 통과 / ${bad} 실패`);
