// 노션 연동: 노션 페이지를 루루 문서로 가져오고, 고친 곳만 노션에 다시 올림
// 노션 API는 브라우저 안에서 바로 부를 수 없어(CORS) 설치판에서만 동작. 연결 키는 운영체제 암호 저장소에만 둠.
import { native } from '../native.js';
import { h, dialog, toast } from '../util.js';
import { app, activeDoc, activateDoc, getText, newUntitled, dispatchToDoc, persistSoon, emit } from '../core.js';
import { addAsset, ASSET_DIR, assetOf } from './assets.js';
import { blocksToLulu, imagesIn, urlKey, normRaw, luluToNotion, planPush, pageIdOf } from './notionmd.js';

const mock = () => (typeof window !== 'undefined' && window.__lulu_notionMock) || null;
export const notionAvailable = () => !!(mock() || (native && native.notionCall));

// ---------- API ----------
async function call(method, path, body, upload) {
  let r;
  if (mock()) r = await mock()(method, path, body, upload);
  else if (native && native.notionCall) r = await native.notionCall(method, path, body || null, upload || null);
  else throw new Error('노션 연동은 설치판(윈도우·맥)에서만 됩니다 — 브라우저는 노션에 바로 연결할 수 없습니다');
  if (r && r.ok !== false && (!r.status || r.status < 300)) return r.json;
  const st = r ? r.status : 0, msg = (r && r.json && r.json.message) || (r && r.error) || '';
  if (st === 401 || (r && r.error === 'no-token')) throw new Error('노션 연결 키가 없거나 맞지 않습니다 — ‘노션 연결 설정’에서 키를 다시 넣어 주세요');
  if (st === 403) throw new Error('이 페이지를 고칠 권한이 없습니다 — 노션 연결의 ‘콘텐츠 업데이트’ 권한을 켜 주세요');
  if (st === 404) throw new Error('페이지를 찾지 못했습니다 — 노션에서 그 페이지(또는 상위 페이지)의 ⋯ › 연결에 루루에디터 연결을 추가해 주세요');
  if (st === 429) throw new Error('노션 요청이 너무 잦습니다 — 잠시 뒤 다시 해 주세요');
  if (!st) throw new Error('노션에 연결하지 못했습니다 — 인터넷 연결을 확인해 주세요' + (msg ? ` (${msg})` : ''));
  throw new Error(`노션 오류 ${st}${msg ? ': ' + msg : ''}`);
}
const titleOf = (page) => { const p = Object.values((page && page.properties) || {}).find(v => v && v.type === 'title'); return p ? p.title.map(t => t.plain_text).join('') : ''; };
async function fetchBytes(url) {
  if (native && native.netFetch && !mock()) { const r = await native.netFetch(url); if (!r || !r.ok) return null; return { bytes: r.bytes instanceof Uint8Array ? r.bytes : new Uint8Array(r.bytes), type: r.type || '' }; }
  try { const r = await fetch(url); if (!r.ok) return null; return { bytes: new Uint8Array(await r.arrayBuffer()), type: r.headers.get('content-type') || '' }; } catch { return null; }
}

import { persistNotion } from './notionstore.js';

// 노션 원문 → 루루 글(그림은 내려받아 문서 안에 넣음; 이미 받은 그림은 다시 받지 않음)
async function convert(doc, raw, imgMap) {
  const map = { ...(imgMap || {}) };
  let fail = 0;
  for (const im of imagesIn(raw)) {
    const k = urlKey(im.url);
    if (map[k] && assetOf(doc, map[k])) continue;
    const got = await fetchBytes(im.url);
    if (!got) { fail++; continue; }
    const fname = (decodeURIComponent(k.split('/').pop() || '') || '').replace(/[^\w가-힣.\-]+/g, '_');
    const name = await addAsset(doc, got.bytes, got.type.split(';')[0] || 'image/png', /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(fname) ? fname : null);
    map[k] = ASSET_DIR + encodeURI(name);
  }
  const r = blocksToLulu(raw, { image: (url) => map[urlKey(url)] || url });
  return { ...r, imgMap: map, imgFail: fail };
}
async function fetchPage(id) {
  const page = await call('GET', `/v1/pages/${id}`);
  const md = await call('GET', `/v1/pages/${id}/markdown`);
  return { page, md };
}

