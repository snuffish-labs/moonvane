import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import axe from "axe-core";
import { type Browser, chromium } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Project, SettingsSnapshot } from "../../src/ipc.js";
import { SECTIONS } from "../../src/renderer/settings/SettingsView.js";
import { DEFAULT_SETTINGS } from "../../src/settings.js";

/**
 * Opens the built Settings page (`npm run build`'s dist/renderer) in Chromium at its window's 1120×800, with a stub of
 * main's bridge, and screenshots each section in Mocha and Latte to dist/screenshots, then runs axe over each.
 */
const root = resolve(import.meta.dirname, "..", "..");
const shots = resolve(root, "dist", "screenshots");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

const settings: SettingsSnapshot = {
  ...DEFAULT_SETTINGS,
  trustedFolders: { "/home/me/Projects/shop-api": "fingerprint" },
  file: "~/.config/kladler/settings.json",
  launchAtLogin: false,
  claude: {
    model: "opus",
    defaultMode: "plan",
    rules: { allow: ["Bash(npm test)", "Read(./docs/**)"], ask: [], deny: ["Bash(rm -rf:*)"] },
  },
};
const projects: Project[] = [
  {
    path: "/home/me/Projects/shop-api",
    name: "shop-api",
    lastUsed: 0,
    sessions: 1,
    overrides: { model: { value: "sonnet", file: "settings.local.json" }, defaultMode: null },
  },
  {
    path: "/home/me/Projects/kladler",
    name: "kladler",
    lastUsed: 0,
    sessions: 1,
    overrides: { model: null, defaultMode: null },
  },
];

/** Main's side of `window.kladler` for the Settings page: these answers, and nothing changes. */
const stub = `(() => {
  const settings = ${JSON.stringify(settings)};
  const projects = ${JSON.stringify(projects)}.map((p) => ({ ...p, lastUsed: Date.now() - 3600000, sessions: 1 }));
  window.kladler = {
    settings: {
      onChange(fn) { fn(settings); return () => {}; },
      onFind() { return () => {}; },
      set: async () => {},
      projects: async () => projects,
      setProject: async () => projects,
      devOps: { account: async () => ({ state: "signed-out" }) },
    },
  };
})()`;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4174, strictPort: false },
  });
  const local = server.resolvedUrls?.local[0];
  if (!local) throw new Error("vite preview printed no local URL");
  url = new URL("settings.html", local).href;
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  mkdirSync(shots, { recursive: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done, fail) => (server ? server.httpServer.close((e) => (e ? fail(e) : done())) : done()));
});

describe.each([
  ["mocha", "dark"],
  ["latte", "light"],
] as const)("the Settings window in %s", (mode, colorScheme) => {
  it("has a screenshot of each section and no serious or critical axe issues", async () => {
    // Reduced motion holds anything moving still, so screenshots and contrast are the same on every run.
    const page = await browser.newPage({
      viewport: { width: 1120, height: 800 },
      colorScheme,
      reducedMotion: "reduce",
    });
    await page.addInitScript(stub);
    await page.goto(url);
    await page.evaluate("document.fonts.ready");
    await page.addScriptTag({ content: axe.source });
    const issues: string[] = [];
    for (const section of SECTIONS) {
      await page.getByRole("button", { name: section.title, exact: true }).click();
      await page.getByRole("heading", { level: 1, name: section.title }).waitFor();
      await page.screenshot({ path: resolve(shots, `settings-${section.id}-${mode}.png`) });
      // A string script: tests typecheck without the DOM lib's window.axe.
      const results = (await page.evaluate("axe.run(document)")) as axe.AxeResults;
      issues.push(
        ...results.violations
          .filter((v) => v.impact === "serious" || v.impact === "critical")
          .flatMap((v) =>
            v.nodes.map((n) => `${section.id}: ${v.id} (${v.impact}): ${n.target.join(" ")} ${n.failureSummary ?? ""}`),
          ),
      );
    }
    await page.close();
    expect(issues).toEqual([]);
  }, 60_000);
});
