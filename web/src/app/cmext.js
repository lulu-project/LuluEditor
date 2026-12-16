import { EditorState, StateField, StateEffect, RangeSet, Annotation } from '@codemirror/state';
import {
  EditorView, Decoration, ViewPlugin, WidgetType, gutter, GutterMarker, lineNumbers,
  highlightActiveLine, highlightActiveLineGutter, drawSelection, dropCursor,
  rectangularSelection, crosshairCursor, highlightSpecialChars, highlightWhitespace, keymap
} from '@codemirror/view';
import { history, defaultKeymap, historyKeymap, insertTab, indentMore, indentLess } from '@codemirror/commands';
import { indentUnit } from '@codemirror/language';
import { settings } from './store.js';
import { languageExtension } from './syntax.js';
import { parseTSV, rowsToMarkdown } from './tables.js';
import { toast } from './util.js';
import { activePreset, afterPaste } from './tools/pasterules.js';
import { lintExtension } from './tools/lint.js';
import { expandAbbr } from './tools/templates.js';
import { codeFolding, foldEffect, unfoldEffect, foldedRanges } from '@codemirror/language';
import { lineNumberHandlers } from './tools/paraselect.js';
import { MatchDecorator } from '@codemirror/view';
import { paraKeymap, paraEnterFilter } from './tools/parasym.js';
import { dictGhostField } from './dictation/ghost.js';
// 메일머지 필드 {{이름}} 칩 모양
const fieldMatcher = new MatchDecorator({ regexp: /\{\{\s*[^{}\n]{1,30}?\s*\}\}/g, decoration: Decoration.mark({ class: 'cm-merge-field' }) });
const colorMatcher = new MatchDecorator({
  regexp: /<(파랑|빨강|초록|주황|보라|회색|형광|밑줄)>([^\n]*?)<\/\1>/g,
  decorate: (add, from, to, m) => {
    const st = { 파랑: 'color:#1a5fb4', 빨강: 'color:#c0392b', 초록: 'color:#1e8449', 주황: 'color:#d35400', 보라: 'color:#7d3c98', 회색: 'color:#6b7280', 형광: 'background:#fff3a3;color:#1f2328', 밑줄: 'text-decoration:underline' }[m[1]];
    const o = m[1].length + 2, c = m[1].length + 3;
    add(from, from + o, Decoration.mark({ class: 'cm-mk-tag' }));
    if (m[2]) add(from + o, to - c, Decoration.mark({ attributes: { style: st }, class: 'cm-mk' }));
    add(to - c, to, Decoration.mark({ class: 'cm-mk-tag' }));
  }
});
const colorMarks = ViewPlugin.fromClass(class { constructor(v) { this.decorations = colorMatcher.createDeco(v); } update(u) { this.decorations = colorMatcher.updateDeco(u, this.decorations); } }, { decorations: (p) => p.decorations });
const meetMatcher = new MatchDecorator({ regexp: /\[(질문|답변|메모|결정|할 일|완료)\]/g, decorate: (add, from, to, m) => add(from, to, Decoration.mark({ class: 'cm-mtag cm-mtag-' + ({ 질문: 'q', 답변: 'a', 메모: 'm', 결정: 'd', '할 일': 't', 완료: 'done' })[m[1]] })) });
const meetMarks = ViewPlugin.fromClass(class { constructor(v) { this.decorations = meetMatcher.createDeco(v); } update(u) { this.decorations = meetMatcher.updateDeco(u, this.decorations); } }, { decorations: (p) => p.decorations });
const mergeFieldMarks = ViewPlugin.fromClass(class { constructor(v) { this.decorations = fieldMatcher.createDeco(v); } update(u) { this.decorations = fieldMatcher.updateDeco(u, this.decorations); } }, { decorations: (p) => p.decorations });
import { Prec } from '@codemirror/state';

export const syncAnno = Annotation.define();

