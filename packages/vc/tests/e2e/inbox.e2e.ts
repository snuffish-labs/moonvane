import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { type App, canRun, closeBrowser, frame, openApp } from "./harness.js";

let app: App | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});
afterAll(closeBrowser);

const PICK = (rec: string) => `<div class="options">
  <div class="option" data-choice="a"><h3>Plain${rec === "a" ? ' <span class="recommended">Recommended</span>' : ""}</h3></div>
  <div class="option" data-choice="b"><h3>Split${rec === "b" ? ' <span class="recommended">Recommended</span>' : ""}</h3></div>
</div>`;

describe.skipIf(!canRun)("end to end: the question inbox (D4)", () => {
  it("two screens open (Claude's and a subagent's), answered out of order from the Inbox", async () => {
    app = await openApp();
    const { hub, page } = app;
    const claude = hub.screens.show("claude.html", PICK("a"));
    const sub = hub.screens.show("sub.html", PICK("b"), undefined, {
      asker: { kind: "subagent", id: "t1", label: "Explore" },
    });
    // The untouched Claude screen gives way to the newer one.
    await expect.poll(() => page.locator(".pane-file").first().textContent()).toBe("sub.html");
    const inbox = page.getByRole("button", { name: /Inbox/ });
    await expect.poll(() => inbox.textContent()).toContain("2");
    await inbox.click();
    await expect
      .poll(() => page.locator(".inbox-list li").allTextContents())
      .toEqual([expect.stringMatching(/^claude\.htmlMain/), expect.stringMatching(/^sub\.htmlExplore/)]);
    await page.locator(".inbox-list").getByText("claude.html").click();
    await expect.poll(() => page.locator(".pane-file").first().textContent()).toBe("claude.html");
    await frame(page).getByText("Split").click();
    await page.getByRole("button", { name: /^Send to Claude/ }).click();
    const r = await claude;
    expect(r).toMatchObject({ status: "sent", file: "claude.html", result: { choices: ["b"] } });
    // The next in the inbox opens by itself.
    await expect.poll(() => page.locator(".pane-file").first().textContent()).toBe("sub.html");
    await expect.poll(() => page.getByRole("button", { name: /Inbox/ }).count()).toBe(0);
    await frame(page).getByText("Plain").click();
    await page.getByRole("button", { name: /^Send to Claude/ }).click();
    expect(await sub).toMatchObject({ status: "sent", file: "sub.html", result: { choices: ["a"] } });
  });

  it("a screen that arrives while the user is mid-edit waits in the inbox, with a toast", async () => {
    app = await openApp();
    const { hub, page } = app;
    void hub.screens.show("first.html", PICK("a"));
    await frame(page).getByText("Split").click();
    await page.waitForTimeout(200);
    void hub.screens.show("sub.html", PICK("b"), undefined, {
      asker: { kind: "subagent", id: "t1", label: "Explore the header" },
    });
    const toast = page.getByRole("region", { name: "Notifications" });
    await expect.poll(() => toast.textContent()).toContain("sub.html from Explore the header waits in the Inbox.");
    expect(await page.locator(".pane-file").first().textContent()).toBe("first.html");
    await toast.getByRole("button", { name: "Open" }).click();
    await expect.poll(() => page.locator(".pane-file").first().textContent()).toBe("sub.html");
  });

  it("Accept recommended sends the recommendation as is, marked acceptedDefault", async () => {
    app = await openApp();
    const { hub, page, files } = app;
    const o = hub.screens.show("q.html", PICK("b"));
    await frame(page).getByText("Plain").click();
    const accept = page.getByRole("button", { name: /Accept recommended/ });
    await expect.poll(() => accept.count()).toBe(1);
    expect(await accept.locator(".kbd").textContent()).toMatch(/R/);
    await accept.click();
    expect(await o).toMatchObject({
      status: "sent",
      result: { choices: ["b"], recommended: ["b"], acceptedDefault: true },
    });
    expect(readFileSync(join(files.dir, "decisions.md"), "utf8")).toContain("Accepted the recommendation");
  });
});
