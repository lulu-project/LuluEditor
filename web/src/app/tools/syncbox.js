// 백업 폴더 연동: 구글 드라이브(데스크톱용 Google Drive)처럼 컴퓨터마다 같은 내용이 맞춰지는 폴더를 골라 두면
// 열린 문서(저장 안 한 새 문서 포함)·그림·설정을 주기적으로 그 폴더의 LuluEditor/<컴퓨터 이름>/ 에 써 두고,
// 다른 컴퓨터에서 ‘다른 컴퓨터 작업 불러오기’로 꺼내 씀. 인터넷이 끊겨도 폴더에 먼저 써 두고, 드라이브 프로그램이 연결되면 올림.
import { strToU8, strFromU8 } from 'fflate';
import { settings, saveSettings, idb } from '../store.js';
import { native } from '../native.js';
import { h, dialog, toast } from '../util.js';
import { app, getText, newUntitled } from '../core.js';
import { packLulu } from './assets.js';

const VERSION_KEY = 'lulu-sync/1';
const safeName = (s) => String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').trim().slice(0, 80) || '이름없음';
export const deviceName = () => safeName(settings.syncDevice || state.host || '이 컴퓨터');
const state = { host: '', last: 0, lastHash: '', busy: false, timer: 0, dirHandle: null, label: '' };
export const syncState = state;

// ---------- 저장소(설치판: 폴더 경로, 웹: 고른 폴더 핸들) ----------
const backend = {
  async ready() {
    if (native && native.syncInfo) { const i = await native.syncInfo(); state.host = i.host || ''; state.label = i.root || ''; return !!i.root; }
    if (!state.dirHandle) { try { state.dirHandle = await idb.get('syncDir'); } catch {} }
    if (!state.dirHandle) return false;
    state.label = state.dirHandle.name;
    try { const p = await state.dirHandle.queryPermission({ mode: 'readwrite' }); return p === 'granted'; } catch { return false; }
  },
  async dir(parts, create) {
    let d = await state.dirHandle.getDirectoryHandle('LuluEditor', { create: true });
    for (const p of parts) d = await d.getDirectoryHandle(p, { create });
    return d;
  },
  async write(rel, bytes) {
    if (native && native.syncWrite) { const r = await native.syncWrite(rel, bytes); if (r !== true) throw new Error((r && r.error) || '쓰기 실패'); return; }
    const parts = rel.split('/'), name = parts.pop(), d = await this.dir(parts, true);
    const fh = await d.getFileHandle(name, { create: true }); const w = await fh.createWritable(); await w.write(bytes); await w.close();
  },
  async read(rel) {
    if (native && native.syncRead) { const b = await native.syncRead(rel); return b ? new Uint8Array(b) : null; }
    try { const parts = rel.split('/'), name = parts.pop(), d = await this.dir(parts, false); return new Uint8Array(await (await (await d.getFileHandle(name)).getFile()).arrayBuffer()); } catch { return null; }
  },
  async list(rel) {
    if (native && native.syncList) return native.syncList(rel);
    try { const d = await this.dir(rel ? rel.split('/') : [], false); const out = []; for await (const [name, hd] of d.entries()) { let mtime = 0; if (hd.kind === 'file') { try { mtime = (await hd.getFile()).lastModified; } catch {} } out.push({ name, dir: hd.kind === 'directory', mtime }); } return out; } catch { return []; }
  }
};