// ---------- 가져오기 ----------
export async function pullPage(input, { into = null } = {}) {
  const id = pageIdOf(input);
  if (!id) { toast('노션 페이지 주소나 아이디가 아닙니다', { kind: 'warn' }); return null; }
  const t = toast('노션 페이지를 가져오는 중…', { ms: 60000 });
  try {
    const { page, md } = await fetchPage(id);
    const title = titleOf(page) || '노션 페이지';
    const doc = into || newUntitled('', safe(title) + '.md');
    const cv = await convert(doc, md.markdown || '', into && into.notion && into.notion.imgMap);
    doc.notion = { id, url: page.url || '', title, edited: page.last_edited_time || '', raw: md.markdown || '', text: cv.text, chunks: cv.chunks, imgMap: cv.imgMap, pulledAt: Date.now(), parentId: parentOf(page), from: (into && into.notion && into.notion.from) || null };
    dispatchToDoc(doc, { changes: { from: 0, to: getText(doc).length, insert: cv.text }, userEvent: 'input.notion' });
    await persistNotion(doc); persistSoon(); emit('tabs'); emit('status');
    t && t.remove && t.remove();
    const notes = [];
    if (md.truncated || (md.unknown_block_ids || []).length) notes.push('일부 블록은 가져오지 못했습니다(너무 크거나 연결 권한 밖)');
    if (cv.imgFail) notes.push(`그림 ${cv.imgFail}개를 내려받지 못했습니다`);
    toast(`노션 ‘${title}’을 가져왔습니다` + (notes.length ? ' — ' + notes.join(', ') : '') + (into ? ' (Ctrl+Z로 되돌릴 수 있습니다)' : ''), { kind: notes.length ? 'warn' : 'ok', ms: 4500 });
    return doc;
  } catch (e) { t && t.remove && t.remove(); toast(e.message, { kind: 'error', ms: 6000 }); return null; }
}
const parentOf = (page) => (page && page.parent && page.parent.type === 'page_id' && page.parent.page_id) || null;

// ---------- 링크 따라가기(브라우저처럼): 노션 페이지 링크를 누르면 그 페이지를 루루 문서로 엶 ----------
export const isNotionUrl = (u) => /^https?:\/\/([\w-]+\.)?notion\.(so|site|com)\//i.test(String(u)) && !!pageIdOf(u);
export async function openNotionPage(input, { from = null } = {}) {
  const id = pageIdOf(input); if (!id) return null;
  const cur = activeDoc(), pv = cur && cur.preview;   // 미리보기로 보고 있었으면 들어간 페이지도 미리보기로
  let doc = app.docs.find(d => d.notion && d.notion.id === id);   // 이미 열려 있으면 그 탭으로
  if (doc) activateDoc(doc); else doc = await pullPage(id);
  if (doc && pv && doc.preview !== pv) { doc.preview = pv; emit('preview'); emit('tabs'); }
  if (doc && doc.notion && from && from !== id && doc.notion.from !== from) { doc.notion.from = from; persistNotion(doc); }
  emit('status');
  return doc;
}
// 문서 속 링크를 눌렀을 때: 노션 페이지면 앱 안에서, 아니면 기본 브라우저에서
export function followLink(href, fromDoc) {
  if (isNotionUrl(href) && notionAvailable()) { openNotionPage(href, { from: fromDoc && fromDoc.notion ? fromDoc.notion.id : null }); return true; }
  window.open(href, '_blank', 'noopener'); return false;
}
export function notionBack(doc = activeDoc()) { if (doc && doc.notion && doc.notion.from) return openNotionPage(doc.notion.from); }
export function notionUp(doc = activeDoc()) { if (doc && doc.notion && doc.notion.parentId) return openNotionPage(doc.notion.parentId, { from: doc.notion.id }); toast('상위 페이지가 없거나 연결 권한 밖입니다', { kind: 'info' }); }
// 이 문서에 든 노션 페이지 링크들(하위 페이지·언급)
export function notionLinksIn(doc) {
  const seen = new Set(), out = [];
  for (const m of getText(doc).matchAll(/(?<!!)\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g)) { if (!isNotionUrl(m[2])) continue; const id = pageIdOf(m[2]); if (seen.has(id) || (doc.notion && doc.notion.id === id)) continue; seen.add(id); out.push({ id, title: m[1].replace(/^[📄🗂]\s*/u, ''), url: m[2] }); }
  return out;
}
const safe = (s) => String(s).replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').trim().slice(0, 80) || '노션 페이지';

