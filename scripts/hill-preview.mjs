import { build } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// Bundle the same component as the dashboard, including Svelte and all styles.
// A classic inline script works even when the file is opened directly via file://.
const [{ output }] = await build({
  root: resolve(import.meta.dirname,'..'),
  configFile: false,
  plugins: [svelte()],
  build: {
    lib: { entry: resolve(import.meta.dirname,'../frontend/src/hill-preview.ts'), formats:['iife'], name:'HillPreview' },
    write: false,
    cssCodeSplit: false,
    copyPublicDir: false,
  }
});
const js = output.find(asset => asset.type === 'chunk').code;
const css = output.find(asset => asset.fileName.endsWith('.css')).source;
if (output.length !== 2 || !css || !js) throw new Error('Provjeri resurse za offline prikaz.');
const personal = process.argv.includes('--personal');
const cache = process.argv.includes('--cache');
if (cache && !personal) throw new Error('Za privatnu snimku upotrijebi --personal --cache.');

// Keep account, profile keys, device identifiers and raw metadata out of the HTML.
// Empty days and missing profiles are valid. Only an explicit demo uses null.
function personalSnapshot(source) {
  const {start, end, days} = source;
  const activities = cache ? Object.values(source.profiles).map(p=>p.summary) : source.activities;
  const isDay = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d));
  const inRange = d => isDay(d) && start <= d && d <= end;
  if (!isDay(start) || !isDay(end) || start > end || !Array.isArray(days) || !Array.isArray(activities)
      || days.some(d=>!inRange(d.date)) || activities.some(a=>!inRange(a.date) || !['run','walk','hike'].includes(a.kind))) {
    throw new Error('Neispravna snimka Hill Scorea.');
  }
  const numeric = n => Number.isFinite(n) ? n : null;
  return {
    start, end,
    days: days.map(d=>({date:d.date, score:numeric(d.score), strength:numeric(d.strength),
      endurance:numeric(d.endurance), vo2:numeric(d.vo2)})),
    activities: activities.map(a=>({
      date:a.date, kind:a.kind, distance:numeric(a.distance), gain:numeric(a.gain), covered:numeric(a.covered),
      breaks:(a.breaks ?? []).map(numeric), profile:(a.profile ?? []).map(numeric),
      climbs:(a.climbs ?? []).map(c=>({
        start:numeric(c.start), length:numeric(c.length), gain:numeric(c.gain),
        seconds:numeric(c.seconds), hr:numeric(c.hr),
        bins:c.bins.map(([gain,seconds,hr])=>[numeric(gain),numeric(seconds),numeric(hr)])
      }))
    }))
  };
}
const input = cache ? 'seed.sqlite3-hill.json' : 'summary.json';
const source = personal ? JSON.parse(await readFile(resolve('tmp/hill-private',input),'utf8')) : null;
const snapshot = personal ? personalSnapshot(source) : null;
const updated = cache && typeof source.updated === 'string' && Number.isFinite(Date.parse(source.updated))
  ? new Date(source.updated).toISOString() : '';
const issues = cache ? ['VO₂ max','visinski profili'].filter(name=>source.issues?.includes(name)) : [];
const page = `<!doctype html>
<html lang="hr">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; form-action 'none'; base-uri 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Hill Score${personal ? ' V2' : ''} · Garmin Performance Studio</title>
<style>
body{margin:0;background:#0b141a;color:#f4fafc;font:15px/1.45 "Segoe UI",system-ui,sans-serif}
#hill-score{box-sizing:border-box;max-width:1180px;padding:24px;margin:auto}
@media(max-width:680px){#hill-score{padding:10px}}
${css}
</style>
</head>
<body>
<main id="hill-score"><div id="hill-score-panel"><div id="hill-score-root"></div></div></main>
<script type="application/json" id="hill-data" data-updated="${updated}" data-issues='${JSON.stringify(issues)}'>${JSON.stringify(snapshot).replaceAll('<','\\u003c')}</script>
<script>${js.replace(/<\/script/gi,'<\\/script')}</script>
</body></html>`;
await mkdir('build', {recursive:true});
const file = personal ? 'build/Hill-Score-V2.html' : 'build/Hill-Score.html';
await writeFile(file, page);
console.log(resolve(file));
