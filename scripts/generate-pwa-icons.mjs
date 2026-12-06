import { chromium } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const svg = await readFile(path.join(root, "public/icons/garmin-studio.svg"), "utf8");
const browser = await chromium.launch({ headless: true });
try {
  const variants = [
    { size: 180, file: "icon-180.png", background: "#080e12" },
    { size: 192, file: "icon-192.png" },
    { size: 512, file: "icon-512.png" },
    { size: 512, file: "icon-512-maskable.png", background: "#080e12" },
  ];
  for (const { size, file, background } of variants) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    await page.setContent(svg, { waitUntil: "load" });
    await page.locator("svg").evaluate((element, dimension) => {
      element.setAttribute("width", String(dimension));
      element.setAttribute("height", String(dimension));
    }, size);
    if (background) {
      await page.locator("svg").evaluate((element, color) => {
        const base = document.createElementNS("http://www.w3.org/2000/svg", "rect");
        base.setAttribute("width", "512");
        base.setAttribute("height", "512");
        base.setAttribute("fill", color);
        element.prepend(base);
      }, background);
    }
    await page.locator("svg").screenshot({ path: path.join(root, "public/icons", file), omitBackground: true });
    await page.close();
  }
} finally {
  await browser.close();
}
