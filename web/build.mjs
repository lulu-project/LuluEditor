import { build } from 'esbuild';
import fs from 'node:fs';
const version = '0.18.1';
// 받아쓰기 일꾼(Whisper) 묶음 → 문자열로 넣음
const ortVersion = JSON.parse(fs.readFileSync('node_modules/onnxruntime-web/package.json', 'utf8')).version;
const w = await build({ entryPoints: ['src/app/dictation/worker.js'], bundle: true, format: 'esm', minify: true, write: false, platform: 'browser', target: ['chrome113'], legalComments: 'none', charset: 'utf8' });
fs.writeFileSync('src/app/dictation/worker-code.gen.js', 'export default ' + JSON.stringify(w.outputFiles[0].text) + ';\n');
const r = await build({ entryPoints: ['src/main.js'], loader: { '.pptx': 'binary' }, define: { '__ORT_VERSION_DEFINE__': JSON.stringify(ortVersion) }, bundle: true, format: 'iife', minify: true, write: false, target: ['chrome105', 'edge105', 'firefox110', 'safari16'], legalComments: 'none', charset: 'utf8' });
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const css = fs.readFileSync('src/styles.css', 'utf8');
const mermaidSrc = 'window.__LULU_MERMAID_SRC=' + JSON.stringify(fs.readFileSync('node_modules/mermaid/dist/mermaid.min.js', 'utf8').replace('globalThis.__esbuild_esm_mermaid_nm[', '__esbuild_esm_mermaid_nm[')).replace(/</g, '\\u003c') + ';';
const html = fs.readFileSync('src/index.html', 'utf8').replace('__VERSION__', version).replace('__CSS__', () => css).replace('__JS__', () => js).replace('__MERMAID__', () => mermaidSrc);
fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('dist/index.html', html);
console.log('built', (html.length / 1024).toFixed(1) + 'KB');
