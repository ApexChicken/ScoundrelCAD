// Packs dist-single into one HTML file: styles, fonts, code and the geometry engine included.
import fs from 'node:fs'; import path from 'node:path'; import { gzipSync } from 'node:zlib'; import { createRequire } from 'node:module';
const dir = 'dist-single', read = f => fs.readFileSync(path.join(dir, f), 'utf8'); let html = read('index.html');
html = html.replace(/<link rel="stylesheet"[^>]*href="\.\/([^"]+)"[^>]*>/g, (_, f) => `<style>${read(f)}</style>`); const js = [];
html = html.replace(/<script type="module"[^>]*src="\.\/([^"]+)"[^>]*><\/script>/g, (_, f) => { js.push(read(f).replace(/<\/script/gi, '<\\/script')); return ''; });
const wasm = gzipSync(fs.readFileSync(createRequire(import.meta.url).resolve('replicad-opencascadejs/wasm')), { level: 9 }).toString('base64');
html = html.replace('</body>', () => `<script type="text/plain" id="engine">${wasm}</script>\n${js.map(j => `<script type="module">${j}</script>`).join('\n')}\n</body>`);
fs.writeFileSync('Scoundrel.html', html); fs.rmSync(dir, { recursive: true }); console.log(`Scoundrel.html ${(html.length / 1e6).toFixed(1)} MB`);
