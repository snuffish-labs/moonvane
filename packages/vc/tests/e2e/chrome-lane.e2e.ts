import { afterAll, afterEach, describe, expect, it } from "vitest";
import { type App, canRun, closeBrowser, frame, openApp, openDrawer, viewMenu } from "./harness.js";

let app: App | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});
afterAll(closeBrowser);

const PICK = (rec: string) => `<div class="options">
  <div class="option" data-choice="a"><div class="content"><h3>Split</h3></div></div>
  <div class="option" data-choice="b"><div class="content"><h3>Plain</h3></div></div>
</div><div class="recommend"><span class="recommended" data-confidence="high" data-for="${rec}">Recommended</span></div>`;

/** The chat rail's width in px, as laid out. */
const railWidth = (a: App) => a.page.locator(".rail").evaluate((el) => el.getBoundingClientRect().width);
const focusedName = (a: App) =>
  a.page.evaluate<string | null>(
    `document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent ?? null`,
  );

describe.skipIf(!canRun)("end to end: chrome popovers, toasts and the divider", () => {
  it("the desktop has no rail strip: the chat starts at the session view's left edge, and View holds Maximize and Export", async () => {
    app = await openApp();
    const { hub, page } = app;
    void hub.screens.show("first.html", PICK("a"));
    await frame(page).getByText("Split").waitFor();
    expect(await page.locator(".rail-strip").count()).toBe(0);
    expect(await page.getByRole("button", { name: "More", exact: true }).count()).toBe(0);
    expect((await page.locator(".rail").boundingBox())!.x).toBe((await page.locator(".body").boundingBox())!.x);
    await viewMenu(page);
    await page.getByRole("button", { name: /Maximize/ }).click();
    await expect.poll(() => page.locator(".body.max").count()).toBe(1);
    await viewMenu(page);
    expect(await page.getByRole("button", { name: /Export/ }).count()).toBe(1);
    await page.getByRole("button", { name: /Restore/ }).click();
    await expect.poll(() => page.locator(".body.max").count()).toBe(0);
  });

  it("phone ⋯ menu: Escape closes it and its scrim, focus returns to ⋯, and nothing else reacts", async () => {
    app = await openApp();
    const { page } = app;
    await page.setViewportSize({ width: 375, height: 812 });
    const more = page.getByRole("button", { name: "More", exact: true });
    const menu = page.getByRole("menu");
    await more.click();
    await expect.poll(() => menu.count()).toBe(1);
    expect(await page.locator(".bar-more-scrim").count()).toBe(1);
    // The phone has a top bar: the scrim starts under it, not over it.
    const bar = (await page.locator(".app > .bar").boundingBox())!;
    expect((await page.locator(".bar-more-scrim").boundingBox())!.y).toBe(bar.y + bar.height);
    await page.keyboard.press("Escape");
    await expect.poll(() => menu.count()).toBe(0);
    expect(await page.locator(".bar-more-scrim").count()).toBe(0);
    expect(await focusedName(app)).toBe("More");
    // Escape went to the menu only: the chat tab is still showing and nothing was maximized.
    expect(await page.locator(".body.max").count()).toBe(0);
  });

  it("the arrival toast is reached by Tab, and its Open button opens the screen", async () => {
    app = await openApp();
    const { hub, page } = app;
    void hub.screens.show("first.html", PICK("a"));
    await frame(page).getByText("Split").click();
    await page.waitForTimeout(200);
    void hub.screens.show("sub.html", PICK("b"), undefined, {
      asker: { kind: "subagent", id: "t1", label: "Explore the header" },
    });
    const region = page.getByRole("region", { name: "Notifications" });
    await expect.poll(() => region.textContent()).toContain("sub.html");
    // The old toast was a click-only div; now Tab (F6 jumps into the region) reaches its button.
    // Start from the message box, before the toast region.
    await page.getByLabel("Message Claude").focus();
    await page.keyboard.press("F6");
    let seen = false;
    for (let i = 0; i < 5 && !seen; i++) {
      seen = (await focusedName(app)) === "Open";
      if (!seen) await page.keyboard.press("Tab");
    }
    expect(seen).toBe(true);
    await page.keyboard.press("Enter");
    await expect.poll(() => page.locator(".pane-file").first().textContent()).toBe("sub.html");
    await expect.poll(() => region.getByRole("button", { name: "Open" }).count()).toBe(0);
  });

  it("an error toast stays with a close button that clears it", async () => {
    app = await openApp();
    const { page } = app;
    // Stopping a subagent that does not exist makes the session answer this page with an error.
    await page.evaluate(`window.__kladlerToHub(JSON.stringify({ type: "stop-subagent", id: "nope" }))`);
    const region = page.getByRole("region", { name: "Notifications" });
    await expect.poll(() => region.textContent()).toContain("No such subagent.");
    await page.waitForTimeout(7000);
    expect(await region.textContent()).toContain("No such subagent.");
    await region.getByRole("button", { name: "Dismiss" }).click();
    await expect.poll(() => region.count()).toBe(0);
  });

  it("the divider drags across the screen frame, keeps its width px over a reload and a narrower window, double-click resets to 360", async () => {
    app = await openApp();
    const { hub, page } = app;
    void hub.screens.show("first.html", PICK("a"));
    await expect.poll(() => page.locator(".pane-file").count()).toBeGreaterThan(0);
    await page.evaluate(() => localStorage.setItem("vc.railWidth", "520"));
    await page.reload();
    await page.waitForLoadState("networkidle");
    await openDrawer(page);
    await expect.poll(() => railWidth(app!)).toBeGreaterThan(515);
    expect(await railWidth(app)).toBeLessThan(525);

    const handle = page.getByRole("separator", { name: "Resize chat" });
    const box = (await handle.boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(box.x + 150, y, { steps: 8 });
    await page.mouse.move(box.x - 100, y, { steps: 8 });
    await page.mouse.up();
    const dragged = await railWidth(app);
    expect(dragged).toBeGreaterThan(400);
    expect(dragged).toBeLessThan(430);
    const saved = Number(await page.evaluate(() => localStorage.getItem("vc.railWidth")));
    expect(Math.abs(saved - dragged)).toBeLessThan(3);
    await page.reload();
    await page.waitForLoadState("networkidle");
    await openDrawer(page);
    await expect.poll(async () => Math.abs((await railWidth(app!)) - saved)).toBeLessThan(3);

    await handle.dblclick();
    await expect.poll(async () => Math.abs((await railWidth(app!)) - 360)).toBeLessThan(2);
    // Not collapsed: the chat is still there and the saved width is the default.
    expect(await page.locator("[data-collapsed]").count()).toBe(0);
    expect(await page.evaluate(() => localStorage.getItem("vc.railWidth"))).toBe("360");

    // A narrower window keeps the chat at its width; it gives way only when the screen would lose its minimum.
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect.poll(async () => Math.abs((await railWidth(app!)) - 360)).toBeLessThan(2);
    await page.setViewportSize({ width: 900, height: 900 });
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect.poll(async () => Math.abs((await railWidth(app!)) - 360)).toBeLessThan(2);
    expect(await page.evaluate(() => localStorage.getItem("vc.railWidth"))).toBe("360");
  });

  it("at 1440px the chat stays beside a new screen and the inspector docks as a 256px column; below 1200px it folds to a chip", async () => {
    app = await openApp();
    const { hub, page } = app;
    await page.setViewportSize({ width: 1440, height: 900 });
    void hub.screens.show("dock.html", PICK("a"));
    await frame(page).getByText("Split").waitFor();
    expect(await page.locator(".body.max").count()).toBe(0);
    const box = (sel: string) =>
      page
        .locator(sel)
        .first()
        .evaluate((el) => {
          const r = el.getBoundingClientRect();
          return { left: r.left, right: r.right, width: r.width, top: r.top, bottom: r.bottom };
        });
    const [stage, inspector, wrap] = [
      await box(".stage-wrap > .frame-stage"),
      await box(".inspector"),
      await box(".stage-wrap"),
    ];
    expect(Math.round(inspector.width)).toBe(256);
    expect(inspector.left).toBeGreaterThanOrEqual(stage.right - 1);
    expect(Math.round(inspector.right)).toBe(Math.round(wrap.right));
    expect(Math.round(inspector.bottom)).toBe(Math.round(wrap.bottom));
    expect(await page.getByRole("button", { name: /Send to Claude/ }).isVisible()).toBe(true);
    await page.setViewportSize({ width: 1100, height: 900 });
    await expect.poll(() => page.locator(".insp-chip").isVisible()).toBe(true);
    expect(await page.getByRole("button", { name: /Send to Claude/ }).isVisible()).toBe(false);
  });

  it("a screen wears the app's theme until ☾ Dark is pressed", async () => {
    app = await openApp();
    const { hub, page } = app;
    await page.emulateMedia({ colorScheme: "dark" });
    void hub.screens.show("theme.html", PICK("a"));
    await frame(page).getByText("Split").waitFor();
    const darkButton = (await viewMenu(page)).getByRole("button", { name: /Dark/ });
    await expect.poll(() => darkButton.getAttribute("aria-pressed")).toBe("true");
    await expect.poll(() => frame(page).locator("html.vc-theme-dark, body.vc-theme-dark").count()).toBe(1);
    await page.emulateMedia({ colorScheme: "light" });
    await expect.poll(() => darkButton.getAttribute("aria-pressed")).toBe("false");
    await darkButton.click();
    await page.emulateMedia({ colorScheme: "dark" });
    await page.emulateMedia({ colorScheme: "light" });
    await expect.poll(() => darkButton.getAttribute("aria-pressed")).toBe("true");
  });
});
