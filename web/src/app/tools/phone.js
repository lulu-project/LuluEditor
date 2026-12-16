// 휴대폰으로 보내기(설치판): QR 코드를 찍으면 휴대폰 브라우저에서 지금 문서를 보고·복사·받고, 휴대폰 글을 PC로 보냄
import qrcode from 'qrcode-generator';
import { h, dialog, toast } from '../util.js';
import { activeDoc, getText, newUntitled } from '../core.js';
import { native } from '../native.js';

function qrSvg(text) {
  const q = qrcode(0, 'M'); q.addData(text); q.make();
  const n = q.getModuleCount(), c = 6, m = 4 * c, size = n * c + m * 2;
  let d = '';
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) d += `M${m + k * c} ${m + r * c}h${c}v${c}h-${c}z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="휴대폰으로 찍을 QR 코드"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}
export async function phoneDialog() {
  if (!native || !native.phoneStart) { toast('휴대폰으로 보내기는 설치판에서만 됩니다(같은 와이파이의 휴대폰과 직접 주고받음)', { kind: 'warn', ms: 4500 }); return; }
  const d = activeDoc();
  const name = d ? (/\.[^.]+$/.test(d.name) ? d.name : d.name + (d.lang === 'markdown' ? '.md' : '.txt')) : '빈 문서.txt';
  let info;
  try { info = await native.phoneStart({ name, text: d ? getText(d) : '' }); }
  catch (e) { toast('휴대폰 연결을 열지 못했습니다: ' + (e.message || e), { kind: 'error' }); return; }
  if (!info.ips.length) { await native.phoneStop(); toast('와이파이(내부망) 주소를 찾지 못했습니다. 와이파이에 연결돼 있는지 확인하세요.', { kind: 'warn', ms: 5000 }); return; }
  let ip = info.ips[0];
  const url = () => `http://${ip}:${info.port}/${info.token}/`;
  const qr = h('div.ph-qr'), link = h('code.ph-url'), stat = h('p.ph-stat', '휴대폰 카메라로 QR 코드를 찍으세요');
  const draw = () => { qr.innerHTML = qrSvg(url()); link.textContent = url(); };
  draw();
  const off = native.onPhoneEvent((ev) => {
    if (ev.type === 'opened') stat.textContent = '휴대폰이 연결됐습니다 ✓';
    if (ev.type === 'received') { newUntitled(ev.text, ev.name); stat.textContent = `휴대폰에서 ‘${ev.name}’을(를) 받아 새 탭으로 열었습니다`; toast(`휴대폰에서 받음: ${ev.name}`, { kind: 'ok' }); }
  });
  const body = h('div.ph-wrap', qr,
    h('div.ph-side',
      h('p', h('b', `보내는 문서: ${name}`), h('br'), h('span.muted', `${d ? getText(d).length.toLocaleString() : 0}자`)),
      stat,
      info.ips.length > 1 ? h('label.pr-name', h('span', '주소'), h('select.field', { onchange: (e) => { ip = e.target.value; draw(); } }, info.ips.map(x => h('option', { value: x }, x)))) : null,
      link,
      h('p.muted.small', '휴대폰과 이 컴퓨터가 같은 와이파이에 있어야 합니다. 휴대폰 화면에서 전체 복사·파일로 받기를 하거나, 휴대폰 글을 이 컴퓨터로 보낼 수 있습니다. 문서는 인터넷을 거치지 않고, 이 창을 닫으면 주소가 바로 닫힙니다(최대 15분).'),
      h('p.muted.small', '처음 한 번 윈도우가 ‘방화벽 허용’을 물으면 ‘개인 네트워크’에 허용을 눌러 주세요.')));
  await dialog({ title: '휴대폰으로 보내기·받기', className: 'ph-dialog', body, buttons: [{ label: '닫기', value: true, primary: true }] });
  off(); await native.phoneStop();
}
