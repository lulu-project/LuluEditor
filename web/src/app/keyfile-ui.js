// 키 옮기기 창: 암호를 걸어 .lulukey 파일로 내보내기 / 가져오기
import { settings, saveSettings } from './store.js';
import { h, dialog, toast } from './util.js';
import { emit, exportFile } from './core.js';
import { KEY_STORES, encryptBundle, decryptBundle, collectBundle, applyBundle, mask } from './dictation/keyfile.js';

const pwInput = (label, extra = {}) => h('input.field', { type: 'password', autocomplete: 'new-password', 'aria-label': label, placeholder: label, ...extra });
const today = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`; };

export async function exportKeysDialog() {
  const all = await collectBundle(settings, true);
  const ids = Object.keys(all.keys);
  if (!ids.length) { toast('옮길 키가 없습니다. 먼저 설정 > 파일 > 받아쓰기에서 키를 넣어 주세요.', { kind: 'warn', ms: 4500 }); return; }
  const label = Object.fromEntries(KEY_STORES);
  let err = '';
  for (;;) {
    const p1 = pwInput('암호 (8자 이상)'), p2 = pwInput('암호 한 번 더');
    const withSet = h('input', { type: 'checkbox', checked: true });
    const ok = await dialog({
      title: '키를 암호로 잠가 파일로 내보내기', className: 'kf-dialog', focusSel: 'input[type=password]',
      body: h('div.kf-wrap',
        h('p', '아래 키를 파일 하나(.lulukey)에 담고 암호로 잠급니다. 다른 컴퓨터의 루루에디터에서 이 파일을 열고 같은 암호를 넣으면 키가 들어갑니다.'),
        h('ul.kf-list', ids.map(id => h('li', h('b', label[id]), h('code', mask(all.keys[id].key || all.keys[id].keyId))))),
        h('label.check', withSet, h('span', '받아쓰기 설정(서비스 선택·모델·용어 힌트)도 함께 담기')),
        p1, p2,
        err ? h('p.kf-err', err) : null,
        h('p.muted.small', '암호를 잊으면 파일을 열 수 없습니다(되찾을 방법이 없음). 파일과 암호는 따로 전하세요 — 예: 파일은 메일, 암호는 문자.')),
      buttons: [{ label: '취소', value: false }, { label: '내보내기', value: true, primary: true }]
    });
    if (!ok) return;
    if ((p1.value || '').length < 8) { err = '암호는 8자 이상으로 정해 주세요.'; continue; }
    if (p1.value !== p2.value) { err = '두 암호가 같지 않습니다.'; continue; }
    const bundle = withSet.checked ? all : { keys: all.keys };
    const text = await encryptBundle(bundle, p1.value);
    await exportFile(`루루에디터_키_${today()}.lulukey`, text, 'application/json');
    return;
  }
}

// 파일 고르기 → 암호 → 가져오기 (text를 주면 고르기를 건너뜀: 파일을 끌어다 놓거나 열었을 때)
export async function importKeysDialog(text = null, name = '') {
  if (text == null) {
    const f = await new Promise((resolve) => {
      const inp = h('input', { type: 'file', accept: '.lulukey,.json', style: { display: 'none' } });
      inp.onchange = () => { const x = inp.files && inp.files[0]; inp.remove(); resolve(x || null); };
      document.body.append(inp); inp.click();
    });
    if (!f) return;
    text = await f.text(); name = f.name;
  }
  let err = '';
  for (;;) {
    const pw = pwInput('파일을 만들 때 정한 암호', { autocomplete: 'current-password' });
    const withSet = h('input', { type: 'checkbox', checked: true });
    const ok = await dialog({
      title: '키 파일 가져오기', className: 'kf-dialog', focusSel: 'input[type=password]',
      body: h('div.kf-wrap',
        h('p', name ? `‘${name}’의 키를 이 컴퓨터에 넣습니다. 같은 서비스의 키가 이미 있으면 새 키로 바뀝니다.` : '키를 이 컴퓨터에 넣습니다. 같은 서비스의 키가 이미 있으면 새 키로 바뀝니다.'),
        pw,
        h('label.check', withSet, h('span', '파일에 받아쓰기 설정이 있으면 함께 가져오기')),
        err ? h('p.kf-err', err) : null),
      buttons: [{ label: '취소', value: false }, { label: '가져오기', value: true, primary: true }]
    });
    if (!ok) return false;
    try {
      const bundle = await decryptBundle(text, pw.value || '');
      const done = await applyBundle(bundle, settings, saveSettings, { withSettings: withSet.checked });
      emit('settings');
      toast(done.length ? `키 ${done.length}개를 가져왔습니다: ${done.join(', ')}` : '파일에 키가 없습니다', { kind: done.length ? 'ok' : 'warn', ms: 4000 });
      return true;
    } catch (e) { err = e.message; if (/키 파일이 아닙니다|더 새 버전/.test(err)) { toast(err, { kind: 'error' }); return false; } }
  }
}
