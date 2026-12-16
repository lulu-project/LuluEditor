// 워드 템플릿: 내 .docx·.dotx의 스타일(제목·본문 글꼴과 크기)과 용지·여백으로 워드 만들기
import { settings, saveSettings, idb } from '../store.js';
import { h, dialog, toast } from '../util.js';
import { readDocxTemplate } from '../export/docx.js';

export async function docxTemplate() {
  if (!settings.docxUseCustom) return null;
  const t = await idb.get('docxTemplate').catch(() => null);
  return t && t.bytes ? new Uint8Array(t.bytes) : null;
}
export async function docxSettingsDialog() {
  const body = h('div.px-wrap');
  const draw = async () => {
    const t = await idb.get('docxTemplate').catch(() => null);
    let info = null; if (t && t.bytes) { try { info = readDocxTemplate(new Uint8Array(t.bytes)); } catch {} }
    const seg = h('div.seg', [[false, '루루에디터 기본 모양'], [true, t ? `내 템플릿: ${t.name}` : '내 템플릿(아직 없음)']].map(([v, l]) => h('button.seg-btn', { type: 'button', role: 'radio', 'aria-checked': String(!!settings.docxUseCustom === v), disabled: v && !t, onclick: () => { settings.docxUseCustom = v; saveSettings(); draw(); } }, l)));
    body.replaceChildren(
      h('div.mg-line', h('b', '워드 모양'), seg),
      h('div.inline',
        h('button.btn.small', { type: 'button', onclick: () => { const inp = h('input', { type: 'file', accept: '.docx,.dotx', style: { display: 'none' } }); inp.onchange = async () => { const f = inp.files && inp.files[0]; inp.remove(); if (!f) return; const b = new Uint8Array(await f.arrayBuffer()); try { readDocxTemplate(b); } catch (e) { toast('템플릿으로 쓸 수 없는 파일입니다: ' + e.message, { kind: 'error' }); return; } await idb.set('docxTemplate', { name: f.name, bytes: b }); settings.docxUseCustom = true; saveSettings(); toast(`‘${f.name}’을 워드 템플릿으로 넣었습니다`, { kind: 'ok' }); draw(); }; document.body.append(inp); inp.click(); } }, '내 템플릿 넣기(.docx·.dotx)…'),
        t ? h('button.btn.small', { type: 'button', onclick: async () => { await idb.set('docxTemplate', null); settings.docxUseCustom = false; saveSettings(); draw(); } }, '내 템플릿 지우기') : null),
      info ? h('p.muted.small', `가져오는 것: 스타일(본문·제목 1~${info.heading.filter(Boolean).length || 0}) · 용지 ${info.page.w ? Math.round(info.page.w / 56.69) + '×' + Math.round(info.page.h / 56.69) + 'mm' : '기본'} · 여백`) : null,
      h('p.muted.small', '회사·기관 워드 서식(.docx)이나 서식 파일(.dotx)을 넣으면 그 파일의 ‘제목 1~6’·‘표준(본문)’ 스타일, 용지 크기·여백으로 워드를 만듭니다. 한국어 워드의 스타일 이름도 알아봅니다. 머리글·바닥글과 표지는 아직 옮겨 오지 않습니다.'));
  };
  await draw();
  await dialog({ title: '워드 템플릿', className: 'px-dialog', body, buttons: [{ label: '닫기', value: true, primary: true }] });
}
