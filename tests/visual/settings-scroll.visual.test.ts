import type { Locator, Page } from "playwright-core";
import { expect, it } from "vitest";
import { browser, builtWindow, url } from "./compare-boards.js";
import { pickMore } from "./more.js";
import { settingsStub, showSettings } from "./settings-bridge.js";

/** Settings' one page in the built window: the list follows the scroll, and what asks outside the window waits. */
builtWindow(4478);

/** Main's answers, with what was asked of it kept in `window.asked`, and a change that fails. */
const watched = `(() => {
  const { settings } = window.moonvane;
  window.asked = [];
  const watch = (of, key, name) => {
    const ask = of[key];
    of[key] = (...args) => (window.asked.push(name), ask(...args));
  };
  watch(settings.claude, "account", "Claude Code");
  watch(settings.devOps, "account", "Azure DevOps");
  watch(settings.gitHub, "repositories", "GitHub");
  watch(settings.servers, "list", "servers");
  watch(settings.plugins, "list", "plugins");
  watch(settings.phone, "look", "phone");
  settings.set = async () => { throw new Error("disk full"); };
})()`;

const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)";
async function open(section: string): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 1120, height: 800 }, colorScheme: "dark", userAgent: MAC });
  await showSettings(page, url, section, [settingsStub, watched]);
  return page;
}
const asked = (page: Page) => page.evaluate("[...new Set(window.asked)].sort()");
const scroller = (page: Page) => page.locator(".kd-settings-main");
const current = (page: Page) => page.locator('.kd-settings-section[aria-current="page"]');
/** How far a section is under the page's top. */
const under = (page: Page, name: string) =>
  page.getByRole("region", { name, exact: true }).evaluate(
    // `+ 0` for the -0 a pixel's part can round to.
    (s) => Math.round(s.getBoundingClientRect().top - (s.parentElement?.getBoundingClientRect().top ?? 0)) + 0,
  );

it("marks the section at the page's top as you scroll, to the last one, and asks nothing before you come near it", async () => {
  const page = await open("General");
  await page.getByRole("heading", { level: 1, name: "Advanced" }).waitFor();
  expect(await asked(page)).toEqual([]);
  // Going far doesn't load what lies between.
  await page.getByRole("button", { name: "Advanced", exact: true }).click();
  await expect.poll(() => under(page, "Advanced")).toBe(0);
  await page.getByRole("button", { name: "General", exact: true }).click();
  await expect.poll(() => under(page, "General")).toBe(0);
  expect(await asked(page)).toEqual([]);

  await scroller(page).hover();
  const [first = "", ...rest] = await page.locator(".kd-settings-section").allTextContents();
  const inset = await under(page, first);
  for (const name of rest) {
    // Again while it isn't marked: the page still fills in. On a slow computer the scroll comes late, and the mark later.
    const scrollTo = async () => {
      await page.mouse.wheel(0, (await under(page, name)) - inset);
      return current(page).textContent();
    };
    await expect.poll(scrollTo, { interval: 200 }).toBe(name);
  }
  expect(await asked(page)).toEqual(["Azure DevOps", "Claude Code", "GitHub", "phone", "plugins", "servers"]);
  await page.close();
});

it("lands on the section you click while those over it still fill in", async () => {
  const page = await open("Projects");
  await expect.poll(() => asked(page)).toContain("servers");
  await page.getByText("commit-commands", { exact: true }).waitFor();
  expect(await under(page, "Projects")).toBe(0);
  for (const name of ["Advanced", "Accounts", "General", "Phone"]) {
    await page.getByRole("button", { name, exact: true }).click();
    await expect.poll(() => under(page, name)).toBe(0);
    expect(await current(page).textContent()).toBe(name);
  }
  await page.close();
});

it("comes back to where you were after a search, and when you open Settings again", async () => {
  const page = await open("Sessions");
  await scroller(page).hover();
  await page.mouse.wheel(0, 300);
  await page.waitForTimeout(200);
  const place = await under(page, "Sessions");
  expect(place).toBeLessThan(0);

  const search = page.getByRole("searchbox", { name: "Search settings" });
  await search.fill("accent");
  await page.getByRole("heading", { level: 1, name: "Sessions" }).waitFor({ state: "detached" });
  expect(await under(page, "Appearance")).toBe(0);
  await search.fill("");
  await expect.poll(() => under(page, "Sessions")).toBe(place);
  expect(await current(page).textContent()).toBe("Sessions");

  await search.press("Escape");
  await page.keyboard.press("Escape");
  await scroller(page).waitFor({ state: "detached" });
  await pickMore(page, "Settings");
  await page.getByRole("heading", { level: 1, name: "Sessions" }).waitFor();
  await expect.poll(() => under(page, "Sessions")).toBe(place);
  await page.close();
});

