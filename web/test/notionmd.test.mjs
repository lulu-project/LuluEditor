// 노션 마크다운 변환·올리기 편집 단위 시험 (node test/notionmd.test.mjs)
import { blocksToLulu, luluToNotion, planPush, pageIdOf, splitChunks, normRaw } from '../src/app/tools/notionmd.js';
let ok = 0, bad = 0;
const chk = (c, m, info) => { c ? ok++ : bad++; console.log((c ? 'ok   ' : 'FAIL ') + m + (c ? '' : '\n     ' + JSON.stringify(info))); };
const RAW = [
  '# 주간 회의 {color="blue"}',
  '참석: <mention-user url="user://1">김민준</mention-user>, 날짜 <mention-date start="2026-12-03"/>',
  '## 안건',
  '- 첫째 안건 <span color="red">중요</span>',
  '- 둘째 안건',
  '\t- 하위 항목',
  '- [ ] 할 일 하나',
  '![구조도](https://files.example/ws/abc/diagram.png?X-Amz-Signature=111)',
  '<callout icon="💡" color="gray_bg">',
  '\t메모는 여기에',
  '</callout>',
  '<table header-row="true">',
  '\t<tr>',
  '\t\t<td>항목</td>',
  '\t\t<td>값</td>',
  '\t</tr>',
  '\t<tr>',
  '\t\t<td>예산</td>',
  '\t\t<td>3억</td>',
  '\t</tr>',
  '</table>',
  '<details>',
  '<summary>자세히</summary>',
  '\t숨은 내용',
  '</details>',
  '<page url="https://www.notion.so/abc123">하위 페이지</page>',
  '$$',
  'E=mc^2',
  '$$',
  '마지막 문단 <span underline="true">밑줄</span>',
].join('\n');
const imgs = [];
const r = blocksToLulu(RAW, { image: (u, a) => { imgs.push(u); return 'assets/그림' + imgs.length + '.png'; } });
console.log('---- 변환 결과 ----\n' + r.text + '\n------------------');
chk(r.text.startsWith('# 주간 회의\n\n참석: @김민준, 날짜 2026-12-03'), '제목 색 속성 제거, 사람·날짜 언급 글로', r.text.slice(0, 60));
chk(r.text.includes('- 첫째 안건 중요\n- 둘째 안건\n\t- 하위 항목\n- [ ] 할 일 하나'), '목록은 빈 줄 없이 이어지고 하위 항목 들여쓰기 유지');
chk(r.text.includes('![구조도](assets/그림1.png)') && imgs[0].includes('X-Amz'), '그림 주소를 문서 안 그림으로');
chk(r.text.includes('> 💡 메모는 여기에'), '콜아웃 → 인용');
chk(r.text.includes('| 항목 | 값 |\n| --- | --- |\n| 예산 | 3억 |'), '노션 표 → 파이프 표');
chk(r.text.includes('**▸ 자세히**\n\n숨은 내용'), '토글 → 굵은 제목 + 내용');
chk(r.text.includes('[📄 하위 페이지](https://www.notion.so/abc123)'), '하위 페이지 → 링크');
chk(r.text.includes('$$\nE=mc^2\n$$'), '수식 그대로');
chk(r.text.endsWith('마지막 문단 <u>밑줄</u>'), '밑줄 → <u>');
const ch = splitChunks(RAW);
chk(ch.length === 13, '블록 13개로 나뉨(표·콜아웃·토글·수식은 한 덩어리)', ch);
chk(r.chunks.filter(c => c.fragile).length === 1, '그림 블록만 조심 블록으로 표시');
// 줄 범위가 맞는지: 각 블록 ts..te 글이 비어 있지 않음
chk(r.chunks.filter(c => !c.blank).every(c => r.text.split('\n').slice(c.ts, c.te).join('').trim()), '블록마다 루루 글 줄 범위가 맞음');

// 루루 → 노션
const back = luluToNotion('# 제목\n\n본문 <u>밑줄</u>\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\n![그림](assets/x.png)', { localImage: (s) => '[[루루그림:' + s + ']]' });
chk(back === '# 제목\n본문 <span underline="true">밑줄</span>\n<table header-row="true">\n\t<tr>\n\t\t<td>a</td>\n\t\t<td>b</td>\n\t</tr>\n\t<tr>\n\t\t<td>1</td>\n\t\t<td>2</td>\n\t</tr>\n</table>\n[[루루그림:assets/x.png]]', '루루 → 노션: 빈 줄 정리, 밑줄, 표, 새 그림 자리', back);