// 다시 가져오기(노션 쪽 최신 내용으로)
export async function refreshFromNotion(doc = activeDoc()) {
  if (!doc || !doc.notion) { toast('노션에서 가져온 문서가 아닙니다 — ‘노션 페이지 가져오기’로 먼저 가져오세요', { kind: 'warn' }); return; }
  if (getText(doc) !== doc.notion.text) {
    const v = await dialog({ title: '노션에서 다시 가져오기', body: '이 문서에 아직 노션에 올리지 않은 고친 내용이 있습니다.\n노션 내용으로 바꾸면 고친 내용은 Ctrl+Z로만 되돌릴 수 있습니다.',
      buttons: [{ label: '새 탭으로 가져오기', value: 'tab' }, { label: '노션 내용으로 바꾸기', value: 'replace', danger: true }, { label: '그만두기', value: null, primary: true }] });
    if (!v) return;
    if (v === 'tab') { await pullPage(doc.notion.id); return; }
  }
  await pullPage(doc.notion.id, { into: doc });
}

// ---------- 올리기 ----------
export async function pushToNotion(doc = activeDoc()) {
  if (!doc) return;
  if (!notionAvailable()) { toast('노션 연동은 설치판(윈도우·맥)에서만 됩니다', { kind: 'warn', ms: 4000 }); return; }
  if (!doc.notion) return pushAsNewPage(doc);
  const local = getText(doc);
  const t = toast('노션에 올리는 중…', { ms: 60000 });
  try {
    const n = doc.notion;
    const fresh = (await call('GET', `/v1/pages/${n.id}/markdown`)).markdown || '';
    const changedThere = normRaw(fresh) !== normRaw(n.raw);
    const newImgs = [];
    const ctx = { localImage: (src, alt) => { const a = assetOf(doc, src); if (!a) return `[그림: ${alt || src}]`; const tag = `[[루루그림:${newImgs.length + 1}]]`; newImgs.push({ tag, a, alt }); return tag; } };
    const plan = planPush({ raw: n.raw, text: n.text, chunks: n.chunks }, local, fresh, ctx);
    if (!plan.edits.length && !plan.warnings.length) { t && t.remove && t.remove(); toast(changedThere ? '올릴 고친 내용이 없습니다 — 노션 쪽은 그사이 바뀌었으니 ‘노션에서 다시 가져오기’를 하세요' : '올릴 고친 내용이 없습니다', { kind: 'info', ms: 4000 }); return; }
    if (changedThere) {
      t && t.remove && t.remove();
      const v = await dialog({ title: '노션에서도 바뀌었습니다', body: '가져온 뒤 노션 페이지도 누군가 고쳤습니다.\n내가 고친 부분만 올리고, 노션 쪽에서 같은 곳을 고쳤다면 그 부분은 건너뜁니다.',
        buttons: [{ label: '노션 내용 새 탭으로 보기', value: 'tab' }, { label: '고친 부분만 올리기', value: 'go', primary: true }, { label: '그만두기', value: null }] });
      if (v === 'tab') { await pullPage(n.id); return; }
      if (v !== 'go') return;
    }
    const warnings = [...plan.warnings];
    const whole = plan.edits.find(e => e.replace != null);
    if (whole) await call('PATCH', `/v1/pages/${n.id}/markdown`, { type: 'replace_content', replace_content: { new_str: whole.replace } });
    const eds = plan.edits.filter(e => e.replace == null);
    for (let i = 0; i < eds.length; i += 100) {
      const r = await call('PATCH', `/v1/pages/${n.id}/markdown`, { type: 'update_content', update_content: { content_updates: eds.slice(i, i + 100).map(e => ({ old_str: e.old_str, new_str: e.new_str })) } });
      for (const w of (r && r.warnings) || []) warnings.push('노션: ' + (w.message || w.code));
    }
    const up = newImgs.length ? await uploadImages(n.id, newImgs) : { warn: [], done: [] };
    warnings.push(...up.warn);
    // 새 기준으로 다시 맞춤(노션 모양과 글이 어긋나지 않게). 방금 올린 그림은 다시 받지 않고 내 그림과 짝지음
    const { page, md } = await fetchPage(n.id);
    const cv = await convert(doc, md.markdown || '', pairUploaded(md.markdown || '', n.imgMap, up.done));
    doc.notion = { ...n, raw: md.markdown || '', text: cv.text, chunks: cv.chunks, imgMap: cv.imgMap, edited: page.last_edited_time || '', title: titleOf(page) || n.title, pushedAt: Date.now() };
    let reshaped = false;
    if (cv.text !== getText(doc)) { dispatchToDoc(doc, { changes: { from: 0, to: getText(doc).length, insert: cv.text }, userEvent: 'input.notion' }); reshaped = true; }
    await persistNotion(doc); persistSoon();
    t && t.remove && t.remove();
    const cnt = eds.length + (whole ? 1 : 0);
    if (warnings.length) await dialog({ title: '노션에 올렸습니다 — 확인할 것', body: h('div', h('p', `${cnt}곳을 올렸습니다. 아래는 올리지 않았거나 확인이 필요한 부분입니다.`), h('ul', ...warnings.map(w => h('li', w)))), buttons: [{ label: '확인', value: true, primary: true }] });
    else toast(`노션에 ${cnt}곳을 올렸습니다` + (reshaped ? ' — 노션 모양에 맞춰 글을 다시 맞췄습니다(Ctrl+Z로 되돌릴 수 있음)' : ''), { kind: 'ok', ms: 4500 });
  } catch (e) { t && t.remove && t.remove(); toast(e.message, { kind: 'error', ms: 6000 }); }
}

