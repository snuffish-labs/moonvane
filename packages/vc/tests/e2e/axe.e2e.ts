import { createRequire } from "node:module";
import type { Page } from "playwright-core";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { canRun, closeBrowser, frame, openApp, type App } from "./harness.js";

// axe-core is Klådler's dev dependency (its visual check), hoisted to the workspace root.
const axeSource = (createRequire(import.meta.url)("axe-core") as { source: string }).source;

let app: App | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});
afterAll(closeBrowser);

const SCREEN = `<!doctype html><html><body><h1>Checkout</h1><p>Pay with card.</p></body></html>`;

/**
 * axe's serious and critical issues on the page as it is, in Mocha and in Latte. vc's screens are the session's own
 * pages, on another origin, so axe leaves their frames out; the page around them is Klådler's.
 */
async function issues(page: Page, where: string): Promise<string[]> {
  const found: string[] = [];
  for (const colorScheme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    if (!(await page.evaluate<boolean>("Boolean(window.axe)"))) await page.addScriptTag({ content: axeSource });
    // A string script: tests typecheck without the DOM lib.
    // label-content-name-mismatch (WCAG 2.5.3) is off until vc's own pane buttons name their key chips (plan 2c).
    const results = (await page.evaluate(
      `axe.run({ exclude: [["iframe.screen-frame"]] }, { rules: { "label-content-name-mismatch": { enabled: false } } })`,
    )) as {
      violations: { id: string; impact: string | null; nodes: { target: string[]; failureSummary?: string }[] }[];
    };
    found.push(
      ...results.violations
        .filter((v) => v.impact === "serious" || v.impact === "critical")
        .flatMap((v) => v.nodes.map((n) => `${where} (${colorScheme}): ${v.id} ${n.target.join(" ")} ${n.failureSummary ?? ""}`)),
    );
  }
  return found;
}

const signal = () => ({ signal: new AbortController().signal, toolUseID: "t1" }) as never;

describe.skipIf(!canRun)("end to end: accessibility of a session in the window", () => {
  it("has no serious or critical axe issues in the session view, its cards, the Review tab and Needs you", async () => {
    app = await openApp();
    const { hub, page } = app;
    void hub.screens.show("checkout.html", SCREEN);
    await frame(page).getByText("Pay with card.").waitFor();
    // One approval and one question wait in the chat.
    void hub.cards.canUseTool("Bash", { command: "npm test", description: "Run the tests" }, signal());
    void hub.cards.canUseTool(
      "AskUserQuestion",
      {
        questions: [
          {
            question: "How many retries?",
            header: "Retries",
            multiSelect: false,
            options: [
              { label: "Three", description: "With backoff" },
              { label: "Five", description: "For flaky gateways" },
            ],
          },
        ],
      },
      signal(),
    );
    await page.getByRole("group", { name: /Question · Retries/ }).waitFor();
    const found = await issues(page, "session");

    await page.keyboard.press("Control+Shift+R");
    await page.locator(".kd-review").waitFor();
    found.push(...(await issues(page, "Review tab")));

    // Main's queue, as Needs you gets it: the session's own waiting cards.
    const waiting = hub.cards.cards().map((card) => ({ sessionId: "1", card }));
    await page.addInitScript(`window.kladler.needsYou.onQueue = (fn) => { fn(${JSON.stringify(waiting)}, []); return () => {}; };`);
    await page.reload();
    await page.waitForLoadState("networkidle");
    await page.keyboard.press("Control+0");
    await page.getByRole("heading", { name: "Needs you" }).waitFor();
    found.push(...(await issues(page, "Needs you")));

    expect(found).toEqual([]);
  });
});
