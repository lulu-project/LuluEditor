// 시험용 가짜 노션 API (브라우저·Node 둘 다에서 씀)
// 페이지 본문은 '확장 마크다운' 문자열로 들고 있고, 그림 주소의 서명(sig)은 읽을 때마다 바뀜
(function (root) {
  function createNotionMock(imgBase) {
    let sig = 100, nextId = 1;
    const log = [];
    const P1 = '1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d', P2 = '2b2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d', P3 = '3c3c3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d';
    const U = (id) => 'https://www.notion.so/' + id.replace(/-/g, '');
    const pages = {
      [P1]: { title: '주간 회의', md: [
        '# 주간 회의 {color="blue"}',
        '참석: <mention-user url="user://1">김민준</mention-user>',
        '## 안건',
        '- 첫째 안건 <span color="red">중요</span>',
        '- 둘째 안건',
        '![구조도](' + imgBase + '/img/orig/diagram.png?sig=SIG)',
        '<callout icon="💡" color="gray_bg">',
        '\t메모는 여기에',
        '</callout>',
        '<table header-row="true">',
        '\t<tr>', '\t\t<td>항목</td>', '\t\t<td>값</td>', '\t</tr>',
        '\t<tr>', '\t\t<td>예산</td>', '\t\t<td>3억</td>', '\t</tr>',
        '</table>',
        '<page url="' + U(P3) + '">하위 페이지</page>',
        '마지막 문단'].join('\n'), edited: '2026-12-01T09:00:00.000Z', parent: null },
      [P2]: { title: '루루 메모함', md: '모아 두는 곳', edited: '2026-11-20T09:00:00.000Z', parent: null },
      [P3]: { title: '하위 페이지', md: '## 세부 내용\n하위 페이지 본문\n관련: <mention-page url="' + U(P2) + '">루루 메모함</mention-page>', edited: '2026-11-25T09:00:00.000Z', parent: P1 },
    };
    const uploads = {};
    const pageObj = (id) => ({ object: 'page', id, url: 'https://www.notion.so/' + id.replace(/-/g, ''), last_edited_time: pages[id].edited, parent: pages[id].parent ? { type: 'page_id', page_id: pages[id].parent } : { type: 'workspace', workspace: true }, icon: { type: 'emoji', emoji: '📝' }, properties: { '이름': { type: 'title', title: [{ plain_text: pages[id].title }] } } });
    const out = (id) => pages[id].md.replace(/([?&])sig=SIG/g, (m, c) => c + 'sig=' + (sig++));
    const touch = (id) => { pages[id].edited = new Date(Date.now()).toISOString(); };
    const lines = (id) => pages[id].md.split('\n');
    function handle(method, path, body, upload) {
      log.push([method, path, body ? JSON.parse(JSON.stringify(body)) : null, upload ? { name: upload.name, size: (upload.bytes || []).length } : null]);
      let m;
      if (method === 'GET' && path === '/v1/users/me') return { status: 200, json: { object: 'user', name: '루루에디터', bot: { workspace_name: '김민준의 워크스페이스' } } };
      if (method === 'POST' && path === '/v1/search') {
        const q = (body && body.query) || '';
        const res = Object.keys(pages).filter(id => !q || pages[id].title.includes(q)).map(pageObj);
        return { status: 200, json: { object: 'list', results: res, has_more: false, next_cursor: null } };
      }
      if ((m = /^\/v1\/pages\/([0-9a-f-]+)\/markdown$/.exec(path))) {
        const id = m[1]; if (!pages[id]) return { status: 404, json: { message: 'Could not find page' } };
        if (method === 'GET') return { status: 200, json: { object: 'page_markdown', id, markdown: out(id), truncated: false, unknown_block_ids: [] } };
        if (method === 'PATCH') {
          const warnings = [];
          if (body.type === 'replace_content') pages[id].md = body.replace_content.new_str;
          else if (body.type === 'update_content') {
            let applied = 0;
            for (const u of body.update_content.content_updates) {
              const md = pages[id].md, i = md.indexOf(u.old_str);
              if (i < 0 || md.indexOf(u.old_str, i + 1) >= 0) { warnings.push({ code: 'no_match', message: '찾지 못함: ' + u.old_str.slice(0, 20) }); continue; }
              pages[id].md = md.slice(0, i) + u.new_str + md.slice(i + u.old_str.length); applied++;
            }
            if (!applied) return { status: 400, json: { code: 'validation_error', message: 'no edit matched' } };
          } else return { status: 400, json: { message: 'bad type' } };
          touch(id);
          return { status: 200, json: { object: 'page_markdown', id, markdown: out(id), truncated: false, unknown_block_ids: [], warnings: warnings.length ? warnings : undefined } };
        }
      }
      if ((m = /^\/v1\/pages\/([0-9a-f-]+)$/.exec(path)) && method === 'GET') { if (!pages[m[1]]) return { status: 404, json: { message: 'nf' } }; return { status: 200, json: pageObj(m[1]) }; }
      if (method === 'POST' && path === '/v1/pages') {
        const id = ('9' + String(nextId++).padStart(7, '0')) + '-0000-4000-8000-' + '0'.repeat(12);
        pages[id] = { title: body.properties.title.title[0].text.content, md: body.markdown || '', edited: new Date().toISOString(), parent: body.parent.page_id };
        return { status: 200, json: pageObj(id) };
      }
      if (method === 'POST' && path === '/v1/file_uploads') { const id = 'fu' + (nextId++); uploads[id] = { name: body.filename, status: 'pending' }; return { status: 200, json: { object: 'file_upload', id, status: 'pending' } }; }
      if ((m = /^\/v1\/file_uploads\/(\w+)\/send$/.exec(path)) && method === 'POST') { if (!uploads[m[1]] || !upload) return { status: 400, json: { message: 'no file' } }; uploads[m[1]].status = 'uploaded'; uploads[m[1]].size = (upload.bytes || []).length; return { status: 200, json: { id: m[1], status: 'uploaded' } }; }
      // 블록: 맨 위 줄 하나 = 블록 하나 (시험에 필요한 만큼만)
      if ((m = /^\/v1\/blocks\/([0-9a-f-]+)\/children/.exec(path))) {
        const id = m[1];
        if (method === 'GET') return { status: 200, json: { results: lines(id).map((l, i) => ({ object: 'block', id: 'blk-' + i + '-' + id, type: 'paragraph', paragraph: { rich_text: [{ plain_text: l }] } })), has_more: false } };
        if (method === 'PATCH') {
          const after = body.position && body.position.after_block && body.position.after_block.id;
          const L = lines(id), at = after ? Number(after.split('-')[1]) + 1 : L.length;
          const ins = body.children.map(c => { const fu = c.image.file_upload.id; const cap = (c.image.caption || []).map(t => t.text.content).join(''); return '![' + cap + '](' + imgBase + '/img/' + fu + '/upload.png?sig=SIG)'; });
          L.splice(at, 0, ...ins); pages[id].md = L.join('\n'); touch(id);
          return { status: 200, json: { results: [] } };
        }
      }
      if ((m = /^\/v1\/blocks\/blk-(\d+)-([0-9a-f-]+)$/.exec(path)) && method === 'DELETE') { const L = lines(m[2]); L.splice(Number(m[1]), 1); pages[m[2]].md = L.join('\n'); return { status: 200, json: { object: 'block', in_trash: true } }; }
      return { status: 404, json: { message: 'mock: 모르는 요청 ' + method + ' ' + path } };
    }
    return { handle, pages, log, uploads, P1, P2, P3, editRemote: (id, f) => { pages[id].md = f(pages[id].md); touch(id); } };
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = createNotionMock; else root.createNotionMock = createNotionMock;
})(typeof window !== 'undefined' ? window : globalThis);
