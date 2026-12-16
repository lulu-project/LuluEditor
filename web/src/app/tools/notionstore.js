// 문서에 붙는 노션 정보 보관(원문이 길 수 있어 세션 정보와 따로 둠)
import { idb } from '../store.js';
export async function persistNotion(doc) { try { if (doc.notion) await idb.set('notion:' + doc.id, doc.notion); else await idb.del('notion:' + doc.id); } catch {} }
export async function restoreNotion(doc) { try { const n = await idb.get('notion:' + doc.id); if (n && n.id) doc.notion = n; } catch {} }
