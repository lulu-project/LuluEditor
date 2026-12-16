// 받아쓰기 미리 보기 글: 커서 자리에 흐린 글자로 보여 줄 뿐 문서에는 넣지 않음
import { StateEffect, StateField } from '@codemirror/state';
import { Decoration, EditorView, WidgetType } from '@codemirror/view';
export const setDictGhost = StateEffect.define();
class GhostW extends WidgetType {
  constructor(t) { super(); this.t = t; }
  eq(o) { return o.t === this.t; }
  toDOM() { const s = document.createElement('span'); s.className = 'cm-dict-ghost'; s.textContent = ' ' + this.t; s.setAttribute('aria-hidden', 'true'); return s; }
  ignoreEvent() { return true; }
}
export const dictGhostField = StateField.define({
  create: () => Decoration.none,
  update(deco, tr) {
    for (const e of tr.effects) if (e.is(setDictGhost)) return e.value && e.value.text ? Decoration.set([Decoration.widget({ widget: new GhostW(e.value.text), side: 1 }).range(Math.min(e.value.pos, tr.state.doc.length))]) : Decoration.none;
    return tr.docChanged ? Decoration.none : deco;
  },
  provide: (f) => EditorView.decorations.from(f)
});
