// 문서 속 그림: 문서마다 그림 파일을 함께 들고 있다가(.lulu로 저장하면 한 파일에 같이 들어감)
// 본문에는 ![그림 1](assets/그림1.png)처럼 적고, 미리보기·발표·PDF·HWPX·워드·PPTX에서 실제 그림으로 보임
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { idb } from '../store.js';
import { toast } from '../util.js';

export const ASSET_DIR = 'assets/';
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp' };
const extOf = (type, name) => { const e = (/\.([a-z0-9]+)$/i.exec(name || '') || [])[1]; if (e && MIME[e.toLowerCase()]) return e.toLowerCase(); return ({ 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg', 'image/bmp': 'bmp' })[type] || 'png'; };
export const hasAssets = (doc) => !!(doc && doc.assets && Object.keys(doc.assets).length);
export const isLuluName = (name) => /\.lulu$/i.test(name || '');

// ---------- 보관(세션 복구용) ----------
export async function persistAssets(doc) { try { await idb.set('assets:' + doc.id, doc.assets || {}); } catch {} }
export async function restoreAssets(doc) { try { const a = await idb.get('assets:' + doc.id); if (a && typeof a === 'object') { doc.assets = {}; for (const [k, v] of Object.entries(a)) doc.assets[k] = { type: v.type, bytes: v.bytes instanceof Uint8Array ? v.bytes : new Uint8Array(v.bytes) }; } } catch {} }

// ---------- 그림 더하기 ----------
function freeName(doc, ext, base = '그림') {
  doc.assets = doc.assets || {};
  let n = Object.keys(doc.assets).length + 1, name;
  do { name = `${base}${n}.${ext}`; n++; } while (doc.assets[name]);
  return name;
}
export async function addAsset(doc, bytes, type, origName) {
  const ext = extOf(type, origName);
  const base = origName ? origName.replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 40) || '그림' : '그림';
  let name = origName ? `${base}.${ext}` : freeName(doc, ext);
  doc.assets = doc.assets || {};
  if (doc.assets[name]) name = freeName(doc, ext, base);
  doc.assets[name] = { type: MIME[ext] || type || 'image/png', bytes };
  urlCache.delete(doc.id + '/' + name);
  await persistAssets(doc);
  return name;
}
// 커서 자리에 그림 넣기(여러 개면 줄마다)
export async function insertImages(view, doc, files, at = null) {
  const links = [];
  for (const f of files) {
    const bytes = new Uint8Array(await f.arrayBuffer());
    const name = await addAsset(doc, bytes, f.type, f.name && !/^image\.\w+$/i.test(f.name) ? f.name : null);
    links.push(`![${name.replace(/\.[^.]+$/, '')}](${ASSET_DIR}${encodeURI(name)})`);
  }
  if (!links.length) return;
  const pos = at ?? view.state.selection.main.head;
  const line = view.state.doc.lineAt(pos);
  const before = line.text.slice(0, pos - line.from).trim() ? '\n\n' : '';
  const after = '\n';
  const ins = before + links.join('\n\n') + after;
  view.dispatch({ changes: { from: pos, to: at == null ? view.state.selection.main.to : pos, insert: ins }, selection: { anchor: pos + ins.length }, userEvent: 'input' });
  view.focus();
  toast(`그림 ${links.length}개를 넣었습니다 — 그림까지 함께 저장하려면 ‘루루 문서(.lulu)’로 저장하세요`, { kind: 'ok', ms: 3500 });
}

// ---------- 주소 풀기 ----------
const urlCache = new Map();
export function assetOf(doc, src) {
  if (!doc || !doc.assets || !src) return null;
  let s = String(src).trim().replace(/^<|>$/g, '').replace(/^\.\//, '');
  if (!s.startsWith(ASSET_DIR)) return null;
  try { s = decodeURI(s); } catch {}
  const name = s.slice(ASSET_DIR.length);
  return doc.assets[name] ? { name, ...doc.assets[name] } : null;
}
export function assetUrl(doc, src) {
  const a = assetOf(doc, src); if (!a) return null;
  const key = doc.id + '/' + a.name;
  if (!urlCache.has(key)) urlCache.set(key, URL.createObjectURL(new Blob([a.bytes], { type: a.type })));
  return urlCache.get(key);
}
// HTML 안의 src="assets/…"를 실제 그림 주소로
export function rewriteAssetSrc(html, doc) {
  if (!hasAssets(doc) || !/assets\//.test(html)) return html;
  return html.replace(/(<img\b[^>]*?\bsrc=")([^"]+)(")/g, (m, a, src, c) => { const u = assetUrl(doc, src.replace(/&amp;/g, '&')); return u ? a + u + c : m; });
}

// ---------- .lulu 파일(zip): document.md + assets/* + lulu.json ----------
export function packLulu(text, doc) {
  const z = { 'lulu.json': strToU8(JSON.stringify({ format: 'lulu-doc', version: 1, app: '루루에디터', savedAt: new Date().toISOString(), lang: 'markdown', assets: Object.keys(doc.assets || {}) }, null, 1)), 'document.md': strToU8(text) };
  if (doc.notion) z['notion.json'] = strToU8(JSON.stringify(doc.notion));
  for (const [name, a] of Object.entries(doc.assets || {})) z[ASSET_DIR + name] = [a.bytes, { level: /png|jpe?g|gif|webp/.test(a.type) ? 0 : 6 }];
  return zipSync(z, { level: 6 });
}
export function unpackLulu(bytes) {
  const z = unzipSync(bytes);
  const main = z['document.md'] || z[Object.keys(z).find(k => /\.md$/i.test(k)) || ''];
  if (!main) throw new Error('루루 문서가 아닙니다(document.md 없음)');
  const assets = {};
  for (const [k, v] of Object.entries(z)) if (k.startsWith(ASSET_DIR) && v.length) { const name = k.slice(ASSET_DIR.length); assets[name] = { type: MIME[extOf('', name)] || 'application/octet-stream', bytes: v }; }
  let notion = null;
  try { if (z['notion.json']) { notion = JSON.parse(strFromU8(z['notion.json'])); if (!notion || !notion.id) notion = null; } } catch {}
  return { text: strFromU8(main).replace(/\r\n?/g, '\n'), assets, notion };
}
export const imageFilesOf = (dt) => [...((dt && dt.files) || [])].filter(f => /^image\//.test(f.type) || /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(f.name || ''));
