// 안드로이드 앱(Capacitor) 안에서만 쓰는 연결: 저장·보내기, 클립보드, 뒤로 가기 단추
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { Clipboard } from '@capacitor/clipboard';
import { App } from '@capacitor/app';
import { h, dialog, toast } from './util.js';

// 시험용: window.__lulu_capMock 이 있으면 앱인 것처럼 동작(브라우저 자동 시험에서만 씀)
const MOCK = typeof window !== 'undefined' && window.__lulu_capMock;
export const isCapApp = MOCK ? true : (() => { try { return Capacitor.isNativePlatform(); } catch { return false; } })();
const P = MOCK || { Filesystem, Share, Clipboard, App };

function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
async function freeName(dir, name) {
  const dot = name.lastIndexOf('.'), stem = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : '';
  for (let k = 1; k < 100; k++) {
    const n = k === 1 ? name : `${stem} (${k})${ext}`;
    try { await P.Filesystem.stat({ path: `${dir}/${n}`, directory: Directory.Documents }); } catch { return n; }
  }
  return `${stem}_${Date.now()}${ext}`;
}

// 파일로 저장: ‘문서 폴더에 저장’ 또는 ‘다른 앱으로 보내기(공유)’
export async function capSave(name, bytes, mime = 'application/octet-stream') {
  const choice = await dialog({
    title: '저장',
    body: h('div', h('p', `‘${name}’`), h('p.muted', '문서 폴더(문서/루루에디터)에 저장하거나, 카카오톡·구글 드라이브·메일 같은 다른 앱으로 보낼 수 있습니다.')),
    buttons: [{ label: '취소', value: null }, { label: '다른 앱으로 보내기', value: 'share' }, { label: '문서 폴더에 저장', value: 'docs', primary: true }]
  });
  if (!choice) return false;
  const data = toBase64(bytes);
  try {
    if (choice === 'docs') {
      const dir = '루루에디터';
      const n = await freeName(dir, name);
      await P.Filesystem.writeFile({ path: `${dir}/${n}`, data, directory: Directory.Documents, recursive: true });
      toast(`문서/루루에디터/${n} 에 저장했습니다`, { kind: 'ok', ms: 3500 });
    } else {
      const r = await P.Filesystem.writeFile({ path: name, data, directory: Directory.Cache, recursive: true });
      await P.Share.share({ title: name, files: [r.uri], dialogTitle: '보내기' });
    }
    return true;
  } catch (e) {
    if (/cancel/i.test(String(e && e.message))) return false;
    toast('저장하지 못했습니다: ' + (e.message || e), { kind: 'error' });
    return false;
  }
}
export async function capClipRead() { const r = await P.Clipboard.read(); return r.value || ''; }
export async function capClipWrite(t) { await P.Clipboard.write({ string: String(t) }); }

// 안드로이드 뒤로 가기: 열린 창 → 찾기 막대 → 사이드바 순으로 닫고, 없으면 앱을 내림
export function installBackButton() {
  if (!isCapApp) return;
  P.App.addListener('backButton', () => {
    const esc = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    if (document.querySelector('.modal-back, .pop-menu, .popover')) { esc(); document.querySelectorAll('.pop-menu, .popover').forEach(p => p.remove()); return; }
    const find = document.querySelector('.find-panel:not([hidden])');
    if (find) { esc(); return; }
    P.App.minimizeApp();
  });
}