// 올리기 편집
const base = { raw: RAW, text: r.text, chunks: r.chunks };
const fresh = RAW.replace('Signature=111', 'Signature=999');   // 그림 주소 서명은 받을 때마다 바뀜
const edit = (from, to) => planPush(base, r.text.replace(from, to), fresh);
let p = edit('- 둘째 안건', '- 둘째 안건(수정)');
chk(p.edits.length === 1 && p.edits[0].old_str === '- 둘째 안건\n\t- 하위 항목' && p.edits[0].new_str === '- 둘째 안건(수정)\n\t- 하위 항목', '목록 한 줄 고침 → 그 블록만 바꿈', p);
p = edit('- [ ] 할 일 하나', '- [ ] 할 일 하나\n- [ ] 새 할 일');
chk(p.edits.length === 1 && p.edits[0].new_str === '- [ ] 할 일 하나\n- [ ] 새 할 일', '새 줄 넣기 → 앞 블록에 붙임', p);
p = edit('마지막 문단', '마지막 문단 고침');
chk(p.edits.length === 1 && p.edits[0].old_str === '마지막 문단 <span underline="true">밑줄</span>' && p.edits[0].new_str === '마지막 문단 고침 <span underline="true">밑줄</span>', '밑줄 있는 문단 고침 → 노션 밑줄로 되돌려 보냄', p);
p = edit('| 예산 | 3억 |', '| 예산 | 5억 |');
chk(p.edits.length === 1 && p.edits[0].old_str.startsWith('<table') && p.edits[0].new_str.includes('<td>5억</td>'), '표 칸 고침 → 표 블록을 새 표로', p);
p = edit('![구조도](assets/그림1.png)', '![구조도 고침](assets/그림1.png)');
chk(p.edits.length === 0 && p.warnings.length === 1, '노션 그림 줄을 고치면 올리지 않고 알림', p);
p = edit('\n\n> 💡 메모는 여기에', '');
chk(p.edits.length === 1 && p.edits[0].new_str === '' && p.edits[0].old_str.startsWith('\n<callout'), '블록 지우기 → 앞 줄바꿈까지 지움', p);
p = edit('![구조도](assets/그림1.png)', '![구조도](assets/그림1.png)\n\n그림 설명 새로 씀');
chk(p.edits.length === 1 && p.edits[0].old_str.startsWith('<callout') && p.edits[0].new_str.startsWith('그림 설명 새로 씀\n<callout'), '그림 바로 뒤에 넣은 글 → 다음 블록 앞에 붙임', p);
p = planPush(base, r.text, fresh);
chk(p.edits.length === 0 && !p.warnings.length, '안 고쳤으면 올릴 것 없음');
// 노션 쪽에서 그 부분이 바뀐 경우
p = planPush(base, r.text.replace('- 둘째 안건', '- 둘째'), fresh.replace('- 둘째 안건', '- 둘째 안건!!'));
chk(p.edits.length === 0 && p.warnings.length === 1, '노션에서도 바뀐 블록은 건너뛰고 알림', p);
// 같은 글이 두 번 있으면 앞 블록을 붙여 하나로
const raw2 = '가\n같은 줄\n나\n같은 줄';
const r2 = blocksToLulu(raw2);
p = planPush({ raw: raw2, text: r2.text, chunks: r2.chunks }, r2.text.replace(/같은 줄$/, '바뀐 줄'), raw2);
chk(p.edits.length === 1 && p.edits[0].old_str === '나\n같은 줄' && p.edits[0].new_str === '나\n바뀐 줄', '겹치는 글은 앞 블록까지 붙여 정확히 집음', p);
chk(normRaw(RAW) === normRaw(fresh), '그림 서명만 달라지면 노션 쪽 변경 없음으로 봄');
chk(pageIdOf('https://www.notion.so/myws/회의-1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d?pvs=4') === '1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d', '노션 주소에서 페이지 아이디');
chk(pageIdOf('1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d') === '1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d' && pageIdOf('아무 글') === null, '아이디 그대로·엉뚱한 글');
console.log(`\n${ok} 통과 / ${bad} 실패`);
