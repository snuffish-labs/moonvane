// Renders the Spark app icon, its Dock states and the menu-bar template to assets/icons (DESIGN.md, "App icon
// and Dock"). Run with `npm run icons` after a change to the Spark or its colours, and commit the output.
// The colours are Catppuccin values, as in tokens.css: an icon is an image, not a rule, so it can't use roles.

import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { MOON, SPARK_PATH } from "../src/ui/spark-geometry.ts";
import { ICNS_TYPES, icns } from "./icns.ts";

const out = new URL("../assets/icons/", import.meta.url);

const mocha = { base: "#1e1e2e", mantle: "#181825", edge: "#45475a", star: "#cba6f7", moon: "#89dceb" };
const latte = { base: "#eff1f5", mantle: "#e6e9ef", edge: "#bcc0cc", star: "#8839ef", moon: "#04a5e5" };
const peach = "#fab387";

interface Look {
  base: string;
  mantle: string;
  edge: string;
  star: string;
  moon: string;
}

/** The 1024 master on the macOS grid: an 824px body with 185px corners, the Spark centred on it. */
function appIcon(look: Look): string {
  const spark = 5.6; // Spark units to px: the star spans about 70% of the body.
  const at = 512 - 50 * spark;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <title>MoonVane</title>
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="${look.base}"/><stop offset="1" stop-color="${look.mantle}"/>
  </linearGradient></defs>
  <rect x="100" y="100" width="824" height="824" rx="185" fill="url(#g)"/>
  <rect x="100.5" y="100.5" width="823" height="823" rx="184.5" fill="none" stroke="${look.edge}"/>
  <g transform="translate(${at} ${at}) scale(${spark})">
    <path d="${SPARK_PATH}" fill="${look.star}"/>
    <circle cx="${MOON.cx}" cy="${MOON.cy}" r="${MOON.r}" fill="${look.moon}"/>
  </g>
</svg>`;
}

/** One colour, alpha only: macOS tints a template image to fit the menu bar. */
function template(): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100">
  <path d="${SPARK_PATH}" fill="#000"/><circle cx="${MOON.cx}" cy="${MOON.cy}" r="${MOON.r}" fill="#000"/>
</svg>`;
}

// Settings › Appearance › Dock icon picks Mocha or Latte, or follows the theme, so each state comes in both.
const states: Record<string, Look> = {
  "dock-idle": mocha,
  "dock-waiting": { ...mocha, star: peach, moon: peach },
  "dock-working": { ...mocha, moon: "#89b4fa" },
  "dock-done": { ...mocha, moon: "#a6e3a1" },
  "dock-idle-latte": latte,
  "dock-waiting-latte": { ...latte, star: "#fe640b", moon: "#fe640b" },
  "dock-working-latte": { ...latte, moon: "#1e66f5" },
  "dock-done-latte": { ...latte, moon: "#40a02b" },
};

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
try {
  const page = await browser.newPage();
  const render = async (svg: string, size: number): Promise<Buffer> => {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(
      `<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`,
    );
    return page.screenshot({ omitBackground: true });
  };

  mkdirSync(out, { recursive: true });
  writeFileSync(new URL("icon.svg", out), appIcon(mocha));
  writeFileSync(new URL("icon-latte.svg", out), appIcon(latte));
  writeFileSync(new URL("icon.png", out), await render(appIcon(mocha), 1024));
  writeFileSync(new URL("icon-latte.png", out), await render(appIcon(latte), 1024));
  const entries = [];
  for (const [type, size] of Object.entries(ICNS_TYPES))
    entries.push({ type, png: await render(appIcon(mocha), size) });
  writeFileSync(new URL("icon.icns", out), icns(entries));
  for (const [name, look] of Object.entries(states)) {
    writeFileSync(new URL(`${name}.png`, out), await render(appIcon(look), 512));
  }
  writeFileSync(new URL("trayTemplate.png", out), await render(template(), 16));
  writeFileSync(new URL("trayTemplate@2x.png", out), await render(template(), 32));
} finally {
  await browser.close();
}
