// 데스크톱(설치판) 연동: 실제 파일 경로로 열고 저장
export const native = (typeof window !== 'undefined' && window.luluNative) || null;

const samePath = (a, b) => native && (native.platform === 'win32' || native.platform === 'darwin') ? a.toLowerCase() === b.toLowerCase() : a === b;

export class NativeHandle {
  constructor(path) { this.kind = 'file'; this.native = true; this.path = path; this.name = path.split(/[\\/]/).pop(); }
  async getFile() {
    const r = await native.read(this.path);
    if (!r) { const e = new Error('파일을 찾을 수 없습니다'); e.name = 'NotFoundError'; throw e; }
    return new File([r.bytes], this.name, { lastModified: r.mtime });
  }
  async createWritable() {
    const parts = [];
    const path = this.path;
    return {
      async write(d) { parts.push(d instanceof Uint8Array ? d : new Uint8Array(await new Blob([d]).arrayBuffer())); },
      async close() {
        const len = parts.reduce((a, p) => a + p.length, 0);
        const all = new Uint8Array(len); let o = 0;
        for (const p of parts) { all.set(p, o); o += p.length; }
        const r = await native.write(path, all);
        if (r !== true) throw new Error(r || '파일에 쓸 수 없습니다');
      }
    };
  }
  async queryPermission() { return 'granted'; }
  async requestPermission() { return 'granted'; }
  async isSameEntry(o) { return !!(o && o.native && samePath(o.path, this.path)); }
}

// 복구 저장소(IndexedDB)에 넣을 수 있는 형태로
export const toStorable = (h) => (h && h.native ? { __native: h.path } : h);
export const fromStorable = (h) => (h && h.__native ? new NativeHandle(h.__native) : h);
