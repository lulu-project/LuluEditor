import * as core from './app/core.js';
import { startAutoSave } from './app/core.js';
import { buildUI, initialRender } from './app/ui.js';
import { installKeys, applySettings, runCommand, commands } from './app/commands.js';
import * as find from './app/find.js';
import { settings, saveSettings } from './app/store.js';
import { chooseTheme } from './app/appearance.js';

import { toast } from './app/util.js';
import { isCapApp, installBackButton } from './app/capapp.js';
window.addEventListener('unhandledrejection', (e) => { console.error(e.reason); toast('오류가 발생했습니다: ' + ((e.reason && e.reason.message) || e.reason), { kind: 'error', ms: 6000 }); });
window.addEventListener('error', (e) => { if (e.message) toast('오류가 발생했습니다: ' + e.message, { kind: 'error', ms: 6000 }); });

async function start() {
  // 안드로이드 앱·휴대폰: 휴대폰용 표시, 뒤로 가기, 자주 쓰는 단추를 앞으로(처음 한 번)
  const phone = isCapApp || (matchMedia('(pointer: coarse)').matches && matchMedia('(max-width: 760px)').matches);
  if (isCapApp) { document.documentElement.classList.add('cap-app'); installBackButton(); }
  if (phone && !settings.capOrderApplied) {
    const first = ['pasteReplace', 'mdStrip', 'blankDel', 'joinAll', 'copyAll', 'export', 'preview', 'undo', 'redo', 'open', 'save', 'new'];
    settings.toolbarOrder = [...first, ...settings.toolbarOrder.filter(id => !first.includes(id))];
    settings.capOrderApplied = true;
    saveSettings();
  }
  applySettings();
  buildUI(document.getElementById('app'));
  core.app.panes.push(core.createPane());
  installKeys();
  let restored = false;
  try { restored = await core.restoreSession(); } catch (e) { console.error(e); }
  initialRender();
  core.startWatching();
  startAutoSave();
  document.body.classList.add('ready');
  // 자동 검증용 진입점
  window.lulu = { core, find, runCommand, commands, settings, keyfile: () => import('./app/dictation/keyfile.js') };
  // 설치판: 파일 탐색기에서 더블클릭하거나 ‘연결 프로그램’으로 연 파일
  if (window.luluNative) {
    const { NativeHandle } = await import('./app/native.js');
    const openPaths = async (paths) => { for (const p of paths || []) await core.openHandle(new NativeHandle(p)); };
    window.luluNative.onOpenFiles(openPaths);
    openPaths(await window.luluNative.pending());
  }
  window.__lulu_choose = (id) => { chooseTheme(id); core.emit('settings'); };
  window.__lulu_apply = () => { applySettings(); core.emit('layout'); };
  window.__lulu_png = async () => { const { previewPngBlob } = await import('./app/preview.js'); return previewPngBlob(core.app.panes[core.app.focused]); };
}
start();
