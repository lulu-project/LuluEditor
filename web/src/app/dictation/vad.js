// 말 끊김(쉼) 감지: 16kHz 단일 채널 소리를 받아 "한 문장" 단위 조각으로 나눈다
export class Segmenter {
  constructor({ sampleRate = 16000, silenceMs = 700, maxMs = 25000, preMs = 300, minSpeechMs = 350 } = {}) {
    this.sr = sampleRate; this.frame = Math.round(sampleRate * 0.03);
    this.silenceFrames = Math.round(silenceMs / 30); this.maxFrames = Math.round(maxMs / 30);
    this.preFrames = Math.round(preMs / 30); this.minSpeechFrames = Math.round(minSpeechMs / 30);
    this.noise = 0.004; this.buf = new Float32Array(0);
    this.pre = []; this.cur = null; this.silent = 0; this.speechFrames = 0;
    this.level = 0; this.speaking = false;
  }
  setSilence(ms) { this.silenceFrames = Math.round(ms / 30); }
  setMax(ms) { this.maxFrames = Math.max(100, Math.round(ms / 30)); }
  energy(f) { let s = 0; for (let k = 0; k < f.length; k++) s += f[k] * f[k]; return s; }
  // 말하는 중인 조각을 지금까지만 이어 붙여 돌려줌(미리 보기용, 조각은 그대로 둠)
  peek() {
    if (!this.cur || this.cur.length < 20) return null;
    const out = new Float32Array(this.cur.length * this.frame);
    this.cur.forEach((f, k) => out.set(f, k * this.frame));
    return out;
  }
  get curMs() { return this.cur ? this.cur.length * 30 : 0; }
  // 소리 조각을 넣으면 완성된 문장 조각들(Float32Array[])을 돌려줌
  push(samples) {
    const all = new Float32Array(this.buf.length + samples.length);
    all.set(this.buf); all.set(samples, this.buf.length);
    const out = [];
    let i = 0;
    for (; i + this.frame <= all.length; i += this.frame) {
      const f = all.subarray(i, i + this.frame);
      let s = 0; for (let k = 0; k < f.length; k++) s += f[k] * f[k];
      const rms = Math.sqrt(s / f.length);
      this.level = rms;
      const thr = Math.max(0.01, this.noise * 3.5);
      const voiced = rms > thr;
      if (!this.cur) {
        if (!voiced) this.noise = this.noise * 0.95 + rms * 0.05;
        this.pre.push(f.slice()); if (this.pre.length > this.preFrames) this.pre.shift();
        if (voiced) { this.cur = [...this.pre]; this.pre = []; this.silent = 0; this.speechFrames = 1; this.speaking = true; }
      } else {
        this.cur.push(f.slice());
        if (voiced) { this.silent = 0; this.speechFrames++; } else this.silent++;
        const long = this.cur.length >= this.maxFrames;
        if (this.silent >= this.silenceFrames) {
          const seg = this.finish(this.silent - Math.min(this.silent, 8));
          if (seg) out.push(seg);
        } else if (long) {
          // 말이 길게 이어지면: 끝 1.5초 안에서 가장 조용한 곳에서 잘라 넣고, 나머지는 다음 조각의 앞이 됨
          const look = Math.min(this.cur.length - 1, 50);
          let cut = this.cur.length, best = Infinity;
          for (let k = this.cur.length - look; k < this.cur.length; k++) { const e = this.energy(this.cur[k]); if (e < best) { best = e; cut = k + 1; } }
          const rest = this.cur.slice(cut);
          const keep = this.speechFrames;
          this.cur = this.cur.slice(0, cut);
          const seg = this.finish(0);
          if (seg) out.push(seg);
          if (rest.length) { this.cur = rest; this.speaking = true; this.speechFrames = Math.max(1, Math.round(keep * rest.length / Math.max(1, cut + rest.length))); this.silent = 0; }
        }
      }
    }
    this.buf = all.slice(i);
    return out;
  }
  // 끝의 무음 일부는 잘라 냄
  finish(trimFrames = 0) {
    const frames = this.cur; this.cur = null; this.speaking = false;
    const enough = this.speechFrames >= this.minSpeechFrames;
    this.speechFrames = 0; this.silent = 0;
    if (!frames || !enough) return null;
    const use = frames.slice(0, Math.max(1, frames.length - trimFrames));
    const seg = new Float32Array(use.length * this.frame);
    use.forEach((f, k) => seg.set(f, k * this.frame));
    return seg;
  }
  flush() { return this.cur ? this.finish(0) : null; }
}

// 받아쓴 글을 앞 글자에 맞춰 이어 붙일 때의 앞 공백
export function joinText(prevChar, text) {
  text = text.replace(/\s+/g, ' ').trim();
  if (!text) return '';
  if (!prevChar || /[\s(\[“‘"']/.test(prevChar)) return text;
  if (/^[.,!?;:)\]”’…%]/.test(text)) return text;
  return ' ' + text;
}