// 새로 넣은 그림: 자리 표시 글을 먼저 올린 뒤, 그 자리 다음에 그림 블록을 붙이고 자리 표시를 지움
async function uploadImages(pageId, imgs) {
  const warn = [], done = [];
  let blocks = null;
  for (const im of imgs) {
    try {
      const fu = await call('POST', '/v1/file_uploads', { filename: im.a.name, content_type: im.a.type });
      await call('POST', `/v1/file_uploads/${fu.id}/send`, null, { name: im.a.name, type: im.a.type, bytes: im.a.bytes });
      if (!blocks) blocks = await listChildren(pageId);
      const ph = blocks.find(b => b.type === 'paragraph' && (b.paragraph.rich_text || []).map(x => x.plain_text).join('').trim() === im.tag);
      if (!ph) { warn.push(`그림 ‘${im.a.name}’의 자리를 찾지 못해 노션에 넣지 못했습니다(표·목록 안의 그림은 노션에서 직접 넣어 주세요)`); continue; }
      await call('PATCH', `/v1/blocks/${pageId}/children`, { children: [{ type: 'image', image: { type: 'file_upload', file_upload: { id: fu.id }, caption: im.alt ? [{ type: 'text', text: { content: im.alt } }] : [] } }], position: { type: 'after_block', after_block: { id: ph.id } } });
      await call('DELETE', `/v1/blocks/${ph.id}`);
      done.push(im);
    } catch (e) { warn.push(`그림 ‘${im.a.name}’ 올리기 실패: ${e.message}`); }
  }
  return { warn, done };
}
// 올린 뒤 노션 원문에 새로 생긴 그림 주소를 올린 순서대로 내 그림과 짝지음
function pairUploaded(raw, imgMap, done) {
  const map = { ...(imgMap || {}) };
  const fresh = imagesIn(raw).map(i => urlKey(i.url)).filter(k => !map[k]);
  if (done.length && fresh.length === done.length) fresh.forEach((k, i) => { map[k] = ASSET_DIR + encodeURI(done[i].a.name); });
  return map;
}
async function listChildren(id) {
  const out = []; let cur = null;
  for (let k = 0; k < 20; k++) {
    const r = await call('GET', `/v1/blocks/${id}/children?page_size=100` + (cur ? `&start_cursor=${cur}` : ''));
    out.push(...(r.results || []));
    if (!r.has_more) break; cur = r.next_cursor;
  }
  return out;
}

