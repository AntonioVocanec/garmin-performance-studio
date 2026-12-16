import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { build } from 'vite';

const root = path.resolve(import.meta.dirname, '..');
const frontend = path.join(root, 'frontend');
const personal = process.argv.includes('--personal');
let snapshot = '';
if (personal) {
  let input = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) input += chunk;
  const rows = JSON.parse(input);
  if (!Array.isArray(rows) || rows.length !== 56) throw new Error('Invalid Garmin snapshot');
  snapshot = JSON.stringify(rows).replaceAll('<', '\\u003c');
}

// Keep the preview independent of the dashboard, its API and service worker.
// A single classic script also works when opening the file directly from disk.
const result = await build({
  configFile: false,
  root: frontend,
  publicDir: false,
  plugins: [svelte()],
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    write: false,
    cssCodeSplit: false,
    lib: {
      entry: path.join(frontend, 'src/healthStatus/preview.ts'),
      name: 'HealthStatusPreview',
      formats: ['iife'],
    },
  },
});

const files = [result].flat().flatMap(bundle => bundle.output);
const chunks = files.filter(file => file.type === 'chunk');
const styles = files.filter(file => file.type === 'asset' && file.fileName.endsWith('.css'));
if (chunks.length !== 1 || files.length !== 1 + styles.length) {
  throw new Error('Offline preview must bundle all resources into one script and inline styles.');
}

// Browsers normalize newlines before verifying the inline script hash.
const script = chunks[0].code.replace(/\r\n?/g, '\n').replace(/<\/script/gi, '<\\/script');
const hash = createHash('sha256').update(script).digest('base64');
const css = styles.map(file => file.source).join('\n').replace(/<\/style/gi, '<\\/style');
const icon = await readFile(path.join(root, 'public/icons/garmin-studio.svg'), 'base64');
const html = `<!doctype html>
<html lang="hr">
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>Health Status · ${personal ? 'Moji podaci · ' : ''}Garmin Performance Studio</title>
  <link rel="icon" href="data:image/svg+xml;base64,${icon}">
  <style>${css}</style>
</head>
<body>
  <main id="preview"${personal ? ' data-personal' : ''}></main>
  ${personal ? `<script type="application/json" id="garmin-history">${snapshot}</script>` : ''}
  <noscript>Za interaktivni prikaz uključi JavaScript u pregledniku.</noscript>
  <script>${script}</script>
</body>
</html>
`;

const output = path.join(root, personal ? 'build/private/Health-Status-Garmin.html' : 'build/Health-Status.html');
await mkdir(path.dirname(output), { recursive: true });
await writeFile(output, html, 'utf8');
console.log(output);