// ---------- 책갈피 ----------
class BookmarkMarker extends GutterMarker {
  constructor(name) { super(); this.name = name || ''; }
  eq(o) { return o.name === this.name; }
  toDOM() { const e = document.createElement('div'); e.className = 'cm-bm'; e.title = this.name ? '책갈피: ' + this.name : '책갈피'; return e; }
}
const spacerMarker = new (class extends GutterMarker { toDOM() { const e = document.createElement('div'); e.className = 'cm-bm-spacer'; return e; } })();

export const bmToggle = StateEffect.define();   // {pos, name}
export const bmSetAll = StateEffect.define();   // [{line, name}]
export const bmRename = StateEffect.define();   // {pos, name}
export const bmRemove = StateEffect.define();   // {pos}

function bmOnLine(set, line) {
  const found = [];
  set.between(line.from, line.to, (from, to, v) => { if (from >= line.from && from <= line.to) found.push({ from, v }); });
  return found;
}

export const bookmarkField = StateField.define({
  create: () => RangeSet.empty,
  update(set, tr) {
    set = set.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(bmSetAll)) {
        const doc = tr.state.doc;
        const ranges = e.value.filter(b => b.line >= 1 && b.line <= doc.lines).map(b => new BookmarkMarker(b.name).range(doc.line(b.line).from));
        set = RangeSet.of(ranges, true);
      } else if (e.is(bmToggle) || e.is(bmRename) || e.is(bmRemove)) {
        const line = tr.state.doc.lineAt(Math.min(e.value.pos, tr.state.doc.length));
        const had = bmOnLine(set, line);
        set = set.update({ filter: (from) => from < line.from || from > line.to });
        if (e.is(bmRename) || (e.is(bmToggle) && !had.length)) set = set.update({ add: [new BookmarkMarker(e.value.name).range(line.from)], sort: true });
      }
    }
    return set;
  }
});

export function listBookmarks(state) {
  const out = [], seen = new Set();
  state.field(bookmarkField).between(0, state.doc.length, (from, to, v) => {
    const line = state.doc.lineAt(from);
    if (seen.has(line.number)) return;
    seen.add(line.number);
    out.push({ pos: line.from, line: line.number, name: v.name, text: line.text });
  });
  return out;
}

