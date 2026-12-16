// 마크다운·HTML 구문 강조 — 태그 종류마다 클래스(tok-*)를 붙이고, 색은 테마 변수로
import { HighlightStyle, syntaxHighlighting, StreamLanguage } from '@codemirror/language';
import { javascript } from '@codemirror/lang-javascript';
import { css } from '@codemirror/lang-css';
import { json } from '@codemirror/lang-json';
import { python } from '@codemirror/lang-python';
import { xml } from '@codemirror/lang-xml';
import { sql } from '@codemirror/lang-sql';
import { yaml } from '@codemirror/lang-yaml';
import { java } from '@codemirror/lang-java';
import { cpp } from '@codemirror/lang-cpp';
import { shell } from '@codemirror/legacy-modes/mode/shell';
import { toml } from '@codemirror/legacy-modes/mode/toml';
import { properties } from '@codemirror/legacy-modes/mode/properties';
import { go } from '@codemirror/legacy-modes/mode/go';
import { rust } from '@codemirror/legacy-modes/mode/rust';
import { powerShell } from '@codemirror/legacy-modes/mode/powershell';
import { tags as t } from '@lezer/highlight';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { html } from '@codemirror/lang-html';

// 문서 형식: [이름, 확장자들]
export const LANG_INFO = {
  text: ['텍스트', ['txt', 'text', 'log']],
  markdown: ['마크다운', ['md', 'markdown', 'mdown', 'mkd', 'lulu']],
  html: ['HTML', ['html', 'htm', 'xhtml']],
  javascript: ['JavaScript·Apps Script', ['js', 'mjs', 'cjs', 'jsx', 'gs']],
  typescript: ['TypeScript', ['ts', 'tsx', 'mts', 'cts']],
  json: ['JSON', ['json', 'jsonc', 'json5', 'webmanifest']],
  css: ['CSS', ['css', 'scss', 'less']],
  python: ['Python', ['py', 'pyw']],
  xml: ['XML', ['xml', 'svg', 'xsl', 'plist']],
  sql: ['SQL', ['sql']],
  yaml: ['YAML', ['yml', 'yaml']],
  java: ['Java·Kotlin', ['java', 'kt', 'kts']],
  cpp: ['C·C++', ['c', 'h', 'cpp', 'cc', 'cxx', 'hpp', 'hh', 'ino']],
  shell: ['셸 스크립트', ['sh', 'bash', 'zsh', 'command']],
  powershell: ['PowerShell', ['ps1', 'psm1']],
  toml: ['TOML', ['toml']],
  ini: ['INI·설정', ['ini', 'cfg', 'conf', 'properties', 'env', 'editorconfig', 'gitconfig']],
  go: ['Go', ['go']],
  rust: ['Rust', ['rs']]
};
export const LANGS = Object.fromEntries(Object.entries(LANG_INFO).map(([k, v]) => [k, v[0]]));
const EXT2LANG = {};
for (const [k, [, exts]] of Object.entries(LANG_INFO)) for (const e of exts) EXT2LANG[e] = k;
export const CODE_EXTS = Object.keys(EXT2LANG);
export function langOfName(name) {
  const n = (name || '').toLowerCase();
  if (/(^|[\\/])\.(env|editorconfig|gitconfig)$/.test(n)) return 'ini';
  const m = /\.([a-z0-9-]+)$/.exec(n);
  return (m && EXT2LANG[m[1]]) || 'text';
}
export const isCodeLang = (l) => l && l !== 'text' && l !== 'markdown';

// 강조 종류(설정에서 하나씩 켜고 끔)
export const TOKEN_KINDS = [
  ['heading', '제목', 'md'],
  ['strong', '굵게·기울임·취소선', 'md'],
  ['link', '링크·주소', 'md html'],
  ['code', '코드', 'md'],
  ['list', '목록 기호', 'md'],
  ['quote', '인용', 'md'],
  ['mark', '마크다운 기호(# * ` 등)', 'md'],
  ['tag', 'HTML·XML 태그', 'md html code'],
  ['keyword', '키워드', 'html code'],
  ['func', '함수·클래스 이름', 'html code'],
  ['attr', '속성·프로퍼티 이름', 'html code'],
  ['value', '문자열·속성 값', 'html code'],
  ['number', '숫자·참거짓', 'html code'],
  ['comment', '주석', 'md html code'],
  ['other', '문서 정보·기타', 'html code']
];
export const kindsFor = (lang) => { const g = lang === 'markdown' ? 'md' : lang === 'html' ? 'html' : lang === 'text' ? null : 'code'; return g ? TOKEN_KINDS.filter(k => k[2].split(' ').includes(g)) : TOKEN_KINDS; };
export const canPreviewLang = (l) => l === 'markdown' || l === 'html';

const style = HighlightStyle.define([
  { tag: [t.heading1, t.heading2, t.heading3, t.heading4, t.heading5, t.heading6, t.heading], class: 'tok tok-heading' },
  { tag: t.strong, class: 'tok tok-strong' },
  { tag: t.emphasis, class: 'tok tok-em' },
  { tag: t.strikethrough, class: 'tok tok-strike' },
  { tag: t.link, class: 'tok tok-link' },
  { tag: t.url, class: 'tok tok-url' },
  { tag: t.monospace, class: 'tok tok-code' },
  { tag: t.quote, class: 'tok tok-quote' },
  { tag: [t.processingInstruction, t.contentSeparator, t.labelName], class: 'tok tok-mark' },
  { tag: [t.tagName, t.angleBracket], class: 'tok tok-tag' },
  { tag: t.attributeName, class: 'tok tok-attr' },
  { tag: [t.propertyName, t.definition(t.propertyName), t.definition(t.variableName)], class: 'tok tok-prop' },
  { tag: [t.attributeValue, t.string, t.special(t.string), t.regexp, t.escape], class: 'tok tok-value' },
  { tag: [t.comment, t.blockComment, t.lineComment, t.docComment], class: 'tok tok-comment' },
  { tag: [t.keyword, t.controlKeyword, t.operatorKeyword, t.definitionKeyword, t.moduleKeyword, t.modifier, t.self], class: 'tok tok-keyword' },
  { tag: [t.function(t.variableName), t.function(t.definition(t.variableName)), t.function(t.propertyName), t.className, t.typeName, t.definition(t.typeName), t.namespace, t.macroName], class: 'tok tok-func' },
  { tag: [t.number, t.integer, t.float, t.bool, t.null, t.atom, t.unit], class: 'tok tok-number' },
  { tag: [t.documentMeta, t.character, t.meta, t.annotation, t.processingInstruction], class: 'tok tok-other' }
]);
const highlighter = syntaxHighlighting(style);

const cache = {};
const MAKERS = {
  markdown: () => markdown({ base: markdownLanguage, addKeymap: false }),
  html: () => html({ autoCloseTags: false, matchClosingTags: false }),
  javascript: () => javascript({ jsx: true }),
  typescript: () => javascript({ typescript: true, jsx: true }),
  json: () => json(), css: () => css(), python: () => python(), xml: () => xml(),
  sql: () => sql(), yaml: () => yaml(), java: () => java(), cpp: () => cpp(),
  shell: () => StreamLanguage.define(shell), powershell: () => StreamLanguage.define(powerShell),
  toml: () => StreamLanguage.define(toml), ini: () => StreamLanguage.define(properties),
  go: () => StreamLanguage.define(go), rust: () => StreamLanguage.define(rust)
};
export function languageExtension(lang) {
  const mk = MAKERS[lang];
  if (!mk) return [];
  return [cache[lang] || (cache[lang] = mk()), highlighter];
}