// ---------- 백업 내용 ----------
const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => { const b = atob(s); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
const SECRET = /key|token|secret|password|apikey/i;
function snapshot() {
  const docs = app.docs.map(d => {
    const assets = {};
    for (const [n, a] of Object.entries(d.assets || {})) assets[n] = { type: a.type, b64: b64(a.bytes) };
    return { id: d.id, name: d.name, path: d.path || '', lang: d.lang, untitled: !!d.untitled, dirty: !!d.dirty, text: getText(d), assets };
  });
  const st = {}; for (const [k, v] of Object.entries(settings)) if (!SECRET.test(k) && k !== 'syncDevice') st[k] = v;
  return { format: VERSION_KEY, app: '루루에디터', device: deviceName(), savedAt: new Date().toISOString(), docs, settings: st };
}
const hashStr = (s) => { let x = 0; for (let i = 0; i < s.length; i++) x = (x * 31 + s.charCodeAt(i)) | 0; return x.toString(36) + ':' + s.length; };
const p2 = (n) => String(n).padStart(2, '0');

export async function backupNow({ quiet = false, force = false } = {}) {
  if (state.busy) return false;
  if (!(await backend.ready())) { if (!quiet) toast('백업 폴더가 정해지지 않았습니다 — 파일 > 백업 폴더(구글 드라이브) 설정', { kind: 'warn', ms: 4000 }); return false; }
  state.busy = true;
  try {
    const snap = snapshot();
    const body = JSON.stringify({ ...snap, savedAt: '' });
    const hs = hashStr(body);
    if (!force && hs === state.lastHash) { state.last = Date.now(); return true; }
    const dev = deviceName(), now = new Date();
    const json = strToU8(JSON.stringify(snap));
    await backend.write(`${dev}/session.json`, json);
    await backend.write(`${dev}/기록/session_${now.getFullYear()}${p2(now.getMonth() + 1)}${p2(now.getDate())}.json`, json);
    // 저장 안 한 문서는 사람이 바로 열어 볼 수 있게 낱개 파일로도
    for (const d of app.docs) {
      if (!(d.dirty || d.untitled)) continue;
      const base = safeName(d.name.replace(/\.[^.]+$/, '')), hasA = d.assets && Object.keys(d.assets).length;
      const ext = hasA ? 'lulu' : (/\.(md|markdown|txt|html?)$/i.exec(d.name) || [, d.lang === 'markdown' ? 'md' : 'txt'])[1];
      await backend.write(`${dev}/임시문서/${base}.${ext}`, hasA ? packLulu(getText(d), d) : strToU8(getText(d)));
    }
    state.lastHash = hs; state.last = Date.now(); settings.syncLastAt = state.last; saveSettings();
    if (!quiet) toast(`백업했습니다 — ${state.label || '백업 폴더'} / LuluEditor / ${dev} (문서 ${snap.docs.length}개)`, { kind: 'ok', ms: 3200 });
    return true;
  } catch (e) {
    if (!quiet) toast('백업하지 못했습니다: ' + (e.message || e) + ' — 폴더를 다시 골라 보세요', { kind: 'error', ms: 5000 });
    return false;
  } finally { state.busy = false; }
}

// ---------- 자동 백업 ----------
export function startAutoSync() {
  clearInterval(state.timer);
  state.timer = setInterval(() => {
    if (!settings.syncOn) return;
    const every = (settings.syncEvery || 5) * 60000;
    if (Date.now() - state.last >= every) backupNow({ quiet: true });
  }, 30000);
  const kick = () => { if (settings.syncOn && Date.now() - state.last > 20000) backupNow({ quiet: true }); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) kick(); });
  window.addEventListener('blur', kick);
  // 시작할 때 다른 컴퓨터에 더 최근 작업이 있으면 알려 줌
  setTimeout(async () => {
    if (!settings.syncOn || !(await backend.ready())) return;
    const devs = await listDevices();
    const mine = deviceName(), newer = devs.filter(d => d.name !== mine && d.savedAt && Date.parse(d.savedAt) > (settings.syncLastAt || 0));
    if (newer.length) { const n = newer[0]; toast(`다른 컴퓨터 ‘${n.name}’에 더 최근 작업이 있습니다 (${fmtWhen(n.savedAt)}, 문서 ${n.count}개)`, { ms: 9000, action: { label: '불러오기', run: () => restoreDialog() } }); }
  }, 2500);
}
const fmtWhen = (iso) => { const d = new Date(iso); return `${d.getMonth() + 1}/${d.getDate()} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };

// ---------- 불러오기 ----------
async function readSession(dev) {
  const b = await backend.read(`${dev}/session.json`); if (!b) return null;
  try { const j = JSON.parse(strFromU8(b)); return j && j.format === VERSION_KEY ? j : null; } catch { return null; }
}
export async function listDevices() {
  const out = [];
  for (const e of await backend.list('')) {
    if (!e.dir) continue;
    const s = await readSession(e.name); if (!s) continue;
    out.push({ name: e.name, savedAt: s.savedAt, count: s.docs.length, session: s });
  }
  return out.sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt));
}
export async function restoreDialog() {
  if (!(await backend.ready())) { const ok = await setupDialog(); if (!ok) return; }
  const devs = await listDevices();
  if (!devs.length) { toast('백업 폴더에 아직 백업이 없습니다 — 다른 컴퓨터에서 ‘지금 백업’을 먼저 해 보세요', { kind: 'warn', ms: 4500 }); return; }
  const mine = deviceName();
  let cur = devs.find(d => d.name !== mine) || devs[0];
  const picked = new Set(); let withSettings = false;
  const body = h('div.sy-wrap');
  const draw = () => {
    body.replaceChildren(
      h('div.sy-devs', ...devs.map(d => h('button.sy-dev' + (d === cur ? '.on' : ''), { type: 'button', onclick: () => { cur = d; picked.clear(); draw(); } }, h('b', d.name + (d.name === mine ? ' (이 컴퓨터)' : '')), h('small', `${fmtWhen(d.savedAt)} · 문서 ${d.count}개`)))),
      h('div.sy-docs', ...cur.session.docs.map((x, i) => h('label.sy-doc', h('input', { type: 'checkbox', checked: picked.has(i), onchange: (e) => { e.target.checked ? picked.add(i) : picked.delete(i); } }),
        h('span', x.name), h('small.muted', `${x.untitled ? '새 문서' : x.dirty ? '저장 안 한 고침' : '저장됨'} · ${x.text.length.toLocaleString()}자${Object.keys(x.assets || {}).length ? ' · 그림 ' + Object.keys(x.assets).length : ''}${x.path ? ' · ' + x.path : ''}`)))),
      h('div.inline', h('button.btn.small', { type: 'button', onclick: () => { cur.session.docs.forEach((_, i) => picked.add(i)); draw(); } }, '모두 고르기'),
        h('label.check', h('input', { type: 'checkbox', checked: withSettings, onchange: (e) => { withSettings = e.target.checked; } }), h('span', '설정(테마·글꼴·도구 막대 등)도 가져오기'))),
      h('p.muted.small', '고른 문서는 새 탭으로 열립니다(원래 파일과 연결되지 않은 사본). 고친 뒤 원하는 곳에 저장하세요.'));
  };
  draw();
  const ok = await dialog({ title: '다른 컴퓨터 작업 불러오기', className: 'sy-dialog', body, buttons: [{ label: '취소', value: false }, { label: '고른 문서 열기', value: true, primary: true }] });
  if (!ok) return;
  let n = 0;
  for (const i of [...picked].sort((a, b) => a - b)) {
    const x = cur.session.docs[i];
    const d = newUntitled(x.text, x.name);
    if (x.assets && Object.keys(x.assets).length) { d.assets = {}; for (const [k, a] of Object.entries(x.assets)) d.assets[k] = { type: a.type, bytes: unb64(a.b64) }; const { persistAssets } = await import('./assets.js'); persistAssets(d); }
    n++;
  }
  if (withSettings && cur.session.settings) {
    for (const [k, v] of Object.entries(cur.session.settings)) if (!/^sync/.test(k) && !SECRET.test(k)) settings[k] = v;
    saveSettings(); const { applySettings } = await import('../appearance.js'); applySettings();
  }
  toast(`${cur.name}의 문서 ${n}개를 열었습니다${withSettings ? ' · 설정도 가져옴' : ''}`, { kind: 'ok', ms: 3500 });
}

// ---------- 설정 창 ----------
export async function setupDialog() {
  let info = { root: null, host: '', drives: [] };
  if (native && native.syncInfo) info = await native.syncInfo();
  else { await backend.ready(); info.root = state.dirHandle ? state.dirHandle.name : null; }
  state.host = info.host || state.host;
  const body = h('div.sy-wrap');
  const draw = () => {
    body.replaceChildren(
      h('div.mg-line', h('b', '백업 폴더'), h('span.sy-path', info.root || '아직 없음'),
        h('button.btn.small' + (info.root ? '' : '.primary'), { type: 'button', onclick: pick }, info.root ? '다른 폴더 고르기…' : '폴더 고르기…')),
      info.drives && info.drives.length && !info.root ? h('div.sy-hint', h('span', '이 컴퓨터의 구글 드라이브 폴더:'), ...info.drives.map(d => h('button.btn.small', { type: 'button', onclick: () => useRoot(d) }, d + ' 쓰기'))) : null,
      h('label.pr-name', h('span', '이 컴퓨터 이름'), h('input.field', { type: 'text', value: settings.syncDevice || info.host || '', placeholder: '예: 연구실 윈도우, 맥민', onchange: (e) => { settings.syncDevice = e.target.value.trim(); saveSettings(); } })),
      h('label.check', h('input', { type: 'checkbox', checked: !!settings.syncOn, onchange: (e) => { settings.syncOn = e.target.checked; saveSettings(); if (e.target.checked) backupNow({ quiet: true }); } }), h('span', '자동 백업')),
      h('div.mg-line', h('b', '간격'), h('div.seg', [[1, '1분'], [5, '5분'], [10, '10분'], [30, '30분']].map(([v, l]) => h('button.seg-btn', { type: 'button', role: 'radio', 'aria-checked': String((settings.syncEvery || 5) === v), onclick: () => { settings.syncEvery = v; saveSettings(); draw(); } }, l)))),
      h('p.muted.small', settings.syncLastAt ? `마지막 백업: ${new Date(settings.syncLastAt).toLocaleString('ko-KR')}` : '아직 백업하지 않았습니다'),
      h('div.inline', h('button.btn.small', { type: 'button', onclick: () => backupNow({ force: true }) }, '지금 백업'), h('button.btn.small', { type: 'button', onclick: () => restoreDialog() }, '다른 컴퓨터 작업 불러오기…')),
      h('p.muted.small', '구글 드라이브 데스크톱 프로그램(Google Drive for desktop)을 깔면 생기는 ‘내 드라이브’ 안의 폴더를 고르세요. 루루에디터는 그 폴더의 LuluEditor/컴퓨터 이름/ 에 열린 문서(저장 안 한 새 문서·그림 포함)와 설정을 써 두고, 드라이브 프로그램이 인터넷이 될 때 올립니다. 다른 컴퓨터에서도 같은 드라이브 폴더를 고르면 서로의 작업을 불러올 수 있습니다. 하루 한 벌씩 ‘기록’ 폴더에도 남습니다. API 키 같은 비밀 값은 넣지 않습니다.'));
  };
  const useRoot = async (root) => {
    if (native && native.syncSet) { info.root = await native.syncSet(root); }
    settings.syncOn = true; saveSettings(); state.lastHash = ''; draw(); await backupNow({ force: true });
  };
  const pick = async () => {
    if (native && native.syncPick) { const r = await native.syncPick((info.drives || [])[0]); if (r) await useRoot(r); return; }
    if (!window.showDirectoryPicker) { toast('이 브라우저는 폴더 고르기를 지원하지 않습니다 — 크롬·엣지나 설치판을 쓰세요', { kind: 'warn', ms: 4500 }); return; }
    try { const dh = await window.showDirectoryPicker({ id: 'lulu-sync', mode: 'readwrite' }); state.dirHandle = dh; await idb.set('syncDir', dh); info.root = dh.name; settings.syncOn = true; saveSettings(); state.lastHash = ''; draw(); await backupNow({ force: true }); } catch {}
  };
  draw();
  await dialog({ title: '백업 폴더 (구글 드라이브 연동)', className: 'sy-dialog', body, buttons: [{ label: '닫기', value: true, primary: true }] });
  return !!info.root;
}
