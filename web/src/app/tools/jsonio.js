// 설정 묶음을 JSON 파일로 내보내고 불러오기(공용)
import { h, toast } from '../util.js';
import { exportFile } from '../core.js';
export function saveJson(name, format, items) { return exportFile(name, JSON.stringify({ format, version: 1, items }, null, 2), 'application/json'); }
export function loadJson(format) {
  return new Promise((resolve) => {
    const inp = h('input', { type: 'file', accept: '.json,application/json', style: { display: 'none' } });
    inp.onchange = async () => {
      const f = inp.files && inp.files[0]; inp.remove(); if (!f) return resolve(null);
      try { const j = JSON.parse(await f.text()); const items = Array.isArray(j) ? j : (j.format === format && Array.isArray(j.items) ? j.items : null); if (!items) throw new Error('이 기능의 파일이 아닙니다'); resolve(items); }
      catch (e) { toast('불러오지 못했습니다: ' + e.message, { kind: 'error' }); resolve(null); }
    };
    document.body.append(inp); inp.click();
  });
}
export const uid = (p = 'x') => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
