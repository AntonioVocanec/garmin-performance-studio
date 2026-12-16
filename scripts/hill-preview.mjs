import { build } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// Bundle the same component as the dashboard, including Svelte and all styles.
// A classic inline script works even when the file is opened directly via file://.
const [{ output }] = await build({
  configFile: false,
  plugins: [svelte()],
  build: {
    lib: { entry: resolve('frontend/src/hill-preview.ts'), formats:['iife'], name:'HillPreview' },
    write: false,
    cssCodeSplit: false,
    copyPublicDir: false,
  }
});
const js = output.find(asset => asset.type === 'chunk').code;
const css = output.find(asset => asset.fileName.endsWith('.css')).source;
if (output.length !== 2 || !css || !js) throw new Error('Provjeri resurse za offline prikaz.');
const personal = process.argv.includes('--personal');
const snapshot = personal ? JSON.parse(await readFile('tmp/hill-private/summary.json','utf8')) : null;
if (personal && (!snapshot.days?.some(d=>d.score!=null) || !snapshot.activities?.some(a=>a.covered))) {
  throw new Error('Nedostaju osobna mjerenja ili profili aktivnosti.');
}
const page = `<!doctype html>
<html lang="hr">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Hill Score${personal ? ' V2' : ''} · Garmin Performance Studio</title>
<style>
body{margin:0;background:radial-gradient(ellipse at 10% 0,#102d37,transparent 58%),#080f15;color:#edf6fb;font:15px/1.45 "Segoe UI",system-ui,sans-serif}
header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:22px 0;border-bottom:1px solid #293d45}
header,main{width:min(1120px,93%);margin:auto}
header span:first-child{display:flex;align-items:center;gap:10px;font-weight:650;letter-spacing:-.02em}
header svg{width:30px;flex-shrink:0;stroke:#70dce7;stroke-width:2.2;fill:none;stroke-linecap:round;stroke-linejoin:round}
header span+span{font-size:13px;color:#acc4ce;text-align:right}
main{padding:24px 0 42px}
h1{font-size:clamp(34px,4vw,44px);line-height:1.13;letter-spacing:-.04em;margin:4px 0;text-transform:none;color:#edf6fb}
.hs-title{color:#71deed;text-transform:uppercase;letter-spacing:.13em;font-weight:650;font-size:12px;margin-right:auto}
@media(max-width:680px){.hs-title{width:100%}}
main .hs .hs-tools{margin:0 0 18px;gap:10px 18px}
@media(max-width:480px){header{font-size:14px;padding:15px 0}main{padding-top:18px}}
${css}
</style>
</head>
<body>
<header><span><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M2 25 14 5l5 8m-9 12 11-15 9 15h-9l-3-5"/></svg>Garmin Performance Studio</span><span>${personal ? 'V2 · Privatno · Offline' : 'Offline proba'}</span></header>
<main id="app"></main>
<script type="application/json" id="hill-data">${JSON.stringify(snapshot).replaceAll('<','\\u003c')}</script>
<script>${js.replace(/<\/script/gi,'<\\/script')}</script>
</body></html>`;
await mkdir('build', {recursive:true});
const file = personal ? 'build/Hill-Score-V2.html' : 'build/Hill-Score.html';
await writeFile(file, page);
console.log(resolve(file));
