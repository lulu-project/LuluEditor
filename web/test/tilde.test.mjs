import { Marked } from '../node_modules/marked/lib/marked.esm.js';
import { tildeRule } from '../src/app/mdrules.js';
const m = new Marked({ gfm: true }); m.use(tildeRule);
const cases = [
  ['기간은 3월~5월이고 인원은 10~20명이다.', '<p>기간은 3월~5월이고 인원은 10~20명이다.</p>'],
  ['~~진짜 취소~~ 끝.', '<p><del>진짜 취소</del> 끝.</p>'],
  ['3월~5월 ~~취소~~ 10~20명', '<p>3월~5월 <del>취소</del> 10~20명</p>'],
  ['~한 개~', '<p>~한 개~</p>'],
  ['~~**굵게** 안~~', '<p><del><strong>굵게</strong> 안</del></p>'],
  ['물결 ~~~세 개~~~', '<p>물결 ~~~세 개~~~</p>'],
  ['\\~~이스케이프~~', '<p>~~이스케이프~~</p>'],
  ['~~ 띄어 쓴 ~~', '<p>~~ 띄어 쓴 ~~</p>'],
  ['| 기간 | 인원 |\n|---|---|\n| 3~5월 | 10~20명 |', null]
];
let pass = 0;
for (const [src, exp] of cases) {
  const out = m.parser(m.lexer(src, { ...m.defaults, gfm: true }), { ...m.defaults, gfm: true }).trim();
  const okk = exp ? out === exp : !out.includes('<del>');
  if (okk) pass++; else console.log('FAIL', JSON.stringify(src), '→', out);
}
console.log(`${pass}/${cases.length} passed`);
