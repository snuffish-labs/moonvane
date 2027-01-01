// Renders the Crescent Vane app icon, its Dock states and the menu bar's icons to assets/icons (DESIGN.md,
// "App icon and Dock"). Run with `npm run icons` after a change to the icon or its colours, and commit the output.
// The colours are Catppuccin values, as in tokens.css: an icon is an image, not a rule, so it can't use roles.

import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { CRESCENT_PATH, PIVOT, SMALL_CRESCENT_PATH, SMALL_VANE_PATH, VANE_PATH } from "../src/ui/spark-geometry.ts";
import { ICNS_TYPES, icns } from "./icns.ts";

const out = new URL("../assets/icons/", import.meta.url);

const mocha = { base: "#1e1e2e", mantle: "#181825", edge: "#45475a", crescent: "#cba6f7", vane: "#89dceb" };
const latte = { base: "#eff1f5", mantle: "#e6e9ef", edge: "#bcc0cc", crescent: "#8839ef", vane: "#04a5e5" };
const peach = "#fab387";
const lattePeach = "#fe640b";

interface Look {
  base: string;
  mantle: string;
  edge: string;
  crescent: string;
  vane: string;
}

/** The 1024 master on the macOS grid: an 824px body with 185px corners, the Crescent Vane centred on it. */
function appIcon(look: Look): string {
  const scale = 5.6; // Icon units to px: the Crescent Vane spans about 70% of the body.
  const at = 512 - 50 * scale;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <title>MoonVane</title>
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="${look.base}"/><stop offset="1" stop-color="${look.mantle}"/>
  </linearGradient></defs>
  <rect x="100" y="100" width="824" height="824" rx="185" fill="url(#g)"/>
  <rect x="100.5" y="100.5" width="823" height="823" rx="184.5" fill="none" stroke="${look.edge}"/>
  <g transform="translate(${at} ${at}) scale(${scale})">
    <path d="${CRESCENT_PATH}" fill="${look.crescent}"/>
    <path d="${VANE_PATH}" fill="${look.vane}"/>
    <circle cx="${PIVOT.cx}" cy="${PIVOT.cy}" r="${PIVOT.r}" fill="${look.crescent}"/>
  </g>
</svg>`;
}

/** The iPhone app's icon and its mark (apps/iphone): the Crescent Vane alone, `scale` of the square it stands in. */
const vane = (crescent: string, moon: string, scale = 1, ground = ""): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${ground}
  <g transform="translate(${50 - 50 * scale} ${50 - 50 * scale}) scale(${scale})">
    <path d="${CRESCENT_PATH}" fill="${crescent}"/><path d="${VANE_PATH}" fill="${moon}"/>
    <circle cx="${PIVOT.cx}" cy="${PIVOT.cy}" r="${PIVOT.r}" fill="${crescent}"/>
  </g>
</svg>`;

/** Mauve, so it is told from the page on the Home Screen, which has the dark one. iOS cuts the corners. */
const phoneApp = vane(
  mocha.base,
  "#11111b",
  2 / 3,
  `<defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="${mocha.crescent}"/><stop offset="1" stop-color="#b893e3"/></linearGradient></defs>
  <rect width="100" height="100" fill="url(#g)"/>`,
);

/** One colour, alpha only: macOS tints a template image to fit the menu bar. Uses the optical 16-grid cut. */
const template = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16">
  <path d="${SMALL_CRESCENT_PATH}" fill="#000"/><path d="${SMALL_VANE_PATH}" fill="#000"/>
</svg>`;

/** The Mac's menu bar while something waits: a tile as wide as the template, in Latte's peach, which reads on a light
 *  bar and a dark one alike. */
const waitingTile = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16">
  <rect width="16" height="16" rx="4" fill="${lattePeach}"/>
  <g transform="translate(2 1.9) scale(.76)" fill="${mocha.base}"><path d="${SMALL_CRESCENT_PATH}"/><path d="${SMALL_VANE_PATH}"/></g>
</svg>`;

/** The same on a Linux panel, which shows the app icon. */
const linuxWaiting: Look = {
  base: lattePeach,
  mantle: lattePeach,
  edge: lattePeach,
  crescent: mocha.base,
  vane: mocha.base,
};

// Settings › Appearance › Dock icon picks Mocha or Latte, or follows the theme, so each state comes in both.
const states: Record<string, Look> = {
  "dock-idle": mocha,
  "dock-waiting": { ...mocha, crescent: peach, vane: peach },
  "dock-working": { ...mocha, vane: "#89b4fa" },
  "dock-done": { ...mocha, vane: "#a6e3a1" },
  "dock-idle-latte": latte,
  "dock-waiting-latte": { ...latte, crescent: lattePeach, vane: lattePeach },
  "dock-working-latte": { ...latte, vane: "#1e66f5" },
  "dock-done-latte": { ...latte, vane: "#40a02b" },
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
  // iOS cuts its own corners, so the Home Screen icon is the body alone, edge to edge.
  const home = appIcon(mocha).replace('viewBox="0 0 1024 1024"', 'viewBox="156 156 712 712"');
  writeFileSync(new URL("../src/renderer/public/phone-icon.png", import.meta.url), await render(home, 180));
  const app = new URL("../apps/iphone/assets/", import.meta.url);
  writeFileSync(new URL("icon.png", app), await render(phoneApp, 1024));
  writeFileSync(new URL("mark-mocha.png", app), await render(vane(mocha.crescent, mocha.vane), 168));
  writeFileSync(new URL("mark-latte.png", app), await render(vane("#8737ed", latte.vane), 168));
  writeFileSync(new URL("icon-latte.png", out), await render(appIcon(latte), 1024));
  const entries = [];
  for (const [type, size] of Object.entries(ICNS_TYPES))
    entries.push({ type, png: await render(appIcon(mocha), size) });
  writeFileSync(new URL("icon.icns", out), icns(entries));
  for (const [name, look] of Object.entries(states)) {
    writeFileSync(new URL(`${name}.png`, out), await render(appIcon(look), 512));
  }
  for (const [name, svg] of [
    ["trayTemplate", template],
    ["trayWaiting", waitingTile],
  ] as const) {
    writeFileSync(new URL(`${name}.png`, out), await render(svg, 16));
    writeFileSync(new URL(`${name}@2x.png`, out), await render(svg, 32));
  }
  writeFileSync(new URL("trayLinux.png", out), await render(appIcon(mocha), 22));
  writeFileSync(new URL("trayLinuxWaiting.png", out), await render(appIcon(linuxWaiting), 22));
} finally {
  await browser.close();
}