// 노션과 이어지지 않은 문서 → 고른 상위 페이지 아래 새 페이지로
async function pushAsNewPage(doc) {
  const parent = await pickPage({ title: '노션에 새 페이지로 올리기', hint: '새 페이지를 둘 상위 페이지를 고르세요. 루루에디터 연결이 추가된 페이지만 보입니다.', action: '이 페이지 아래에 올리기' });
  if (!parent) return;
  const t = toast('노션에 새 페이지를 만드는 중…', { ms: 60000 });
  try {
    const text = getText(doc);
    const newImgs = [];
    const md = luluToNotion(text, { localImage: (src, alt) => { const a = assetOf(doc, src); if (!a) return `[그림: ${alt || src}]`; const tag = `[[루루그림:${newImgs.length + 1}]]`; newImgs.push({ tag, a, alt }); return tag; } });
    const title = doc.name.replace(/\.[^.]+$/, '');
    const page = await call('POST', '/v1/pages', { parent: { page_id: parent.id }, properties: { title: { title: [{ text: { content: title } }] } }, markdown: md });
    const up = newImgs.length ? await uploadImages(page.id, newImgs) : { warn: [], done: [] };
    const warnings = up.warn;
    t && t.remove && t.remove();
    // 이 문서를 새 페이지와 이어 둠
    const got = await fetchPage(page.id);
    const cv = await convert(doc, got.md.markdown || '', pairUploaded(got.md.markdown || '', {}, up.done));
    doc.notion = { id: page.id, url: page.url || got.page.url || '', title, edited: got.page.last_edited_time || '', raw: got.md.markdown || '', text: cv.text, chunks: cv.chunks, imgMap: cv.imgMap, pulledAt: Date.now() };
    if (cv.text !== getText(doc)) dispatchToDoc(doc, { changes: { from: 0, to: getText(doc).length, insert: cv.text }, userEvent: 'input.notion' });
    await persistNotion(doc); persistSoon(); emit('status');
    if (warnings.length) await dialog({ title: '노션 페이지를 만들었습니다 — 확인할 것', body: h('ul', ...warnings.map(w => h('li', w))) });
    else toast(`노션 ‘${parent.title}’ 아래에 ‘${title}’ 페이지를 만들었습니다. 이제부터 이 문서는 그 페이지와 이어집니다`, { kind: 'ok', ms: 5000 });
  } catch (e) { t && t.remove && t.remove(); toast(e.message, { kind: 'error', ms: 6000 }); }
}

