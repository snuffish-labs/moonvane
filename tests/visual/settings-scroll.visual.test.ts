import type { Page } from "playwright-core";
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
/** How far a section's name is under the page's top. */
const under = (page: Page, name: string) =>
  page
    .getByRole("heading", { level: 1, name })
    .evaluate((h) =>
      Math.round(h.getBoundingClientRect().top - (h.closest(".kd-settings-main")?.getBoundingClientRect().top ?? 0)),
    );

it("marks the section at the page's top as you scroll, to the last one, and asks nothing before you come near it", async () => {
  const page = await open("General");
  await page.getByRole("heading", { level: 1, name: "Advanced" }).waitFor();
  expect(await asked(page)).toEqual([]);
  // Going far doesn't load what lies between.
  await page.getByRole("button", { name: "Advanced", exact: true }).click();
  await expect.poll(() => under(page, "Advanced")).toBeLessThan(60);
  await page.getByRole("button", { name: "General", exact: true }).click();
  await expect.poll(() => under(page, "General")).toBeGreaterThan(0);
  expect(await asked(page)).toEqual([]);

  await scroller(page).hover();
  const passed: (string | null)[] = [];
  const isLeft = () => scroller(page).evaluate((el) => el.scrollTop + el.clientHeight < el.scrollHeight - 1);
  while (await isLeft()) {
    // Less than the shortest section, so none is passed in one step.
    await page.mouse.wheel(0, 150);
    await page.waitForTimeout(50);
    const name = await current(page).textContent();
    if (name !== passed.at(-1)) passed.push(name);
  }
  expect(passed).toEqual(await page.locator(".kd-settings-section").allTextContents());
  expect(await asked(page)).toEqual(["Azure DevOps", "Claude Code", "GitHub", "phone", "plugins", "servers"]);
  await page.close();
});

it("lands on the section you click while those over it still fill in", async () => {
  const page = await open("Projects");
  await expect.poll(() => asked(page)).toContain("servers");
  await page.getByText("commit-commands", { exact: true }).waitFor();
  const inset = await under(page, "Projects");
  expect(inset).toBeLessThan(60);
  for (const name of ["Advanced", "Accounts", "General", "Phone"]) {
    await page.getByRole("button", { name, exact: true }).click();
    await expect.poll(() => under(page, name)).toBe(inset);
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
  expect(await under(page, "Appearance")).toBeGreaterThan(0);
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
  await list.focus();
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
  await expect.poll(() => under(page, "Keyboard")).toBeLessThan(60);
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
  await expect.poll(() => under(page, "Vim")).toBeLessThan(60);
  await page.keyboard.press("Escape");
  await expect.poll(() => scroller(page).count()).toBe(0);
  await page.close();
});
