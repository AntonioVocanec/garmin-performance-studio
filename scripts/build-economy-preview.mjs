import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { build } from "vite";

const root = fileURLToPath(new URL("../", import.meta.url));
const personal = process.argv.includes("--personal");
const file = path.join(root, personal ? "tmp/Running-Economy-Osobno.html" : "tmp/Running-Economy.html");
// Keep private data out of source files, command-line arguments and the app build.
function snapshot() {
  const {target, pulled, points} = JSON.parse(readFileSync(0, "utf8"));
  if (!Array.isArray(points) || !points.length || !/^\d{4}-\d{2}-\d{2}$/.test(target) ||
      !Number.isFinite(Date.parse(pulled))) throw Error("Neispravan ili prazan izvoz.");
  return JSON.stringify({target, pulled, points: points.map(({date,score,classification}) =>
    ({date,score,classification:typeof classification === "string" ? classification : null}))});
}
const result = await build({
  root,
  define: {
    // Vite library mode leaves ECharts' environment check for a host bundler.
    "process.env.NODE_ENV": JSON.stringify("production"),
    ...(personal ? {__PERSONAL_ECONOMY__: snapshot()} : {}),
  },
  configFile: false,
  envDir: false,
  publicDir: false,
  plugins: [svelte()],
  build: {
    write: false,
    lib: {
      entry: path.join(root, personal ? "frontend/src/economy/personal.ts" : "frontend/src/economy/preview.ts"),
      formats: ["iife"],
      name: "RunningEconomyPreview",
    },
  },
});

// A file:// preview cannot rely on a server for chunks or other assets.
const files = [result].flat().flatMap((bundle) => bundle.output);
const chunks = files.filter((item) => item.type === "chunk");
const styles = files.filter((item) => item.type === "asset" && item.fileName.endsWith(".css"));
if (chunks.length !== 1 || chunks[0].imports.length || chunks[0].dynamicImports.length || files.length !== styles.length + 1) {
  throw new Error("Expected one self-contained script and optional CSS for the offline preview.");
}

const css = styles.map((item) => item.source).join("\n").replace(/<\/style/gi, "<\\/style");
const js = chunks[0].code.replace(/\r\n?/g, "\n").replace(/<\/script/gi, "<\\/script");
const hash = createHash("sha256").update(js).digest("base64");
const html = `<!doctype html>
<html lang="hr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'">
  <title>Running Economy · ${personal ? 'Moji podaci' : 'Garmin Performance Studio'} · Offline</title>
  <style>${css}</style>
</head>
<body>
  <div id="app"></div>
  <script>${js}</script>
</body>
</html>
`;

await mkdir(path.dirname(file), { recursive: true });
await writeFile(file, html, "utf8");
console.log(file);
