// 작업 묶음: 함께 여는 파일들을 이름 붙여 저장해 두고 한 번에 열기·닫기
import { h, dialog, toast, promptBox } from '../util.js';
import { app, openHandle, ensurePerm, closeDoc, emit } from '../core.js';
import { idb } from '../store.js';
import { toStorable, fromStorable } from '../native.js';
import { uid } from './jsonio.js';

async function load() { return ((await idb.get('worksets').catch(() => null)) || []).map(w => ({ ...w, files: w.files.map(f => ({ ...f, handle: fromStorable(f.handle) })) })); }
async function save(list) { await idb.set('worksets', list.map(w => ({ ...w, files: w.files.map(f => ({ ...f, handle: toStorable(f.handle) })) }))); emit('worksets'); }

export async function saveWorkset() {
  const files = app.docs.filter(d => d.handle).map(d => ({ name: d.name, path: d.path || (d.handle && d.handle.path) || null, handle: d.handle }));
  const skipped = app.docs.filter(d => !d.handle).length;
  if (!files.length) { toast('저장된 파일이 열려 있지 않습니다. 새 문서는 먼저 저장해야 묶음에 넣을 수 있습니다.', { kind: 'warn', ms: 4000 }); return; }
  const name = await promptBox('작업 묶음으로 저장', `이름 (열린 파일 ${files.length}개${skipped ? `, 저장 안 된 새 문서 ${skipped}개는 빠짐` : ''})`, '');
  if (!name || !name.trim()) return;
  const list = await load();
  const old = list.find(w => w.name === name.trim());
  if (old) { old.files = files; old.t = Date.now(); } else list.unshift({ id: uid('ws'), name: name.trim(), files, t: Date.now() });
  await save(list);
  toast(`작업 묶음 ‘${name.trim()}’에 파일 ${files.length}개를 저장했습니다`, { kind: 'ok' });
}
export async function openWorkset(w, { closeOthers = false } = {}) {
  if (closeOthers) for (const d of [...app.docs]) if (!(await closeDoc(d))) return;
  let ok = 0, miss = [];
  for (const f of w.files) {
    if (app.docs.some(d => (f.path && (d.path === f.path || (d.handle && d.handle.path === f.path))))) { ok++; continue; }
    try {
      if (!(await ensurePerm(f.handle, 'read'))) { miss.push(f.name); continue; }
      await f.handle.getFile();
      await openHandle(f.handle, { path: f.path, activate: false }); ok++;
    } catch { miss.push(f.name); }
  }
  toast(`‘${w.name}’ 파일 ${ok}개를 열었습니다${miss.length ? ` · 찾지 못함: ${miss.join(', ')}` : ''}`, { kind: miss.length ? 'warn' : 'ok', ms: 4000 });
}
export async function worksetDialog() {
  let list = await load();
  const body = h('div.ws-wrap');
  let closeOthers = false;
  const draw = () => body.replaceChildren(
    list.length ? h('div.ws-list', list.map(w => h('div.ws-row',
      h('div.ws-main', h('b', w.name), h('small.muted', `파일 ${w.files.length}개 · ${new Date(w.t).toLocaleDateString('ko-KR')}`), h('div.ws-files', w.files.map(f => f.name).join(' · '))),
      h('button.btn.small.primary', { type: 'button', onclick: async () => { document.querySelector('.ws-dialog .modal-buttons .btn')?.click(); await openWorkset(w, { closeOthers }); } }, '열기'),
      h('button.btn.small', { type: 'button', onclick: async () => { const n = await promptBox('이름 바꾸기', '새 이름', w.name); if (n && n.trim()) { w.name = n.trim(); await save(list); draw(); } } }, '이름'),
      h('button.btn.small', { type: 'button', onclick: async () => { list = list.filter(x => x !== w); await save(list); draw(); } }, '지우기')))) : h('p.muted', '저장된 작업 묶음이 없습니다. 함께 쓰는 파일들을 열어 두고 ‘지금 탭을 묶음으로 저장’을 누르세요.'),
    h('label.check', h('input', { type: 'checkbox', checked: closeOthers, onchange: (e) => { closeOthers = e.target.checked; } }), h('span', '열 때 지금 탭은 모두 닫기')));
  draw();
  const r = await dialog({ title: '작업 묶음', className: 'ws-dialog', body, buttons: [{ label: '닫기', value: false }, { label: '지금 탭을 묶음으로 저장…', value: 'save', primary: true }] });
  if (r === 'save') saveWorkset();
}
