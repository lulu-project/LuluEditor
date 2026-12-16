import assert from 'node:assert/strict';
import * as S from '../src/engine/search.js';
import * as T from '../src/engine/texttools.js';
import * as E from '../src/engine/encoding.js';
let n=0; const t=(name,f)=>{ f(); n++; console.log('ok', name); };
const rep=(text,q,r,opts={})=>{ const m=S.buildMatcher(q,opts); if(m.error) throw new Error(m.error); return S.applyChanges(text,S.planReplaceAll(text,m.re,r,opts.mode||'normal')); };

t('A 줄바꿈→공백(확장)', ()=> assert.equal(rep('첫 번째 문장\n두 번째 문장\n세 번째 문장','\\n',' ',{mode:'extended'}),'첫 번째 문장 두 번째 문장 세 번째 문장'));
t('A2 CRLF 파일도 \\n 하나로', ()=> assert.equal(rep(E.toInternal('가\r\n나\r\n다'),'\\r\\n',' ',{mode:'extended'}),'가 나 다'));
t('공백→줄바꿈', ()=> assert.equal(rep('a b c',' ','\\n',{mode:'extended'}),'a\nb\nc'));
t('B 연속 빈 줄 정리(정규식)', ()=> assert.equal(rep('첫 문단\n\n\n\n둘째 문단\n\n\n셋째 문단','\\n([ \\t]*\\n){2,}','\\n\\n',{mode:'regex'}),'첫 문단\n\n둘째 문단\n\n셋째 문단'));
t('탭→공백', ()=> assert.equal(rep('a\tb','\\t','    ',{mode:'extended'}),'a    b'));
t('단어 앞뒤 줄바꿈', ()=> assert.equal(rep('가 중요 나','중요','\\n중요\\n',{mode:'extended'}),'가 \n중요\n 나'));
t('C 여러 줄 일반 검색·치환', ()=> assert.equal(rep('머리\n첫 번째 문장입니다.\n두 번째 문장입니다.\n세 번째 문장입니다.\n꼬리','첫 번째 문장입니다.\r\n두 번째 문장입니다.\n세 번째 문장입니다.','바뀐 첫 줄\n바뀐 둘째 줄'),'머리\n바뀐 첫 줄\n바뀐 둘째 줄\n꼬리'));
t('줄 끝 공백 제거(정규식)', ()=> assert.equal(rep('a  \nb\t\nc','[ \\t]+$','',{mode:'regex'}),'a\nb\nc'));
t('캡처 그룹 $1 \\1', ()=> { assert.equal(rep('2026-10-13','(\\d+)-(\\d+)-(\\d+)','$3.$2.$1',{mode:'regex'}),'13.10.2026'); assert.equal(rep('ab','(a)(b)','\\2\\1',{mode:'regex'}),'ba'); });
t('이름 그룹', ()=> assert.equal(rep('김 장길','(?<성>\\S+) (?<이름>\\S+)','$<이름> $<성>',{mode:'regex'}),'장길 김'));
t('정규식 \\r\\n → \\n', ()=> assert.equal(rep('a\nb','\\r?\\n','|',{mode:'regex'}),'a|b'));
t('일반 모드는 \\n 문자 그대로', ()=> assert.equal(rep('a\\nb\nc','\\n','X'),'aXb\nc'));
t('확장 모드 \\\\ 역슬래시', ()=> assert.equal(rep('C:\\dir','\\\\','/',{mode:'extended'}),'C:/dir'));
t('대소문자', ()=> { assert.equal(rep('Aa','a','x'),'xx'); assert.equal(rep('Aa','a','x',{caseSensitive:true}),'Ax'); });
t('전체 단어(한글)', ()=> assert.equal(rep('기술 기술평가 기술.','기술','X',{wholeWord:true}),'X 기술평가 X.'));
t('전체 단어(영문)', ()=> assert.equal(rep('cat category cat','cat','X',{wholeWord:true}),'X category X'));
t('$ 문자 일반 모드 그대로', ()=> assert.equal(rep('price','price','$1 $&'),'$1 $&'));
t('빈 일치(줄 앞 삽입)', ()=> assert.equal(rep('a\nb','^','- ',{mode:'regex'}),'- a\n- b'));
t('D 범위 치환', ()=>{ const txt='x x x x'; const m=S.buildMatcher('x'); assert.equal(S.applyChanges(txt,S.planReplaceAll(txt,m.re,'Y','normal',2,5)),'x Y Y x'); });
t('범위 경계 걸침 제외', ()=>{ const txt='abcabc'; const m=S.buildMatcher('ca'); assert.equal(S.planReplaceAll(txt,m.re,'','normal',0,3).length,0); });
t('정규식 오류 메시지', ()=> assert.ok(S.buildMatcher('(a',{mode:'regex'}).error));
t('u 플래그 실패 시 대체', ()=> assert.ok(S.buildMatcher('\\-',{mode:'regex'}).re));
t('다음/이전 찾기', ()=>{ const m=S.buildMatcher('a'); const s='a-a-a'; assert.equal(S.findNext(s,m.re,1).from,2); assert.equal(S.findNext(s,m.re,5).from,0); assert.equal(S.findNext(s,m.re,5).wrapped,true); assert.equal(S.findPrev(s,m.re,4).from,2); assert.equal(S.findPrev(s,m.re,0).from,4); });
t('결과 행', ()=>{ const s='가\n나다라\n마'; const m=S.buildMatcher('다'); const r=S.resultRows(s,S.findAll(s,m.re)); assert.equal(r[0].line,2); assert.equal(r[0].col,2); });
t('정렬·중복', ()=>{ assert.equal(T.sortLines('다\n가\n나'),'가\n나\n다'); assert.equal(T.sortLines('item10\nitem2'),'item2\nitem10'); assert.equal(T.uniqueLines('a\nb\na'),'a\nb'); });
t('빈 줄', ()=>{ assert.equal(T.removeEmptyLines('a\n\n \nb'),'a\nb'); assert.equal(T.collapseBlankLines('a\n\n\n\nb\n\nc'),'a\n\nb\n\nc'); });
t('공백', ()=>{ assert.equal(T.collapseSpaces('  a   b  c'),'  a b c'); assert.equal(T.tabsToSpaces('a\tb',4),'a   b'); assert.equal(T.spacesToTabs('        x  y',4),'\t\tx  y'); assert.equal(T.trimBoth('  a  '),'a'); });
t('줄 연결', ()=>{ assert.equal(T.joinLines('가나\n 다라 \n\ninfor-\nmation'),'가나 다라 information'); assert.equal(T.joinParagraphLines('a\nb\n\nc\nd'),'a b\n\nc d'); });
t('PDF 정리', ()=> assert.equal(T.unwrapCopiedText('본 기술은 정밀\n가공 분야에 적용된다.\n다음 문단이\n이어진다.\n\n- 항목 1\n- 항목 2'),'본 기술은 정밀 가공 분야에 적용된다.\n다음 문단이 이어진다.\n\n- 항목 1\n- 항목 2'));
t('통계', ()=>{ const s=T.textStats('가 나\n\n다'); assert.deepEqual(s,{chars:4,nonSpace:3,words:3,lines:3,paragraphs:2}); });
t('인코딩 UTF-8/BOM/EUC-KR', ()=>{
  const txt='한글 문서\n테스트';
  for (const enc of ['utf-8','utf-16le','utf-16be','euc-kr']) for (const bom of [false,true]) for (const eol of ['LF','CRLF','CR']) {
    if (enc==='euc-kr' && bom) continue;
    const {bytes,unencodable}=E.encodeText(txt,{encoding:enc,bom,eol}); assert.equal(unencodable,0);
    const d=E.decodeBytes(bytes); if(!(enc.startsWith('utf-16')&&!bom)){ assert.equal(d.encoding,enc); assert.equal(d.bom,bom); }
    const dd = enc.startsWith('utf-16')&&!bom ? E.decodeBytes(bytes,enc) : d;
    assert.equal(E.detectEol(dd.text).eol,eol); assert.equal(E.toInternal(dd.text),txt);
  }
  assert.equal(E.encodeText('😀',{encoding:'euc-kr'}).unencodable,1);
});
t('I 줄바꿈 보존 왕복', ()=>{ for (const eol of ['LF','CRLF','CR']) { const raw=['a','b',''].join(E.EOLS[eol]); const d=E.decodeBytes(E.encodeText(E.toInternal(raw),{eol}).bytes); assert.equal(d.text,raw);} });
t('혼합 줄바꿈 감지', ()=> assert.equal(E.detectEol('a\r\nb\nc').mixed,true));
console.log(n,'tests passed');