it("goes to a section or group among what a search found, also one that hasn't loaded, and keeps the search", async () => {
  const page = await open("General");
  const search = page.getByRole("searchbox", { name: "Search settings" });
  await search.fill("a");
  const list = page.getByRole("navigation", { name: "Settings sections" });
  await list.getByRole("button", { name: /^Vim \d/ }).click();
  await expect.poll(() => under(page, "Vim")).toBeLessThan(700);
  await list.getByRole("button", { name: /^Sessions \d/ }).click();
  await expect.poll(() => under(page, "Sessions")).toBe(0);
  expect(await search.inputValue()).toBe("a");
  // Until you come near what hasn't loaded, the sum says that there is more.
  expect(await list.getByRole("status").textContent()).toMatch(/^\d+\+ found$/);
  expect(await asked(page)).not.toContain("plugins");
  await list.getByRole("button", { name: /^Servers and plugins/ }).click();
  await list.getByRole("button", { name: /^Servers and plugins \d+$/ }).waitFor();
  await expect.poll(() => under(page, "Servers and plugins")).toBe(0);
  await page.close();
});

it("unfolds the section you are in, marks the group at the top, and goes to the one you click", async () => {
  const page = await open("Sessions");
  const list = page.getByRole("group", { name: "Sessions" }).getByRole("button");
  const marked = page.locator('.kd-settings-to-group[aria-current="location"]');
  expect(await list.allTextContents()).toEqual([
    "Defaults for new sessions",
    "Drawings",
    "Handoffs between phases",
    "Coordinator",
  ]);
  expect(await marked.allTextContents()).toEqual(["Defaults for new sessions"]);

  await list.filter({ hasText: "Handoffs" }).click();
  await expect.poll(() => marked.allTextContents()).toEqual(["Handoffs between phases"]);
  const at = (locator: Locator) => locator.evaluate((el) => el.getBoundingClientRect());
  const [name, caps] = [
    page.getByRole("heading", { level: 1, name: "Sessions" }),
    page.getByRole("heading", { level: 2, name: "Handoffs between phases" }),
  ];
  const [nameAt, capsAt] = [await at(name), await at(caps)];
  expect(capsAt.top).toBeGreaterThanOrEqual(nameAt.bottom);

  // Both stay while their rows pass under them.
  await scroller(page).hover();
  await page.mouse.wheel(0, 60);
  await page.waitForTimeout(150);
  expect(Math.abs((await at(name)).top - nameAt.top)).toBeLessThan(2);
  expect(Math.abs((await at(caps)).top - capsAt.top)).toBeLessThan(2);
  expect((await at(page.getByText("At the end of a phase", { exact: true }))).top).toBeLessThan(capsAt.bottom);
  await page.mouse.wheel(0, 160);
  await expect.poll(() => marked.allTextContents()).toEqual(["Coordinator"]);
  // A section with one group has nothing to unfold.
  await page.getByRole("button", { name: "Advanced", exact: true }).click();
  await expect.poll(() => current(page).textContent()).toBe("Advanced");
  expect(await page.locator(".kd-settings-to-group").count()).toBe(0);
  await page.close();
});

it("keeps a control that Tab goes to clear of the names that stay at the top", async () => {
  const page = await open("Vim");
  await page.getByRole("switch", { name: "Vim keys" }).focus();
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press("Shift+Tab");
    const hidden = await page.evaluate(() => {
      const el = document.activeElement;
      const section = el?.closest("[data-section]");
      const caps = el?.closest(".kd-settings-group")?.querySelector(".kd-settings-caps");
      const over = caps ?? section?.querySelector(".kd-settings-head");
      // The names themselves scroll away with the end of their section.
      return el && over && el.getBoundingClientRect().top < over.getBoundingClientRect().bottom - 1
        ? `${el.textContent} is under ${over.textContent}`
        : null;
    });
    expect(hidden).toBeNull();
  }
  await page.close();
});

it("goes from the list into the section you are in, and into what a search shows", async () => {
  const page = await open("Vim");
  const focused = () => page.evaluate("document.activeElement.closest('[data-section]')?.dataset.section");
  const list = page.getByRole("button", { name: "Vim", exact: true });
  await list.focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("l");
  await expect.poll(focused).toBe("vim");
  await page.getByRole("button", { name: "MoonVane · About" }).focus();
  await page.keyboard.press("Tab");
  expect(await focused()).toBe("vim");
  expect(await current(page).textContent()).toBe("Vim");

  // Accounts has loaded, over what this finds.
  await page.getByRole("button", { name: "Accounts", exact: true }).click();
  await page.getByText("sam@example.com").first().waitFor();
  const search = page.getByRole("searchbox", { name: "Search settings" });
  await search.fill("bug report");
  await page.getByRole("heading", { level: 1, name: "Advanced" }).waitFor();
  await expect.poll(() => page.getByText("sam@example.com").first().isVisible()).toBe(false);
  await page.getByRole("button", { name: /^Advanced \d/ }).focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("l");
  await expect.poll(focused).toBe("advanced");
  await page.close();
});

