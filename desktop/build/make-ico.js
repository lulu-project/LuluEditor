// icon-master.png(1024)에서 ICO를 만든다. 작은 크기는 약간 선명하게.
// 쓰는 법: node make-ico.js <입력.png> <출력.ico>   (기본: icon-master.png → icon.ico)
const sharp = require('sharp');
const fs = require('fs');
const [,, inp = __dirname + '/icon-master.png', out = __dirname + '/icon.ico'] = process.argv;
(async () => {
  const sizes = [256, 128, 64, 48, 32, 24, 16];
  const pngs = await Promise.all(sizes.map(async s => {
    let img = sharp(inp).resize(s, s, { kernel: 'lanczos3' });
    if (s <= 48) img = img.sharpen({ sigma: 0.6 });
    return img.png().toBuffer();
  }));
  const head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
  let off = head.length;
  sizes.forEach((s, i) => {
    const e = 6 + 16 * i;
    head[e] = s >= 256 ? 0 : s; head[e + 1] = s >= 256 ? 0 : s;
    head.writeUInt16LE(1, e + 4); head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(pngs[i].length, e + 8); head.writeUInt32LE(off, e + 12);
    off += pngs[i].length;
  });
  fs.writeFileSync(out, Buffer.concat([head, ...pngs]));
  console.log('ico', out, off);
})();
