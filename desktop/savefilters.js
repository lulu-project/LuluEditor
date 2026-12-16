// 저장 창의 파일 형식 목록: 저장하려는 파일의 확장자를 맨 앞에 두어
// macOS(및 일부 윈도우)가 첫 형식의 확장자(.txt)를 덧붙이지 않게 한다
const NAMES = { txt: '텍스트 문서', text: '텍스트 문서', md: '마크다운 문서', markdown: '마크다운 문서', html: 'HTML 문서', htm: 'HTML 문서', hwpx: '한글 문서', docx: '워드 문서', png: 'PNG 이미지', pdf: 'PDF 문서', json: 'JSON 파일', gs: 'Apps Script 파일', js: 'JavaScript 파일', csv: 'CSV 파일', lulukey: '루루에디터 키 파일', lulu: '루루 문서(그림 포함)' };
function saveFilters(suggested, kind) {
  const m = /\.([A-Za-z0-9]+)$/.exec(suggested || '');
  const ext = m ? m[1].toLowerCase() : '';
  const out = [];
  if (ext) out.push({ name: NAMES[ext] || ext.toUpperCase() + ' 파일', extensions: [ext] });
  if (kind !== 'export') for (const e of ['lulu', 'md', 'txt']) if (e !== ext) out.push({ name: NAMES[e], extensions: [e] });
  out.push({ name: '모든 파일', extensions: ['*'] });
  return out;
}
module.exports = { saveFilters };
