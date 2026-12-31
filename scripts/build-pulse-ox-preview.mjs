import { build } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

async function readArchive(path) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path, {readOnly: true});
  try {
    const rows = db.prepare(`
      SELECT observation_date AS date, value AS spo2 FROM health_observations
      WHERE metric = 'daySpO2' AND source = 'dailySummaries'
        AND observation_date = date(observation_date) AND observation_date <= ?
        AND value > 0 AND value <= 100
      ORDER BY observation_date DESC LIMIT 56`).all(
        new Intl.DateTimeFormat('en-CA', {timeZone:'Europe/Zagreb', dateStyle:'short'}).format(new Date())
      );
    if (!rows.length) throw Error('Nema dostupnih dnevnih prosjeka u arhivi.');
    const end = rows[0].date;
    const days = rows.filter(r => Date.parse(end) - Date.parse(r.date) < 56 * 86400000)
      .reverse().map(({date, spo2}) => ({date, spo2, elevation:null}));
    return {days, end, hours:[]};
  } finally { db.close(); }
}

const args = process.argv.slice(2);
const analysis = args[2] === '--analysis' && args.length === 3;
const intraday = analysis || (args[2] === '--profiles' && args.length === 3);
if (intraday) args.pop();
if (args.length && (args.length !== 2 || args[0] !== '--archive')) {
  throw Error('Use --archive <local SQLite file> or omit for simulation only.');
}
const personal = args.length ? await readArchive(args[1]) : null;
if (intraday) {
  const profiles = JSON.parse(await readFile('tmp/pulse-ox-profiles.json','utf8'));
  if (!profiles.length || profiles.at(-1).date !== personal.end)
    throw Error('Datumi arhive i satnih zapisa nisu usklađeni.');
  personal.profiles = profiles;
  if (analysis) {
    const data = JSON.parse(await readFile('tmp/pulse-ox-analysis.json','utf8'));
    if (data.end !== personal.end || !Array.isArray(data.earlier))
      throw Error('Analiza ne odgovara odabranom datumu.');
    personal.analysis = data;
  }
  for (const profile of profiles) {
    const point = personal.days.find(d => d.date === profile.date);
    if (point && profile.average != null && point.spo2 !== profile.average)
      throw Error('Dnevni prosjek se promijenio. Osvježi arhivu ili ponovi dohvat.');
    const samples = profile.hours.flatMap(h => h.samples);
    if (point && samples.length) point.elevation = samples.reduce((s,p) => s + p[1],0) / samples.length;
  }
}
const result = await build({
  configFile:false, publicDir:false, plugins:[svelte()], logLevel:'warn',
  build:{write:false, cssCodeSplit:false, lib:{
    entry:resolve('frontend/src/pulseOx/preview.ts'), name:'PulseOxPreview', formats:['iife']
  }}
});
const output = [result].flat().flatMap(r => r.output);
const js = output.find(asset => asset.type === 'chunk').code;
const css = output.find(asset => asset.fileName.endsWith('.css')).source;
if (output.length !== 2) throw Error('Expected only inlined script and stylesheet.');
const html = `<!doctype html>
<html lang="hr"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data:; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Pulse Ox Acclimation · Trening &amp; Load</title>
<style>${css.replace(/<\/style/gi, '<\\/style')}</style></head>
<body><div id="app"></div><script type="application/json" id="archive">${JSON.stringify(personal).replaceAll('<','\\u003c')}</script>
<script>${js.replace(/<\/script/gi, '<\\/script')}</script></body></html>`;
await mkdir('tmp', {recursive:true});
const filename = analysis ? 'tmp/Pulse-Ox-Acclimation-V1.2.html' :
  intraday ? 'tmp/Pulse-Ox-Acclimation-V1.1.html' :
  personal ? 'tmp/Pulse-Ox-Acclimation.html' : 'tmp/Pulse-Ox-Demo.html';
await writeFile(filename, html);
console.log(filename);