// 제목 줄 옆 접기 표시: 누르면 그 제목 아래(다음 같은·높은 단계 제목 전까지)를 접고 폄
function headingSection(state, lineNo) {
  const doc = state.doc, m = /^(#{1,6})\s/.exec(doc.line(lineNo).text); if (!m) return null;
  const lv = m[1].length; let end = doc.lines, fence = false;
  for (let n = lineNo + 1; n <= doc.lines; n++) { const t = doc.line(n).text; if (/^\s{0,3}(`{3,}|~{3,})/.test(t)) fence = !fence; const mm = !fence && /^(#{1,6})\s/.exec(t); if (mm && mm[1].length <= lv) { end = n - 1; break; } }
  while (end > lineNo && !doc.line(end).text.trim()) end--;
  if (end <= lineNo) return null;
  return { from: doc.line(lineNo).to, to: doc.line(end).to };
}
class HFoldMarker extends GutterMarker { constructor(open) { super(); this.open = open; } eq(o) { return o.open === this.open; } toDOM() { const s = document.createElement('span'); s.className = 'cm-hfold-mk' + (this.open ? '' : ' closed'); s.textContent = this.open ? '⌄' : '›'; s.title = this.open ? '이 제목 아래 접기' : '펴기'; return s; } }
const headingFoldGutter = gutter({
  class: 'cm-hfold',
  lineMarker(view, line) {
    const st = view.state, ln = st.doc.lineAt(line.from).number;
    const r = headingSection(st, ln); if (!r) return null;
    let closed = false; foldedRanges(st).between(r.from, r.from + 1, (f) => { if (f === r.from) closed = true; });
    return new HFoldMarker(!closed);
  },
  lineMarkerChange: (u) => u.docChanged || u.transactions.some(tr => tr.effects.some(e => e.is(foldEffect) || e.is(unfoldEffect))),
  initialSpacer: () => new HFoldMarker(true),
  domEventHandlers: {
    mousedown(view, line) {
      const st = view.state, ln = st.doc.lineAt(line.from).number, r = headingSection(st, ln); if (!r) return false;
      let closed = false; foldedRanges(st).between(r.from, r.from + 1, (f) => { if (f === r.from) closed = true; });
      view.dispatch({ effects: (closed ? unfoldEffect : foldEffect).of(r) }); return true;
    }
  }
});
// 줄 번호 칸·책갈피 칸에 마우스를 올리면 설명
const gutterTips = ViewPlugin.fromClass(class {
  constructor(v) { this.set(v); } update(u) { if (u.geometryChanged || u.viewportChanged) this.set(u.view); }
  set(v) { requestAnimationFrame(() => {
    const ln = v.dom.querySelector('.cm-lineNumbers'); if (ln) ln.title = '줄 번호 누르기: 그 단락 고르고 복사\n제목 줄을 누르면: 그 장 전체(제목 + 아래 내용)\nCtrl+누르기: 제목 아래 본문만\nAlt+누르기: 그 줄 하나만\nShift+누르기: 앞서 고른 곳부터 늘려 고르기';
    const bm = v.dom.querySelector('.cm-bm-gutter'); if (bm) bm.title = '책갈피 칸 — 누르면 그 줄에 책갈피를 넣고 다시 누르면 뺍니다\nF2 다음 책갈피 · Shift+F2 이전 · Ctrl+F2 넣기/빼기 · 사이드바 ‘책갈피’에 목록';
  }); }
});
const bookmarkGutter = gutter({
  class: 'cm-bm-gutter',
  markers: v => v.state.field(bookmarkField),
  initialSpacer: () => spacerMarker,
  domEventHandlers: {
    mousedown(view, line) { view.dispatch({ effects: bmToggle.of({ pos: line.from }) }); return true; }
  }
});

const bookmarkLines = EditorView.decorations.compute([bookmarkField], (state) => {
  const deco = [];
  for (const b of listBookmarks(state)) deco.push(Decoration.line({ class: 'cm-bm-line' }).range(b.pos));
  return Decoration.set(deco, true);
});

// ---------- 검색 강조 ----------
export const setSearchHL = StateEffect.define(); // {matches, current, scope} | null
export const setSearchCurrent = StateEffect.define(); // index
export const searchField = StateField.define({
  create: () => ({ matches: [], current: -1, scope: null }),
  update(v, tr) {
    if (tr.docChanged && (v.matches.length || v.scope)) {
      const ch = tr.changes;
      const matches = [];
      for (const m of v.matches) {
        const from = ch.mapPos(m.from, 1), to = ch.mapPos(m.to, -1);
        if (to > from) matches.push({ from, to });
      }
      const scope = v.scope ? { from: ch.mapPos(v.scope.from, -1), to: ch.mapPos(v.scope.to, 1) } : null;
      v = { matches, current: -1, scope };
    }
    for (const e of tr.effects) {
      if (e.is(setSearchHL)) v = e.value || { matches: [], current: -1, scope: null };
      else if (e.is(setSearchCurrent)) v = { ...v, current: e.value };
    }
    return v;
  }
});

const matchMark = Decoration.mark({ class: 'cm-lulu-match' });
const currentMark = Decoration.mark({ class: 'cm-lulu-match cm-lulu-current' });
const scopeMark = Decoration.mark({ class: 'cm-lulu-scope' });

function firstIndexAtOrAfter(matches, pos) {
  let lo = 0, hi = matches.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (matches[mid].to < pos) lo = mid + 1; else hi = mid; }
  return lo;
}

const searchPlugin = ViewPlugin.fromClass(class {
  constructor(view) { this.decorations = this.build(view); }
  update(u) {
    if (u.docChanged || u.viewportChanged || u.startState.field(searchField) !== u.state.field(searchField)) this.decorations = this.build(u.view);
  }
  build(view) {
    const { matches, current, scope } = view.state.field(searchField);
    if (!matches.length && !scope) return Decoration.none;
    const deco = [];
    for (const { from, to } of view.visibleRanges) {
      if (scope) { const a = Math.max(from, scope.from), b = Math.min(to, scope.to); if (b > a) deco.push(scopeMark.range(a, b)); }
      for (let i = firstIndexAtOrAfter(matches, from); i < matches.length && matches[i].from <= to; i++) {
        const m = matches[i];
        if (m.to > m.from) deco.push((i === current ? currentMark : matchMark).range(m.from, m.to));
      }
    }
    return Decoration.set(deco, true);
  }
}, { decorations: v => v.decorations });

// ---------- 마크다운 원문 강조 ----------
const fenceCache = new WeakMap();
function fenceRanges(doc) {
  let r = fenceCache.get(doc);
  if (r) return r;
  r = [];
  let open = 0, n = 0, marker = '';
  for (const it = doc.iterLines(); !it.next().done;) {
    n++;
    const m = /^\s{0,3}(`{3,}|~{3,})/.exec(it.value);
    if (m) {
      if (!open) { open = n; marker = m[1][0]; }
      else if (m[1][0] === marker) { r.push([open, n]); open = 0; }
    }
  }
  if (open) r.push([open, n]);
  fenceCache.set(doc, r);
  return r;
}
function inFence(ranges, n) {
  let lo = 0, hi = ranges.length - 1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; const [a, b] = ranges[mid]; if (n < a) hi = mid - 1; else if (n > b) lo = mid + 1; else return true; }
  return false;
}
const mdLine = {}; for (const c of ['md-h1', 'md-h2', 'md-h3', 'md-h4', 'md-h5', 'md-h6', 'md-quote', 'md-code', 'md-hr']) mdLine[c] = Decoration.line({ class: c });
const listMark = Decoration.mark({ class: 'tok tok-list' });
const mdMark = {}; for (const c of ['md-mark', 'md-list', 'md-strong', 'md-em', 'md-icode', 'md-link']) mdMark[c] = Decoration.mark({ class: c });
const INLINE = [
  [/`[^`\n]+`/g, 'md-icode'],
  [/(\*\*|__)(?=\S)[^\n]*?\S\1/g, 'md-strong'],
  [/(?<![*\w\\])\*(?![\s*])[^*\n]*?[^\s*\\]\*(?!\*)|(?<![_\w\\])_(?![\s_])[^_\n]*?[^\s_\\]_(?![_\w])/g, 'md-em'],
  [/!?\[[^\]\n]+\]\([^)\n]+\)/g, 'md-link']
];
export function mdDecorations(view) {
  const doc = view.state.doc;
  const fences = fenceRanges(doc);
  const deco = [];
  for (const { from, to } of view.visibleRanges) {
    for (let pos = from; pos <= to;) {
      const line = doc.lineAt(pos);
      const t = line.text;
      if (inFence(fences, line.number)) deco.push(mdLine['md-code'].range(line.from));
      else {
        let m;
        if ((m = (settings.looseHeading ? /^(#{1,6})(?:[ \t]+\S|[^#\s])/ : /^(#{1,6})[ \t]+\S/).exec(t))) {
          deco.push(mdLine['md-h' + m[1].length].range(line.from));
        } else if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(t)) deco.push(mdLine['md-hr'].range(line.from));
        else {
          if (/^\s{0,3}>/.test(t)) deco.push(mdLine['md-quote'].range(line.from));
          if ((m = /^(\s*(?:>\s*)*)([-*+]|\d{1,3}[.)])([ \t]|$)/.exec(t))) deco.push(listMark.range(line.from + m[1].length, line.from + m[1].length + m[2].length));
        }
      }
      pos = line.to + 1;
    }
  }
  return Decoration.set(deco, true);
}
const markdownPlugin = ViewPlugin.fromClass(class {
  constructor(v) { this.decorations = mdDecorations(v); }
  update(u) { if (u.docChanged || u.viewportChanged) this.decorations = mdDecorations(u.view); }
}, { decorations: v => v.decorations });

// ---------- 줄 끝(줄바꿈) 표시 ----------
class EolWidget extends WidgetType {
  eq() { return true; }
  toDOM() { const s = document.createElement('span'); s.className = 'cm-eol'; s.textContent = '↵'; s.setAttribute('aria-hidden', 'true'); return s; }
  ignoreEvent() { return true; }
}
const eolWidget = Decoration.widget({ widget: new EolWidget(), side: 1 });
const eolPlugin = ViewPlugin.fromClass(class {
  constructor(v) { this.decorations = this.build(v); }
  update(u) { if (u.docChanged || u.viewportChanged) this.decorations = this.build(u.view); }
  build(v) {
    const doc = v.state.doc, deco = [];
    for (const { from, to } of v.visibleRanges) {
      for (let pos = from; pos <= to;) { const l = doc.lineAt(pos); if (l.number < doc.lines) deco.push(eolWidget.range(l.to)); pos = l.to + 1; }
    }
    return Decoration.set(deco);
  }
}, { decorations: v => v.decorations });


// ---------- 편집 화면 테마(색은 CSS 변수) ----------
const luluTheme = EditorView.theme({
  '&': { height: '100%', backgroundColor: 'var(--bg)', color: 'var(--ink)', fontFamily: 'var(--ed-font)', fontSize: 'var(--ed-size)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'inherit', lineHeight: 'var(--ed-lh)' },
  '.cm-content': { padding: 'var(--ed-pad-top) 0 40vh', maxWidth: 'var(--ed-measure)', marginLeft: 'auto', marginRight: 'auto', caretColor: 'var(--ink)' },
  '.cm-line': { padding: '0 var(--line-pad-r) 0 var(--line-pad-l)' },
  '.cm-gutters': { backgroundColor: 'var(--bg)', color: 'var(--ink-3)', border: 'none', fontFamily: 'var(--font-ui)', fontSize: 'max(11px, calc(var(--ed-size) * .75))', fontVariantNumeric: 'tabular-nums' },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 4px 0 14px', minWidth: '36px' },
  '.cm-activeLine': { backgroundColor: 'var(--active-line)' },
  // 글자를 고르는 동안에는 현재 줄 바탕을 지움(불투명한 현재 줄 바탕이 선택 색을 덮어 같은 줄 선택이 안 보이던 문제)
  '&:has(.cm-selectionBackground) .cm-activeLine': { backgroundColor: 'transparent' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--ink)' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--ink)', borderLeftWidth: '2px' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground': { backgroundColor: 'var(--sel)' },
  '.cm-selectionBackground': { backgroundColor: 'var(--sel-blur)' },
  '.cm-content ::selection': { backgroundColor: 'transparent' },
  '.cm-specialChar': { color: 'var(--err)' },
  '.cm-highlightSpace': { backgroundImage: 'radial-gradient(circle at 50% 58%, var(--ink-3) 0.09em, transparent 0.12em)' },
  '.cm-highlightTab': { backgroundSize: 'auto 100%', opacity: '.6' },
  '.cm-crosshair': { cursor: 'crosshair' }
});

// 선택한 글자의 색(테마의 ‘선택 영역 텍스트’)
const selTextMark = Decoration.mark({ class: 'cm-sel-text' });
const selTextPlugin = ViewPlugin.fromClass(class {
  constructor(v) { this.decorations = this.build(v); }
  update(u) { if (u.selectionSet || u.docChanged || u.viewportChanged || u.focusChanged) this.decorations = this.build(u.view); }
  build(v) {
    const deco = [];
    for (const r of v.state.selection.ranges) {
      if (r.empty) continue;
      for (const vr of v.visibleRanges) { const a = Math.max(r.from, vr.from), b = Math.min(r.to, vr.to); if (b > a) deco.push(selTextMark.range(a, b)); }
    }
    return Decoration.set(deco, true);
  }
}, { decorations: v => v.decorations });

// 들여쓰기 안내선
const indentMark = Decoration.mark({ class: 'cm-indent' });
const indentPlugin = ViewPlugin.fromClass(class {
  constructor(v) { this.decorations = this.build(v); }
  update(u) { if (u.docChanged || u.viewportChanged) this.decorations = this.build(u.view); }
  build(v) {
    const doc = v.state.doc, deco = [];
    for (const { from, to } of v.visibleRanges) {
      for (let pos = from; pos <= to;) {
        const l = doc.lineAt(pos);
        const m = /^[ \t]+/.exec(l.text);
        if (m && m[0].length < l.text.length) deco.push(indentMark.range(l.from, l.from + m[0].length));
        pos = l.to + 1;
      }
    }
    return Decoration.set(deco);
  }
}, { decorations: v => v.decorations });

// ---------- 키맵 ----------
let columnMode = false;
export const setColumnMode = (v) => { columnMode = v; };
export const getColumnMode = () => columnMode;

const REMOVED_KEYS = new Set(['Mod-/', 'Alt-A', 'Shift-Alt-a', 'Mod-i', 'Shift-Mod-\\', 'Mod-Alt-\\', 'Ctrl-m', 'Shift-Alt-m', 'Mod-u', 'Alt-u']);
const editKeymap = [
  { key: 'Tab', run: (v) => {
      const multiline = v.state.selection.ranges.some(r => !r.empty && v.state.doc.lineAt(r.from).number !== v.state.doc.lineAt(r.to).number);
      return multiline ? indentMore(v) : insertTab(v);
    }, shift: indentLess },
  ...defaultKeymap.filter(k => !REMOVED_KEYS.has(k.key) && !REMOVED_KEYS.has(k.mac)),
  ...historyKeymap
];

// 문서 하나의 편집 상태 확장 묶음(설정에 따라 다시 구성)
export function buildExtensions(doc) {
  const s = settings;
  const ext = [
    luluTheme,
    selTextPlugin,
    history({ minDepth: 3000, newGroupDelay: 600 }),
    drawSelection(),
    dropCursor(),
    EditorState.allowMultipleSelections.of(true),
    rectangularSelection({ eventFilter: (e) => columnMode || e.altKey }),
    crosshairCursor({ key: 'Alt' }),
    highlightSpecialChars({ addSpecialChars: /[\u00a0\u3000]/ }),
    EditorState.tabSize.of(s.tabSize),
    indentUnit.of('\t'),
    Prec.high(keymap.of([{ key: 'Tab', run: expandAbbr }])),   // 글 조각 줄임말 + Tab
    Prec.high(keymap.of(paraKeymap)),   // 문단기호 줄: Tab·Shift+Tab으로 단계 바꾸기
    keymap.of(editKeymap),
    bookmarkField, bookmarkLines, searchField, searchPlugin,
    EditorView.contentAttributes.of({ spellcheck: s.spellcheck ? 'true' : 'false', autocorrect: 'off', autocapitalize: 'off', lang: 'ko' }),
  ];
  if (s.lineNumbers) ext.push(lineNumbers({ domEventHandlers: lineNumberHandlers(() => lang) }), gutterTips);   // 줄 번호 누르면 단락·장·본문·한 줄 고르기와 복사
  ext.push(bookmarkGutter);
  if (s.activeLine) ext.push(highlightActiveLine(), highlightActiveLineGutter());
  if (s.wrap) ext.push(EditorView.lineWrapping);
  if (s.showWhitespace) ext.push(highlightWhitespace());
  if (s.showEol) ext.push(eolPlugin);
  if (s.indentGuides) ext.push(indentPlugin);
  const lang = doc ? (doc.lang || 'text') : 'text';
  ext.push(lintExtension(lang));
  ext.push(codeFolding({ placeholderText: '… 접힘' }));   // 목차에서 단락 접기
  if (lang === 'markdown') ext.push(headingFoldGutter);   // 제목 옆 접기 표시(제목 줄에만)
  if (lang === 'text' || lang === 'markdown') ext.push(mergeFieldMarks, colorMarks, meetMarks, paraEnterFilter);
  ext.push(dictGhostField);   // 받아쓰기 미리 보기 글
  ext.push(EditorView.domEventHandlers({
    // Ctrl(맥은 ⌘)+클릭: 링크 열기 — 노션 페이지는 앱 안에서, 나머지는 기본 브라우저
    mousedown(e, view) {
      if (!(e.ctrlKey || e.metaKey) || e.button !== 0 || e.shiftKey || e.altKey) return false;
      const pos = view.posAtCoords({ x: e.clientX, y: e.clientY }); if (pos == null) return false;
      const line = view.state.doc.lineAt(pos), off = pos - line.from;
      let url = null;
      for (const m of line.text.matchAll(/\[[^\]\n]*\]\((https?:\/\/[^)\s]+)\)|https?:\/\/[^\s)<>\]]+/g)) if (off >= m.index && off <= m.index + m[0].length) { url = m[1] || m[0]; break; }
      if (!url) return false;
      e.preventDefault();
      import('./tools/notion.js').then(async (n) => { const c = await import('./core.js'); n.followLink(url, c.activeDoc()); });
      return true;
    },
    paste(e, view) {
      // 붙여넣기 자동 정리(표 붙여넣기는 아래 표 처리로 넘김)
      if (activePreset()) {
        const raw0 = e.clipboardData && e.clipboardData.getData('text/plain');
        const isTable = raw0 && (lang === 'markdown' || lang === 'text') && settings.tablePaste !== false && parseTSV(raw0);
        if (raw0 && !isTable) {
          e.preventDefault();
          const t = raw0.replace(/\r\n?/g, '\n'), sel = view.state.selection.main;
          view.dispatch({ changes: { from: sel.from, to: sel.to, insert: t }, selection: { anchor: sel.from + t.length }, userEvent: 'input.paste', scrollIntoView: true });
          afterPaste(view, sel.from, t.length);
          return true;
        }
      }
      if (settings.tablePaste === false || lang === 'html' || (lang !== 'markdown' && lang !== 'text')) return false;
      const raw = e.clipboardData && e.clipboardData.getData('text/plain');
      const rows = raw && parseTSV(raw);
      if (!rows) return false;
      const md = rowsToMarkdown(rows);
      const sel = view.state.selection.main;
      const line = view.state.doc.lineAt(sel.from);
      const before = sel.from > line.from ? '\n\n' : (line.number > 1 && view.state.doc.line(line.number - 1).text.trim() ? '\n' : '');
      const insert = (lang === 'markdown' ? before + md + '\n' : raw.replace(/\r\n?/g, '\n'));
      e.preventDefault();
      view.dispatch({ changes: { from: sel.from, to: sel.to, insert }, selection: { anchor: sel.from + insert.length }, userEvent: 'input.paste', scrollIntoView: true });
      const from = sel.from;
      if (lang === 'markdown') toast(`엑셀 표(${rows.length}행 ${rows[0].length}열)를 마크다운 표로 바꿨습니다`, { kind: 'ok', action: { label: '원래 글자로', run: () => { const cur = view.state.sliceDoc(from, from + insert.length); if (cur === insert) view.dispatch({ changes: { from, to: from + insert.length, insert: raw.replace(/\r\n?/g, '\n') }, userEvent: 'input.paste' }); } } });
      else toast('탭으로 나뉜 표를 붙여 넣었습니다', { action: { label: '마크다운 표로 바꾸기', run: () => { const cur = view.state.sliceDoc(from, from + insert.length); if (cur === insert) view.dispatch({ changes: { from, to: from + insert.length, insert: before + md + '\n' }, userEvent: 'input.paste' }); } } });
      return true;
    }
  }));
  if (s.mdHighlight && lang !== 'text') ext.push(languageExtension(lang));
  if (s.mdHighlight && lang === 'markdown') ext.push(markdownPlugin);
  return ext;
}
