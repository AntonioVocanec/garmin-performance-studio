import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// Keep the trial portable. No dashboard boot, API, service worker or public assets.
const dir = new URL('../tmp/', import.meta.url);
const research = process.argv.includes('--research');
const intelligence = research || process.argv.includes('--intelligence');
const personal = intelligence || process.argv.includes('--garmin');
const source = fileURLToPath(new URL('../frontend/src/readiness/source.ts', import.meta.url)).replaceAll('\\', '/');
const dataset = research ? 'readiness-research' : intelligence ? 'readiness-intelligence' : 'readiness-private';
const data = personal ? JSON.parse(await readFile(new URL(dataset + '.json', dir), 'utf8')) : null;
if (research && !data?.days?.every(day => day.study)) throw Error('Research dataset missing');
if (intelligence && !data?.runna) throw Error('Runna dataset missing');
if (personal && (!data?.syncedAt || data.days?.length !== 90)) throw Error('Missing private archive');
const plugins = personal ? [{
  name: 'local-readiness-snapshot',
  enforce: 'pre',
  load(id) {
    if (id.replaceAll('\\', '/') === source) return 'export const archive = ' + JSON.stringify(data);
  },
}] : [];
if (personal && process.argv.includes('--app')) {
  await build({mode:'readiness', plugins, build:{outDir:fileURLToPath(new URL(dataset + '-app/', dir))}});
}
const entry = new URL('../frontend/src/readiness/offline.ts', import.meta.url);
const bundle = await build({
  configFile: false, publicDir: false, plugins: [...plugins, svelte()], mode: 'readiness',
  build: {
    lib: {entry: fileURLToPath(entry), name: 'TrainingReadiness', formats: ['iife']},
    write: false, cssCodeSplit: false
  }
});
const {output} = Array.isArray(bundle) ? bundle[0] : bundle;
const js = output.find(part => part.type === 'chunk')?.code;
const css = output.find(part => part.fileName.endsWith('.css'))?.source;
if (!js || !css || output.length !== 2) throw Error('Expected self-contained JS and CSS');
if (personal && !js.includes(data.syncedAt)) throw Error('Private snapshot missing from bundle');
const html = `<!doctype html>
<html lang="hr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Training Readiness · Garmin Performance Studio</title>
<style>
* { box-sizing:border-box }
body { margin:0; color-scheme:dark; color:#edf5f4; background:radial-gradient(ellipse at 15% 0%,#102631,transparent 58%),#080f14; min-height:100vh; font:16px/1.45 'Segoe UI',system-ui,sans-serif }
main { max-width:1160px; margin:auto; padding:clamp(12px,3vw,34px) clamp(10px,2.4vw,28px) 48px }
nav { display:flex; gap:10px; align-items:center; color:#aec1cd; font-size:.86rem; padding:0 4px 16px; flex-wrap:wrap }
nav svg { color:#62e1ce; width:27px }
nav b { color:#e4eff4 }
@media(max-width:500px){nav {font-size:.76rem;gap:6px} nav svg {width:20px}}
${css}
</style></head>
<body><main>
<nav aria-label="Položaj alata"><svg viewBox="0 0 28 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 16h6l4-12 5 16 4-10 2 6h3"/></svg><b>Garmin Performance Studio</b><span aria-hidden="true">/</span> Trening &amp; Load</nav>
<div id="preview"></div></main>
<script>${js.replace(/<\/script/gi,'<\\/script')}</script></body></html>`;
await mkdir(dir, {recursive:true});
const target = new URL(research ? 'Training-Readiness-V2.0.html' : intelligence ? 'Training-Readiness-V1.2.html' : personal ? 'Training-Readiness-V1.1.html' : 'Training-Readiness.html', dir);
await writeFile(target, html);
console.log(fileURLToPath(target));
