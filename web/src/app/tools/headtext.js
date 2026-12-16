// 제목 글자 다듬기: ChatGPT 등에서 붙여 넣은 ‘## **제목**’, ‘## 1\. 제목’ 같은 마크다운 표시를 정리
import { marksToHtml } from './marks.js';
const COLOR = /<\/?(파랑|빨강|초록|주황|보라|회색|형광|밑줄)>/g;
// 글자만(목차·검색용): 굵게·기울임·코드·이스케이프·색 표시를 모두 뗌
export function headingPlain(t) {
  return String(t || '')
    .replace(/\s+#+\s*$/, '')
    .replace(COLOR, '')
    .replace(/(\*\*|__)(.+?)\1/g, '$2').replace(/(\*|_)(?=\S)(.+?)(?<=\S)\1/g, '$2')
    .replace(/`([^`]+)`/g, '$1').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\\([\\`*_{}\[\]()#+\-.!|>~])/g, '$1')
    .replace(/^\s*\*\*|\*\*\s*$/g, '').trim();
}
// 화면용 HTML: 제목은 이미 굵으니 전체를 감싼 **는 떼고, 안쪽 꾸밈(기울임·코드·색)은 살림
export function headingHtml(t) {
  let s = String(t || '').replace(/\s+#+\s*$/, '').trim();
  s = s.replace(/^(\*\*|__)(.+)\1$/, '$2');
  const esc = s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  let h = esc.replace(/\\([\\`*_{}\[\]()#+\-.!|>~])/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(?<![\w*])\*(?=\S)(.+?)(?<=\S)\*(?![\w*])/g, '<em>$1</em>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
  h = h.replace(/&lt;(\/?)(파랑|빨강|초록|주황|보라|회색|형광|밑줄)&gt;/g, '<$1$2>');
  return marksToHtml(h);
}
