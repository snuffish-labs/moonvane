import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { type Browser, chromium } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, it } from "vitest";
import { railData } from "../../src/renderer/example/rail-data.js";
import type { FeatureGroup } from "../../src/renderer/tour/features/feature.js";
import { exampleFor, lookOf, type Show } from "../../src/shared/example.js";
import { DEFAULT_KEY_MAP } from "../../src/shared/key-map.js";
import { DEFAULT_SETTINGS } from "../../src/shared/settings.js";
import { FOCUS_RULE, installAtTop } from "./top-bridge.js";
import { windowReady } from "./window-ready.js";

const root = resolve(import.meta.dirname, "..", "..");
const shots = resolve(root, "dist", "screenshots", "demonstrations");
const COMPUTERS = {
  Mac: {
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    viewport: { width: 1200, height: 760 },
  },
  // The least the Tour gives an example, as in a window of the size the app opens with.
  Linux: { userAgent: "Mozilla/5.0 (X11; Linux x86_64)", viewport: { width: 960, height: 560 } },
};

/**
 * Plays every demonstration of a group to its last step, in the example as the Tour frames it. Each step fails when what
 * it says must show doesn't, so a key that was rebound or a button that was renamed fails here, by the feature. Every
 * group calls it from a file of its own, which CI spreads over its shards.
 */
export function playsAll(group: FeatureGroup): void {
  let server: Awaited<ReturnType<typeof preview>>;
  let browser: Browser;
  let url: string;

  beforeAll(async () => {
    server = await preview({
      configFile: resolve(root, "vite.renderer.config.ts"),
      preview: { port: 4431, strictPort: false },
    });
    const local = server.resolvedUrls?.local[0];
    if (!local) throw new Error("vite preview printed no local URL");
    url = local;
    browser = await chromium.launch({
      args: [FOCUS_RULE],
      ...(process.env.CHROMIUM_PATH && { executablePath: process.env.CHROMIUM_PATH }),
    });
    mkdirSync(shots, { recursive: true });
  }, 60_000);

  afterAll(async () => {
    await browser?.close();
    await new Promise<void>((done, fail) => (server ? server.httpServer.close((e) => (e ? fail(e) : done())) : done()));
  });

  const demonstrated = group.features.flatMap(({ id, demonstration }) =>
    demonstration ? [{ id, steps: demonstration.steps.length }] : [],
  );
  // The keys are written and pressed in another way off a Mac.
  const played = Object.entries(COMPUTERS).flatMap(([on, computer]) =>
    demonstrated.map((one) => ({ ...one, on, computer })),
  );
  it.for(played)("$id, on $on", async ({ id, steps, on, computer }, { expect }) => {
    const page = await browser.newPage({
      ...computer,
      ...{ colorScheme: "dark", reducedMotion: "reduce" },
    });
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    await installAtTop(page, railData(3));
    await page.goto(url);
    await windowReady(page);
    const place = exampleFor(new URL(url));
    const look = { ...lookOf(DEFAULT_SETTINGS), theme: "mocha" as const };
    await page.evaluate(
      ({ src }) => {
        const frame = document.createElement("iframe");
        Object.assign(frame, { id: "example", title: "Example", src });
        frame.allow = "focus-without-user-activation 'none'";
        frame.style.cssText = "position:fixed;inset:0;width:100%;height:100%;z-index:9999;border:0";
        const answers: unknown[] = [];
        window.addEventListener("message", (e) => e.source === frame.contentWindow && answers.push(e.data));
        Object.assign(window, { answers, loaded: new Promise((done) => frame.addEventListener("load", done)) });
        document.body.append(frame);
      },
      { src: place.src },
    );
    await page.evaluate("loaded");
    for (let step = 1; step <= steps; step++) {
      const show: Show = { type: "show", feature: id, step, look, keys: DEFAULT_KEY_MAP };
      await page.evaluate(
        ({ show, origin }) =>
          document.querySelector<HTMLIFrameElement>("#example")?.contentWindow?.postMessage(show, origin),
        { show, origin: place.origin },
      );
      const answers = () => page.evaluate<unknown[]>("answers");
      await expect.poll(answers, { timeout: 25_000 }).toHaveLength(step);
      const said = (await answers()).at(-1);
      const failed = (said as { type?: string }).type !== "there";
      if (failed) await page.screenshot({ path: resolve(shots, `${id}-${step}-failed-on-${on}.png`) });
      expect(said).toEqual({ type: "there", feature: id, step });
    }
    // It never had the keyboard, as in the Tour. A picture counts as the user being in every frame, so it comes last.
    expect(await page.evaluate("document.activeElement.id")).not.toBe("example");
    if (on === "Mac") await page.screenshot({ path: resolve(shots, `${id}.png`) });
    expect(errors).toEqual([]);
    await page.close();
  });
}