it("says why a change failed over the page, where it covers no section you go to", async () => {
  const page = await open("Vim");
  await page.getByRole("switch", { name: "Mode chip" }).click();
  const error = page.getByRole("alert");
  await error.waitFor();
  expect(await error.textContent()).toBe("disk full");
  await page.getByRole("button", { name: "Keyboard", exact: true }).click();
  await expect.poll(() => under(page, "Keyboard")).toBe(0);
  const [said, name] = [
    await error.boundingBox(),
    await page.getByRole("heading", { level: 1, name: "Keyboard" }).boundingBox(),
  ];
  if (!said || !name) throw new Error("not in sight");
  expect(said.y).toBeGreaterThan(0);
  expect(said.y + said.height).toBeLessThanOrEqual(name.y);
  await page.close();
});

it("still leaves on Esc once Accounts has loaded, with its list of repositories in the page", async () => {
  const page = await open("Accounts");
  await page.getByRole("combobox", { name: "Find a repository to track" }).fill("moon");
  await page.getByRole("listbox", { name: "Repositories found" }).waitFor({ state: "attached" });
  await page.getByRole("button", { name: "Vim", exact: true }).click();
  await expect.poll(() => under(page, "Vim")).toBe(0);
  await page.keyboard.press("Escape");
  await expect.poll(() => scroller(page).count()).toBe(0);
  await page.close();
});

it("runs the spinner's example only while it is in sight", async () => {
  const page = await open("Vim");
  const spins = () =>
    page
      .locator(".kd-settings-spinner .kd-spark")
      .evaluate((spark) => spark.checkVisibility({ contentVisibilityAuto: true }));
  await expect.poll(spins).toBe(false);
  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  await page.locator(".kd-settings-spinner").scrollIntoViewIfNeeded();
  await expect.poll(spins).toBe(true);
  await page.close();
});

it("keeps a section's name on one line at the very top in a narrow and low window, and squeezes nothing in the list", async () => {
  const page = await open("Servers and plugins");
  await page.setViewportSize({ width: 720, height: 600 });
  const rows = () => current(page).evaluate((b) => b.getBoundingClientRect().height);
  const height = await rows();
  await page.getByRole("button", { name: "Keyboard", exact: true }).click();
  await page.getByRole("group", { name: "Keyboard" }).waitFor();
  expect(await rows()).toBe(height);
  await page.getByRole("button", { name: "Servers and plugins", exact: true }).click();
  await expect.poll(() => under(page, "Servers and plugins")).toBe(0);
  await scroller(page).hover();
  await page.mouse.wheel(0, 60);
  await expect.poll(() => under(page, "Servers and plugins")).toBeLessThan(0);
  const head = page.getByRole("region", { name: "Servers and plugins", exact: true }).locator(".kd-settings-head");
  expect(
    await head.evaluate((h) => {
      const at = h.getBoundingClientRect();
      return {
        atTop: Math.round(at.top - (h.closest(".kd-settings-main")?.getBoundingClientRect().top ?? 0)) + 0,
        spills: [...h.children].some((c) => c.getBoundingClientRect().bottom > at.bottom),
      };
    }),
  ).toEqual({ atTop: 0, spills: false });
  await page.getByRole("button", { name: "Advanced", exact: true }).click();
  await expect.poll(() => under(page, "Advanced")).toBe(0);
  await page.mouse.wheel(0, 10);
  await expect.poll(() => current(page).textContent()).toBe("Advanced");
  await page.close();
});

it("goes from the list to the first control under the name, also where no group's name is over it", async () => {
  const page = await open("Keyboard");
  await current(page).focus();
  await page.keyboard.press("Space");
  await page.keyboard.press("l");
  await expect.poll(() => page.evaluate("document.activeElement.textContent")).toBe("Reset all");
  await page.close();
});

it("shows what is picked, and a button, on the row under the pointer", async () => {
  const page = await open("Appearance");
  const ground = (l: Locator) => l.evaluate((el) => getComputedStyle(el).backgroundColor);
  const row = page.locator(".kd-settings-row", { has: page.getByRole("radiogroup", { name: "Theme" }) });
  await row.hover({ position: { x: 20, y: 20 } });
  expect(await ground(row.locator(".kd-segment", { hasText: "System" }))).toBe(await ground(row));
  expect(await ground(row.locator(".kd-segmented"))).not.toBe(await ground(row));
  await page.getByRole("button", { name: "Advanced", exact: true }).click();
  const button = page.getByRole("button", { name: "Reveal logs" });
  const actions = page.locator(".kd-settings-row", { has: button });
  await actions.hover({ position: { x: 20, y: 20 } });
  const rest = await ground(button);
  await button.hover();
  expect(await ground(button)).not.toBe(rest);
  await page.close();
});

it("shows a rule on its row's own ground", async () => {
  const page = await open("Permissions");
  const rules = page.locator(".kd-settings-rule");
  const grounds = await rules.evaluateAll((all) => all.map((el) => getComputedStyle(el).backgroundColor));
  expect(new Set(grounds)).toEqual(new Set(["rgba(0, 0, 0, 0)"]));
  await page.close();
});
