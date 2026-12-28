import type { Page } from "playwright-core";
import { expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { csvOpensPull } from "../../src/renderer/example/cloud-csv-data.js";
import { phaseHello } from "../../src/renderer/example/plans-data.js";
import { browser, builtWindow, url } from "./compare-boards.js";
import { past, sessions } from "./compare-data.js";
import { windowReady } from "./window-ready.js";

/** The sheets with longer texts in them: a handoff's sections, and what a pull request says. */
builtWindow(4497);

const handoff: NonNullable<BridgeData["handoff"]> = {
  ...{ title: "Checkout rewrite", from: null, to: null, file: "/work/shop/docs/handoffs/checkout-rewrite/1.md" },
  outline: {
    goal: "Rewrite checkout as three steps.",
    done: "The payment service, with tests.",
    decisions: ["The key is made in the `client`."],
    didntWork: [],
    next: ["Cart summary", "Payment step"],
    readFirst: ["docs/plan.md"],
    questions: [],
  },
  checks: { branch: "checkout", commit: "a41c9e2", uncommitted: 0, tokens: 1, tests: null, pull: null },
};

async function page(data: BridgeData, ...keys: string[]): Promise<Page> {
  const p = await browser.newPage({
    ...{ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" },
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
  });
  await p.addInitScript(installBridge, data);
  await p.goto(url);
  await windowReady(p);
  for (const key of keys) await p.keyboard.press(key);
  return p;
}

const has = (p: Page) => p.evaluate(() => document.activeElement?.getAttribute("aria-label"));

it.concurrent("goes on in the same section of a handoff as its text turns to markdown and back", async () => {
  const data = {
    past,
    sessions,
    waiting: [],
    inbox: { state: "signed-out" as const },
    diffs: [],
    handoff,
    said: { "1": [phaseHello] },
  };
  const p = await page(data, "Meta+1", "Meta+Shift+h");
  const next = p.getByRole("textbox", { name: "Next steps" });
  await next.and(p.locator(".kd-prose")).waitFor();
  // The sheet opens on the handoff, not in one of its sections.
  expect(await has(p)).toBeNull();
  await next.getByText("Payment step").click();
  await p.keyboard.press("End");
  await p.keyboard.press("Enter");
  await p.keyboard.type("Say why a card was *declined*");
  await p.keyboard.press("Meta+/");
  expect(await has(p)).toBe("Next steps");
  expect(await next.inputValue()).toBe("- Cart summary\n- Payment step\n- Say why a card was *declined*");
  expect(await p.getByRole("textbox", { name: "Decisions and why" }).inputValue()).toBe(
    "- The key is made in the `client`.",
  );
  await p.keyboard.type(" today");
  await p.keyboard.press("Meta+/");
  expect(await has(p)).toBe("Next steps");
  expect(await next.locator("em").innerText()).toBe("declined");
  // Esc closes a menu that is open, and only then the sheet.
  await p.keyboard.press("Enter");
  await p.keyboard.type("/");
  await p.getByRole("listbox", { name: "Add" }).waitFor();
  await p.keyboard.press("Escape");
  await p.getByRole("listbox", { name: "Add" }).waitFor({ state: "detached" });
  expect(await next.count()).toBe(1);
  await p.keyboard.press("Escape");
  await next.waitFor({ state: "detached" });
  await p.close();
}, 60_000);

it.concurrent("writes a pull request's description as it will be read", async () => {
  const p = await page(csvOpensPull, "Meta+1");
  await p.getByRole("button", { name: "Open a pull request…" }).click();
  await p.getByText("Claude’s draft, from the 3 commits").waitFor();
  const field = p.getByRole("textbox", { name: "Description" });
  await field.and(p.locator(".kd-prose")).waitFor();
  await field.click();
  await p.keyboard.press("Control+a");
  await p.keyboard.press("Backspace");
  await p.keyboard.press("Backspace");
  await p.keyboard.type("## Why");
  await p.keyboard.press("Enter");
  await p.keyboard.type("- **All** of it");
  expect(await field.getByRole("heading").innerText()).toBe("Why");
  await p.keyboard.press("Meta+/");
  expect(await field.inputValue()).toBe("## Why\n\n- **All** of it");
  expect(await has(p)).toBe("Description");
  await p.close();
}, 60_000);