// ---------- 페이지 고르기(검색) ----------
async function searchPages(q) {
  const r = await call('POST', '/v1/search', { query: q || undefined, filter: { property: 'object', value: 'page' }, sort: { timestamp: 'last_edited_time', direction: 'descending' }, page_size: 30 });
  return (r.results || []).filter(p => p.object === 'page' && !p.in_trash && !p.archived).map(p => ({ id: p.id, title: titleOf(p) || '제목 없음', url: p.url || '', edited: p.last_edited_time || '', icon: p.icon && p.icon.type === 'emoji' ? p.icon.emoji : '📄' }));
}
function pickPage({ title, hint, action, allowUrl = false }) {
  return new Promise(async (resolve) => {
    let chosen = null, list = [], timer = 0;
    const listEl = h('div.nt-list', { role: 'listbox' });
    const status = h('p.muted.small.nt-status', '불러오는 중…');
    const input = h('input.field.nt-q', { type: 'search', placeholder: allowUrl ? '페이지 제목으로 찾기 또는 노션 주소 붙여 넣기' : '페이지 제목으로 찾기', 'aria-label': '노션 페이지 찾기',
      oninput: () => { clearTimeout(timer); timer = setTimeout(run, 350); } });
    const draw = () => {
      listEl.replaceChildren(...list.map(p => h('button.nt-item' + (chosen && chosen.id === p.id ? '.on' : ''), { type: 'button', role: 'option', 'aria-selected': String(!!(chosen && chosen.id === p.id)),
        onclick: () => { chosen = p; draw(); }, ondblclick: () => { chosen = p; box && box._close(p); } },
        h('span.nt-ico', p.icon), h('span.nt-title', p.title), h('span.nt-when', p.edited ? new Date(p.edited).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' }) : ''))));
    };
    const run = async () => {
      const q = input.value.trim();
      if (allowUrl && pageIdOf(q) && /notion|^[0-9a-f-]{32,36}$/i.test(q)) { chosen = { id: pageIdOf(q), title: '붙여 넣은 주소의 페이지', url: q }; list = [{ ...chosen, icon: '🔗', edited: '' }]; status.textContent = '이 주소의 페이지를 가져옵니다'; draw(); return; }
      status.textContent = '찾는 중…';
      try { list = await searchPages(q); chosen = list[0] || null; status.textContent = list.length ? `${list.length}개` + (list.length >= 30 ? ' (더 있으면 제목으로 찾아 보세요)' : '') : '찾은 페이지가 없습니다 — 노션에서 그 페이지의 ⋯ › 연결에 루루에디터 연결을 추가했는지 확인하세요'; }
      catch (e) { list = []; status.textContent = e.message; }
      draw();
    };
    let box = null;
    const v = await dialog({ title, className: 'nt-dialog', wide: true, body: h('div', h('p.muted.small', hint), input, status, listEl),
      onOpen: (b) => { box = b; run(); }, buttons: [{ label: '그만두기', value: null }, { label: action, value: () => chosen, primary: true }] });
    resolve(v || null);
  });
}

export async function importDialog() {
  if (!notionAvailable()) return setupDialog();
  if (!(await hasToken())) { const ok = await setupDialog(); if (!ok) return; }
  const p = await pickPage({ title: '노션 페이지 가져오기', hint: '가져올 페이지를 고르세요(두 번 누르면 바로 가져옴). 노션 주소를 붙여 넣어도 됩니다. 그림은 문서 안에 내려받아 ‘루루 문서(.lulu)’로 저장하면 함께 남습니다.', action: '가져오기', allowUrl: true });
  if (p) await pullPage(p.id);
}

// ---------- 연결 설정 ----------
async function hasToken() { if (mock()) return true; try { return !!(native && native.notionHasToken && await native.notionHasToken()); } catch { return false; } }
export async function setupDialog() {
  if (!notionAvailable()) {
    await dialog({ title: '노션 연결', body: '노션 연동은 설치판(윈도우·맥)에서만 됩니다.\n노션은 브라우저 안의 프로그램이 바로 연결하는 것을 막아 두어서, 웹판(HTML 파일)에서는 쓸 수 없습니다.\n웹판에서는 노션 페이지의 ⋯ › 내보내기 › 마크다운으로 받은 파일을 열면 됩니다.' });
    return false;
  }
  let has = await hasToken();
  const status = h('p.small.nt-status', has ? '연결 키가 저장되어 있습니다' : '아직 연결 키가 없습니다');
  const input = h('input.field', { type: 'password', placeholder: has ? '바꿀 때만 새 키를 붙여 넣으세요' : 'ntn_… 로 시작하는 키를 붙여 넣으세요', autocomplete: 'off', spellcheck: false, 'aria-label': '노션 연결 키' });
  const test = async () => {
    status.textContent = '확인하는 중…';
    try { const me = await call('GET', '/v1/users/me'); const ws = me && me.bot && me.bot.workspace_name; status.textContent = `연결됨 — ${ws ? `‘${ws}’ 워크스페이스, ` : ''}연결 이름 ‘${(me && me.name) || '루루에디터'}’`; }
    catch (e) { status.textContent = e.message; }
  };
  const save = async () => {
    const v = input.value.trim(); if (!v) return;
    if (!/^(ntn_|secret_)\w{20,}/.test(v)) { status.textContent = '노션 연결 키 모양이 아닙니다(ntn_ 또는 secret_ 로 시작)'; return; }
    await native.secretSet('notion.token', v); input.value = ''; has = true; await test();
  };
  const body = h('div.nt-setup',
    h('ol.nt-steps',
      h('li', '노션 개발자 페이지(notion.so/profile/integrations)에서 ‘새 연결’을 만듭니다. 종류는 ‘내부’, 이름은 ‘루루에디터’로 합니다.'),
      h('li', '권한에서 ‘콘텐츠 읽기’, ‘콘텐츠 업데이트’, ‘콘텐츠 입력’을 켭니다.'),
      h('li', '‘내부 연결 시크릿’ 키를 복사해 아래에 붙여 넣고 저장합니다.'),
      h('li', '노션에서 쓸 페이지(또는 그 상위 페이지)를 열고 ⋯ › 연결 › 루루에디터를 추가합니다. 추가한 페이지와 그 아래 페이지만 보입니다.')),
    h('div.inline', input, h('button.btn.small.primary', { type: 'button', onclick: save }, '저장'), h('button.btn.small', { type: 'button', onclick: test, disabled: !has }, '연결 확인')),
    status,
    h('p.muted.small', '키는 이 컴퓨터의 운영체제 암호 저장소에만 두고, 백업·구글 드라이브 동기화에는 넣지 않습니다. 다른 컴퓨터에서는 키를 한 번 더 넣어 주세요. 노션과 주고받는 것은 가져오기·올리기를 누를 때뿐입니다.'));
  await dialog({ title: '노션 연결 설정', className: 'nt-dialog', body, buttons: [{ label: '닫기', value: true, primary: true }] });
  return await hasToken();
}

// 상태 줄·메뉴에서 쓰는 짧은 설명
export function notionLabel(doc) {
  if (!doc || !doc.notion) return '';
  return getText(doc) === doc.notion.text ? '노션과 같음' : '노션에 안 올린 고친 내용 있음';
}
