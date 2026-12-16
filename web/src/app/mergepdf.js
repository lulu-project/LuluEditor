// 여러 문서(TXT·MD·코드 등 글자 파일)를 순서를 정해 PDF 하나 또는 TXT 하나로 묶기
import { app, getText, readDocData, newUntitled, saveDoc, openSaved } from './core.js';
import { stripMarkdown } from '../engine/texttools.js';
import { settings, saveSettings } from './store.js';
import { native } from './native.js';
import { h, dialog, toast } from './util.js';
import { icon } from './icons.js';
import { langOfName, LANG_INFO } from './syntax.js';
import { buildMergedHtml, printHtmlWeb, printColorPicker } from './preview.js';

let seq = 0;
const kindLabel = (lang) => lang === 'markdown' ? '마크다운' : lang === 'text' ? '텍스트' : lang === 'html' ? 'HTML' : ((LANG_INFO[lang] && LANG_INFO[lang].label) || lang);
const today = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`; };

export async function mergePdfDialog(startFmt = 'pdf') {
  let fmt = startFmt === 'txt' ? 'txt' : 'pdf';
  // 처음 목록: 지금 열린 문서(비어 있지 않은 것)
  const items = app.docs.filter(d => getText(d).trim()).map(d => ({ id: ++seq, name: d.name, lang: d.lang, text: getText(d), from: '탭', on: true }));
  const opt = { newPage: true, nameTitles: false, toc: false, pageNumbers: true, ...(settings.mergePdfOpts || {}) };
  const topt = { sep: 'name', stripMd: false, out: 'tab', ...(settings.mergeTxtOpts || {}) };
  const list = h('div.mg-list', { role: 'list', 'aria-label': '묶을 문서 순서' });
  const count = h('span.muted.mg-count');
  let dragId = null;

  async function addFiles(files) {
    let n = 0;
    for (const f of files) {
      if (/\.(pdf|hwpx?|docx?|xlsx?|pptx?|zip|png|jpe?g|gif|webp|mp[34]|wav|m4a|exe|dmg)$/i.test(f.name)) { toast(`‘${f.name}’은 글자 파일이 아니라 넣지 않았습니다`, { kind: 'warn' }); continue; }
      const data = await readDocData(f);
      if (!data) continue;
      items.push({ id: ++seq, name: f.name, lang: langOfName(f.name), text: data.text, from: '파일', on: true }); n++;
    }
    if (n) draw();
  }
  const move = (id, to) => { const i = items.findIndex(x => x.id === id); if (i < 0 || to < 0 || to >= items.length) return; const [x] = items.splice(i, 1); items.splice(to, 0, x); draw(); };

  function draw() {
    list.replaceChildren(...(items.length ? items.map((it, i) => {
      const row = h('div.mg-row' + (it.on ? '' : '.off'), { role: 'listitem', draggable: true, 'data-id': it.id },
        h('span.mg-grip', { title: '끌어서 순서 바꾸기', 'aria-hidden': 'true' }, '⋮⋮'),
        h('span.mg-no', String(i + 1)),
        h('input', { type: 'checkbox', checked: it.on, 'aria-label': it.name + ' 넣기', onchange: (e) => { it.on = e.target.checked; draw(); } }),
        h('span.mg-name', { title: it.name }, it.name),
        h('span.mg-kind', kindLabel(it.lang)),
        h('span.mg-from', it.from),
        h('button.icon-btn', { type: 'button', title: '위로', 'aria-label': it.name + ' 위로', disabled: i === 0, onclick: () => move(it.id, i - 1) }, icon('arrowUp', 15)),
        h('button.icon-btn', { type: 'button', title: '아래로', 'aria-label': it.name + ' 아래로', disabled: i === items.length - 1, onclick: () => move(it.id, i + 1) }, icon('arrowDown', 15)),
        h('button.icon-btn', { type: 'button', title: '목록에서 빼기', 'aria-label': it.name + ' 빼기', onclick: () => { items.splice(i, 1); draw(); } }, icon('x', 15)));
      row.addEventListener('dragstart', (e) => { dragId = it.id; row.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(it.id)); });
      row.addEventListener('dragend', () => { dragId = null; row.classList.remove('dragging'); list.querySelectorAll('.drop-before,.drop-after').forEach(x => x.classList.remove('drop-before', 'drop-after')); });
      row.addEventListener('dragover', (e) => {
        if (dragId == null) return;
        e.preventDefault();
        const r = row.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2;
        list.querySelectorAll('.drop-before,.drop-after').forEach(x => x.classList.remove('drop-before', 'drop-after'));
        row.classList.add(after ? 'drop-after' : 'drop-before');
      });
      row.addEventListener('drop', (e) => {
        if (dragId == null) return;
        e.preventDefault(); e.stopPropagation();
        const r = row.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2;
        const from = items.findIndex(x => x.id === dragId); let to = items.findIndex(x => x.id === it.id) + (after ? 1 : 0);
        if (from < to) to--;
        move(dragId, to);
      });
      return row;
    }) : [h('div.mg-empty', '묶을 문서가 없습니다. ‘파일 추가…’를 누르거나 파일을 여기로 끌어다 놓으세요.')]));
    const on = items.filter(x => x.on).length;
    count.textContent = `${on}개를 이 순서대로 묶습니다`;
  }
  // 파일을 목록에 끌어다 놓기
  list.addEventListener('dragover', (e) => { if (dragId == null && e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); list.classList.add('drop-files'); } });
  list.addEventListener('dragleave', () => list.classList.remove('drop-files'));
  list.addEventListener('drop', (e) => { if (dragId != null || !e.dataTransfer.files.length) return; e.preventDefault(); e.stopPropagation(); list.classList.remove('drop-files'); addFiles([...e.dataTransfer.files]); });

  const pick = () => {
    const inp = h('input', { type: 'file', multiple: true, style: { display: 'none' } });
    inp.onchange = () => { const fs = [...(inp.files || [])]; inp.remove(); addFiles(fs); };
    document.body.append(inp); inp.click();
  };
  const chk = (key, label, hint, o = opt) => h('label.check', h('input', { type: 'checkbox', checked: !!o[key], onchange: (e) => { o[key] = e.target.checked; } }), h('span', label, hint ? h('small', ' — ' + hint) : null));
  const radio = (name, val, label, o) => h('label.mg-radio', h('input', { type: 'radio', name, checked: o[name] === val, onchange: () => { o[name] = val; } }), h('span', label));
  const optsBox = h('div.mg-opts');
  const fmtSeg = h('div.seg.mg-fmt', { role: 'radiogroup', 'aria-label': '묶는 형식' });
  const okLabel = () => fmt === 'pdf' ? 'PDF로 묶기' : 'TXT로 묶기';
  function drawOpts() {
    fmtSeg.replaceChildren(...[['pdf', 'PDF 하나로'], ['txt', 'TXT 하나로']].map(([v, l]) => h('button.seg-btn', { type: 'button', role: 'radio', 'aria-checked': String(fmt === v), onclick: () => { fmt = v; drawOpts(); const b = document.querySelector('.mg-dialog .modal-buttons .btn.primary'); if (b) b.textContent = okLabel(); } }, l)));
    optsBox.replaceChildren(...(fmt === 'pdf' ? [
      chk('newPage', '문서마다 새 쪽에서 시작'),
      chk('nameTitles', '문서 앞에 파일 이름 넣기', '어느 파일인지 쪽 위에 작게 표시'),
      chk('toc', '맨 앞에 목차 쪽 넣기', '각 문서의 첫 제목(없으면 파일 이름)'),
      native && native.pdfHtml ? chk('pageNumbers', '쪽 번호 넣기', '쪽 아래 가운데 “3 / 12”') : h('p.muted.small', '쪽 번호는 인쇄 창의 ‘머리글과 바닥글’을 켜면 들어갑니다.'),
      h('div.mg-line', h('b', '색'), printColorPicker()),
      native && native.pdfHtml ? h('label.check', h('input', { type: 'checkbox', checked: !!settings.openAfterExport, onchange: (e) => { settings.openAfterExport = e.target.checked; saveSettings(); } }), h('span', '저장한 뒤 바로 열기')) : null
    ] : [
      h('div.mg-line', h('b', '문서 사이'), radio('sep', 'name', '파일 이름 줄 (===== 이름 =====)', topt), radio('sep', 'line', '구분선 (────)', topt), radio('sep', 'blank', '빈 줄만', topt)),
      chk('stripMd', '마크다운 문서는 MD 기호를 지우고 넣기', '# ** - 같은 표시를 빼고 글자만 (MD 지우기와 같음)', topt),
      h('div.mg-line', h('b', '묶은 결과'), radio('out', 'tab', '새 탭으로 열기 (확인 뒤 Ctrl+S로 저장)', topt), radio('out', 'file', '바로 파일로 저장', topt))
    ]));
  }

  draw(); drawOpts();
  for (;;) {
    const ok = await dialog({
      title: '여러 문서를 하나로 묶기', className: 'mg-dialog', wide: true,
      body: h('div.mg-wrap',
        fmtSeg,
        h('div.mg-top', h('button.btn.small', { type: 'button', onclick: pick }, icon('folderOpen', 15), h('span', '파일 추가…')),
          h('button.btn.small', { type: 'button', onclick: () => { items.sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true })); draw(); } }, '이름순 정렬'), count),
        list,
        h('p.muted.small', '줄을 끌거나 ↑↓ 단추로 순서를 바꿉니다. 체크를 끄면 목록에는 두고 묶을 때만 뺍니다.'),
        optsBox),
      buttons: [{ label: '취소', value: false }, { label: okLabel(), value: true, primary: true }]
    });
    if (!ok) return;
    const chosen = items.filter(x => x.on);
    if (!chosen.length) { toast('묶을 문서를 하나 이상 고르세요', { kind: 'warn' }); continue; }
    if (fmt === 'txt') {
      settings.mergeTxtOpts = { ...topt }; saveSettings();
      const first = chosen[0].name.replace(/\.[^.]+$/, '');
      const name = chosen.length > 1 ? `${first}_외${chosen.length - 1}건_묶음_${today()}.txt` : `${first}.txt`;
      const text = mergeText(chosen, topt);
      const d = newUntitled(text, name);
      if (topt.out === 'file' && d) await saveDoc(d, { saveAs: true });
      else toast(`${chosen.length}개 문서를 새 탭 하나로 묶었습니다 — Ctrl+S로 저장하세요`, { kind: 'ok', ms: 4000 });
      return;
    }
    settings.mergePdfOpts = { newPage: opt.newPage, nameTitles: opt.nameTitles, toc: opt.toc, pageNumbers: opt.pageNumbers }; saveSettings();
    const first = chosen[0].name.replace(/\.[^.]+$/, '');
    const outName = chosen.length > 1 ? `${first}_외${chosen.length - 1}건_묶음_${today()}.pdf` : `${first}.pdf`;
    let html;
    try { html = await buildMergedHtml(chosen, { title: outName.replace(/\.pdf$/, ''), newPage: opt.newPage, nameTitles: opt.nameTitles, toc: opt.toc }); }
    catch (e) { toast('PDF로 묶을 내용을 만들지 못했습니다: ' + (e.message || e), { kind: 'error' }); return; }
    if (native && native.pdfHtml) {
      try { const p = await native.pdfHtml(html, outName, { pageNumbers: opt.pageNumbers }); if (p) { toast(`${chosen.length}개 문서를 PDF 하나로 저장했습니다: ${p.split(/[\\/]/).pop()}`, { kind: 'ok', ms: 4000 }); if (settings.openAfterExport) openSaved(p); } }
      catch (e) { toast('PDF로 저장하지 못했습니다: ' + (e.message || e), { kind: 'error' }); }
    } else await printHtmlWeb(html, true);
    return;
  }
}

// 글자 파일 묶기: 문서마다 끝의 빈 줄을 정리하고 고른 구분으로 이어 붙임
export function mergeText(items, { sep = 'name', stripMd = false } = {}) {
  const parts = items.map(it => {
    let t = String(it.text || '').replace(/\r\n?/g, '\n');
    if (stripMd && it.lang === 'markdown') t = stripMarkdown(t);
    return t.replace(/^\n+/, '').replace(/\s+$/, '');
  });
  if (sep === 'name') return parts.map((t, i) => `===== ${items[i].name} =====\n\n${t}`).join('\n\n\n') + '\n';
  if (sep === 'line') return parts.join('\n\n' + '─'.repeat(40) + '\n\n') + '\n';
  return parts.join('\n\n') + '\n';
}
