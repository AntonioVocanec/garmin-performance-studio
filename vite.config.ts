import { defineConfig } from "vite";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { fileURLToPath, URL } from "node:url";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const frontendRoot = fileURLToPath(new URL("./frontend", import.meta.url));

const outbox = readFileSync(new URL("./public/training-outbox.js", import.meta.url));
const outboxFile = "assets/training-outbox-" + createHash("sha256").update(outbox).digest("hex").slice(0,20) + ".js";
const workerBytes = readFileSync(new URL("./scripts/pwa/navigation-worker.js",import.meta.url));
const workerFile = "gps-shell-worker-" + createHash("sha256").update(workerBytes).digest("hex").slice(0,20) + ".js";

let dashboardRendererFile: string | undefined;
export default defineConfig({
  define: { "import.meta.env.VITE_GPS_OFFLINE_WORKER": JSON.stringify("/"+workerFile) },
  root: frontendRoot,
  publicDir: fileURLToPath(new URL("./public", import.meta.url)),
  plugins: [
    svelte(),
    {
      // Identify by source module, not by short chunk name: VO2 has another dashboard.ts.
      name: "gps-dashboard-renderer-identity",
      apply: "build",
      generateBundle: { order: "pre", handler(_options, bundle) {
        const renderers = Object.values(bundle).filter(c => c.type === "chunk" &&
          Object.keys(c.modules).some(id => id.replaceAll("\\", "/").endsWith("/src/legacy/dashboard.ts")));
        if (renderers.length !== 1 || !/^assets\/dashboard-[A-Za-z0-9_-]+\.js$/.test(renderers[0].fileName))
          throw new Error("Cannot identify the fingerprinted dashboard renderer.");
        dashboardRendererFile = renderers[0].fileName;
      } },
    },
    {
      name: "gps-offline-navigation-shell",
      apply: "build",
      generateBundle() {
        this.emitFile({type:"asset",fileName:workerFile,source:workerBytes});
        this.emitFile({type:"asset",fileName:outboxFile,source:outbox});
      },
      transformIndexHtml: {
        order: "post",
        handler(html, { bundle }) {
          if (!bundle) throw new Error("Cannot identify the built navigation shell.");
          const chunks = Object.values(bundle).filter(item => item.type === "chunk");
          const entry = chunks.find(c => c.isEntry && c.facadeModuleId?.replaceAll("\\", "/").endsWith("/index.html"));
          const main = chunks.find(c => Object.keys(c.modules).some(id => id.replaceAll("\\", "/").endsWith("/src/main.ts")));
          if (!entry || !main) throw new Error("Missing required shell entry or mounted navigation.");
          const assets = new Set<string>();
          function visit(name: string) {
            if (assets.has(name)) return;
            const chunk=bundle![name];
            if (chunk?.type !== "chunk") throw new Error("Unresolved shell chunk: " + name);
            assets.add(name);
            for (const css of chunk.viteMetadata?.importedCss ?? []) assets.add(css);
            for (const dependency of chunk.imports) visit(dependency);
          }
          // The worker still imports the public URL. Pages use an immutable, offline-pinned copy.
          html = html.replace('src="/training-outbox.js"', 'src="/' + outboxFile + '"');
          assets.add(outboxFile);
          visit(entry.fileName);
          const startup = new Set(assets);
          visit(main.fileName);
          if ([...assets].some(a => !/^assets\/[A-Za-z0-9._-]+\.(?:js|css)$/.test(a)))
            throw new Error("Unexpected offline shell path");
          // Fetch shared styles early, preserving Vite's stylesheet insertion order.
          const styles = [...assets].filter(a => !startup.has(a) && a.endsWith(".css"));
          const renderer = chunks.find(c => c.fileName === dashboardRendererFile);
          const overview = chunks.find(c => Object.keys(c.modules).some(id => id.replaceAll("\\", "/").endsWith("/src/overview/mount.ts")));
          const diary = chunks.find(c => Object.keys(c.modules).some(id => id.replaceAll("\\", "/").endsWith("/src/nutrition/NutritionShell.svelte")));
          const viewStyles = (chunk: typeof renderer, name: string) =>
            [...(chunk?.viteMetadata?.importedCss ?? [])].map(css => ({
              tag: "meta", attrs: { name, content: "/" + css }, injectTo: "head-prepend" as const,
            }));
          // Inline only Vite's one-import bootstrap, leaving larger or changed entries external.
          const script = '<script type="module" crossorigin src="/' + entry.fileName + '"></script>';
          const bootstrap = entry.code.trim();
          if (html.includes(script) && /^import\{\w+ as (\w+)\}from"\.\/frontend-[\w-]+\.js";\1\(\);$/.test(bootstrap)) {
            html = html.replace(script, '<script type="module">' + bootstrap.replace('"./', '"/assets/') + '</script>');
            assets.delete(entry.fileName);
          }
          // Keep the worker aware of lazy bundles without downloading or pre-caching them.
          const assetHashes = Object.keys(bundle).flatMap(name => {
            const hash = /^assets\/.+-([\w-]{8})\.[\w]+$/.exec(name);
            return hash ? [hash[1]] : [];
          });
          return {html, tags: [
            {tag:"meta",attrs:{name:"gps-build-hashes",content:assetHashes.sort().join(" ")},injectTo:"head"},
            ...viewStyles(diary, "gps-diary-style"),
            ...viewStyles(renderer, "gps-dashboard-style"),
            ...viewStyles(overview, "gps-overview-style"),
            ...styles.map(a => ({
              tag: "link", attrs: { rel: "preload", as: "style", crossorigin: "", href: "/" + a },
              injectTo: "head" as const,
            })), {tag:"meta",attrs:{name:"gps-offline-assets",content:[...assets].sort().map(a=>"/"+a).join(" ")},injectTo:"head"}]};
        },
      },
    },
  ],
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": "http://127.0.0.1:8787",
    },
  },
  build: {
    outDir: fileURLToPath(new URL("./dist", import.meta.url)),
    emptyOutDir: true,
    modulePreload: {
      resolveDependencies(file, deps, context) {
        // WebKit can retain a failed modulepreload across an explicit Retry/reload.
        // Leave the actual dashboard import and every dependency, including CSS, intact.
        return context.hostType === "js" && file === dashboardRendererFile
          ? deps.filter(dep => dep !== file) : deps;
      },
    },
    rolldownOptions: {
      output: {
        strictExecutionOrder: true,
        // Keep shared Svelte exports deterministic across independent builds.
        // Otherwise short identifiers can reshuffle every dependent hash.
        minifyInternalExports: false,
        codeSplitting: {
          groups: [
            {
              name: "nutritionShared",
              test: /[\\/]src[\\/](?:lib[\\/](?:foodSearch|energyBalance|fiber|nutritionTrends)|nutrition[\\/](?:foodIcons|recipeIcons|PhotoSourceActions|RecipeProgress|MatvaretabellenCredit|SupplementDialog))\.(?:ts|svelte)(?:\?|$)/,
              includeDependenciesRecursively: false,
            },
            {
              name: "echarts",
              test: /(?:^|[\\/])node_modules[\\/](?:echarts|zrender)[\\/]/,
              // Charts are imported as a unit. One on-demand vendor request leaves HTTP/1 connections for the selected day.
              priority: 10,
            },
          ],
        },
      },
    },
  },
});
