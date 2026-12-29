import axe from "axe-core";
import type { Locator, Page } from "playwright-core";
import { expect, it } from "vitest";
import type { BridgeData } from "../../src/renderer/example/bridge.js";
import { installBridge } from "../../src/renderer/example/bridge.js";
import { myWork } from "../../src/renderer/example/devops-data.js";
import { issuePage } from "../../src/renderer/example/issue-page.js";
import { browser, builtWindow, url } from "./compare-boards.js";
import { inboxOf, now } from "./compare-data.js";
import { azurePulls, gitHubRead } from "./github-data.js";
import { pickMore } from "./more.js";
import { settingsStub } from "./settings-bridge.js";
import { windowReady } from "./window-ready.js";

/**
 * Writing in the field as a person does, in a real browser: what the keys, the menus and a paste make of the text. jsdom
 * has no selection or layout to test that with.
 */
builtWindow(4487);

const mine = myWork(now);
const NAME = "The description of #187";

/** #187 with `text` as its description, being written in, with the caret at its end. */
async function write(
  text: string,
  format: "markdown" | "html" = "markdown",
  dark = true,
): Promise<{ p: Page; field: Locator }> {
  const p = await browser.newPage({
    viewport: { width: 1280, height: 800 },
    reducedMotion: "reduce",
    colorScheme: dark ? "dark" : "light",
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
  });
  const data: BridgeData = {
    ...{ past: [], sessions: [], waiting: [], diffs: [] },
    inbox: inboxOf(azurePulls(now)),
    gitHub: gitHubRead(now),
    work: { ...mine, items: mine.items.slice(0, 2) },
    items: { 187: { ...issuePage(now), description: { format, text } } },
  };
  await p.addInitScript(installBridge, data);
  // jk leaves a field, as Settings › Vim can have it.
  await p.addInitScript(() => {
    const { onVimKeys } = window.moonvane;
    window.moonvane.onVimKeys = (fn, failed) => onVimKeys((vim) => fn({ ...vim, leaveField: "jk" }), failed);
  });
  await p.goto(url);
  await windowReady(p);
  await p.keyboard.press("Meta+Shift+d");
  await p
    .locator(".kd-list")
    .getByRole("button", { name: "Paste coordinates into search", exact: true })
    .first()
    .press("Enter");
  await p.getByRole("complementary", { name: "Details" }).waitFor();
  await p.keyboard.press("i");
  await p.locator(".kd-prose").waitFor();
  return { p, field: p.getByRole("textbox", { name: NAME }) };
}

/** The markdown the field holds, by its own switch. */
async function markdown(p: Page): Promise<string> {
  await p.getByRole("button", { name: "Markdown", exact: true }).click();
  const text = await p.locator(".kd-prose-markdown").inputValue();
  await p.getByRole("button", { name: "Preview", exact: true }).click();
  return text;
}

/** Selects `words` in the field, as a double click or a drag does. */
const select = (field: Locator, words: string) =>
  field.evaluate(async (el, said) => {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const at = node.textContent?.indexOf(said) ?? -1;
      if (at < 0) continue;
      getSelection()?.setBaseAndExtent(node, at, node, at + said.length);
      // The page hears of it a moment later.
      await new Promise((heard) => requestAnimationFrame(() => setTimeout(heard)));
      return;
    }
    throw new Error(`"${said}" isn't in the field`);
  }, words);

const paste = (field: Locator, text: string, html = "") =>
  field.evaluate(
    (el, data) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain", data.text);
      if (data.html) clipboardData.setData("text/html", data.html);
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
    },
    { text, html },
  );

it.concurrent("turns markdown's marks into what they stand for as they are typed", async () => {
  const { p } = await write("");
  for (const line of ["## Why", "It is **slow** and _odd_ in `parse`, ~~not~~ see [it](https://a.example/b)."]) {
    await p.keyboard.type(line);
    await p.keyboard.press("Enter");
  }
  await p.keyboard.type("- One");
  await p.keyboard.press("Enter");
  await p.keyboard.press("Tab");
  await p.keyboard.type("Under it");
  for (const key of ["Enter", "Enter", "Enter"]) await p.keyboard.press(key);
  await p.keyboard.type("1. First");
  for (const key of ["Enter", "Enter"]) await p.keyboard.press(key);
  await p.keyboard.type("[ ] Open");
  await p.keyboard.press("Enter");
  await p.keyboard.type("[x] Done");
  for (const key of ["Enter", "Enter"]) await p.keyboard.press(key);
  await p.keyboard.type("```ts");
  await p.keyboard.press("Enter");
  await p.keyboard.type("const a = 1;");
  for (const key of ["Enter", "Enter"]) await p.keyboard.press(key);
  await p.keyboard.type("> Said");
  expect(await markdown(p)).toBe(
    [
      "## Why",
      "It is **slow** and *odd* in `parse`, ~~not~~ see [it](https://a.example/b).",
      "- One\n  - Under it",
      "1. First",
      "- [ ] Open\n- [x] Done",
      "```ts\nconst a = 1;\n```",
      "> Said",
    ].join("\n\n"),
  );
}, 60_000);

it.concurrent("changes only the words you change, and nothing once that is undone", async () => {
  const text =
    "Setext\n======\n\n* One  \n* Two\n\n<!-- keep -->\n\n| a | b |\n|:-|--|\n| 1 | 2 |\n\n<details><summary>More</summary>\n\nIn it\n\n</details>\n\nLast __one__";
  const { p, field } = await write(text);
  expect(await markdown(p)).toBe(text);
  await expect.poll(() => p.getByRole("button", { name: /^Save to #187/ }).isDisabled()).toBe(true);
  await select(field, "Two");
  await p.keyboard.type("Three");
  expect(await markdown(p)).toBe(text.replace("Two", "Three"));
  await p.keyboard.press("Meta+z");
  expect(await markdown(p)).toBe(text);
}, 60_000);

it.concurrent("works a table with the keys, the bars and the handles, and keeps how its columns are set", async () => {
  const { p, field } = await write("| Name | Size |\n| :--- | ---: |\n| a | 1 |");
  await field.getByRole("cell", { name: "1", exact: true }).click();
  await p.keyboard.press("Tab");
  await p.keyboard.type("b");
  await p.keyboard.press("Tab");
  await p.keyboard.type("2");
  await p.getByRole("button", { name: "Add a column" }).click();
  await field.getByRole("columnheader").nth(2).click();
  await p.keyboard.type("Kind");
  await p.getByRole("button", { name: "This column" }).click();
  await p.getByRole("menuitem", { name: "Move left" }).click();
  await field.getByRole("cell", { name: "b", exact: true }).click();
  await p.getByRole("button", { name: "This row" }).click();
  await p.getByRole("menuitem", { name: "Move up" }).click();
  await p.getByRole("button", { name: "Add a row" }).click();
  expect((await markdown(p)).replace(/ +/g, " ")).toBe(
    "| Name | Kind | Size |\n| :-- | --- | --: |\n| b | | 2 |\n| a | | 1 |\n| | | |",
  );
  await field.getByRole("columnheader", { name: "Kind" }).click();
  await p.getByRole("button", { name: "This row" }).click();
  // Markdown has a header in every table.
  expect(await p.getByRole("menuitem", { name: "Delete row" }).getAttribute("aria-disabled")).toBe("true");
  await p.keyboard.press("Escape");
  await p.getByRole("button", { name: "This column" }).click();
  await p.getByRole("menuitem", { name: "Delete column" }).click();
  expect((await markdown(p)).split("\n")[1]).toBe("| :-- | --: |");
}, 60_000);

it.concurrent("closes only the menu on an Esc that comes before the menu has the focus", async () => {
  const { p, field } = await write("| Name | Size |\n| :--- | ---: |\n| a | 1 |\n\nUnder it");
  // A menu opened by a press takes the focus in the next frame, which is late on a busy machine (#2351).
  const closes = async (opener: Locator, menu: string) => {
    await p.evaluate(() => {
      const frame = window.requestAnimationFrame;
      window.requestAnimationFrame = () => 0;
      window.addEventListener("keyup", () => (window.requestAnimationFrame = frame), { once: true });
    });
    await opener.click();
    await p.getByRole("menu", { name: menu }).waitFor();
    expect(await opener.evaluate((el) => el === document.activeElement)).toBe(true);
    await p.keyboard.press("Escape");
    await p.getByRole("menu", { name: menu }).waitFor({ state: "detached" });
    expect(await field.evaluate((el) => el === document.activeElement)).toBe(true);
  };
  await field.getByRole("cell", { name: "1", exact: true }).click();
  await closes(p.getByRole("button", { name: "This row" }), "This row");
  await closes(p.getByRole("button", { name: "This column" }), "This column");
  await select(field, "Under it");
  await closes(p.getByRole("toolbar", { name: "Format" }).getByRole("button", { name: "Text" }), "Turn into");
}, 60_000);

it.concurrent("adds from the / menu, which only opens where a word starts and closes on Esc", async () => {
  const { p } = await write("Either");
  const menu = p.getByRole("listbox", { name: "Add" });
  await p.keyboard.type("/or");
  expect(await menu.count()).toBe(0);
  await p.keyboard.press("Enter");
  await p.keyboard.type("/");
  await menu.waitFor();
  await p.keyboard.press("Escape");
  expect(await menu.count()).toBe(0);
  // Esc was the menu's: the edit goes on.
  await p.keyboard.press("Backspace");
  await p.keyboard.type("/tab");
  await menu.waitFor();
  await p.keyboard.press("Enter");
  await p.keyboard.type("Head");
  expect((await markdown(p)).split("\n").slice(0, 3)).toEqual(["Either/or", "", "| Head |  |"]);
}, 60_000);

it.concurrent("marks selected words with its keys and its menu, and links them on ⌘K", async () => {
  const { p, field } = await write("One two three four");
  await select(field, "One");
  await p.keyboard.press("Meta+b");
  await select(field, "two");
  await p.getByRole("toolbar", { name: "Format" }).getByRole("button", { name: "Italic" }).click();
  await select(field, "three");
  await p.keyboard.press("Meta+k");
  await p.getByRole("textbox", { name: "Where the words link to" }).fill("example.com/a");
  await p.keyboard.press("Enter");
  await select(field, "four");
  await paste(field, "https://example.com/b");
  expect(await markdown(p)).toBe("**One** *two* [three](https://example.com/a) [four](https://example.com/b)");
  await select(field, "four");
  await p.getByRole("toolbar", { name: "Format" }).getByRole("button", { name: "Text" }).click();
  await p.getByRole("menuitem", { name: "Task list" }).click();
  await field.getByRole("checkbox").click();
  expect(await markdown(p)).toMatch(/^- \[x\] \*\*One\*\*/);
  // Without a selection ⌘K is the palette's.
  await p.keyboard.press("End");
  await p.keyboard.press("Meta+k");
  await p.getByRole("dialog").waitFor();
}, 60_000);

it.concurrent("reads pasted markdown and HTML, and loads no picture from either", async () => {
  const { p, field } = await write("");
  const asked: string[] = [];
  p.on("request", (r) => asked.push(r.url()));
  await paste(field, "- one\n- **two**\n\n![shot](https://pictures.example/a.png)");
  await p.keyboard.press("Enter");
  await paste(
    field,
    "x",
    '<h2>Head</h2><p>Some <b>bold</b>\n   text</p><img src="https://pictures.example/b.png" alt="B"><table><tr><th>a</th></tr><tr><td>1</td></tr></table>',
  );
  expect(await markdown(p)).toBe(
    "- one\n- **two**\n\n![shot](https://pictures.example/a.png)\n\n## Head\n\nSome **bold** text\n\n![B](https://pictures.example/b.png)\n\n| a |\n| --- |\n| 1 |",
  );
  expect(asked.filter((to) => to.includes("pictures.example"))).toEqual([]);
}, 60_000);

it.concurrent("keeps the caret where it was as you switch, and goes on from there", async () => {
  const { p, field } = await write("First\n\nSecond\n\nThird");
  await field.getByText("Second").click();
  await p.keyboard.press("End");
  await p.keyboard.press("Meta+/");
  await p.keyboard.type(" in markdown");
  await p.keyboard.press("Meta+/");
  await p.keyboard.type(" and back");
  expect(await markdown(p)).toBe("First\n\nSecond in markdown and back\n\nThird");
}, 60_000);

it.concurrent("keeps what you wrote, and where, while Settings shows", async () => {
  const { p, field } = await write("First\n\nSecond");
  await field.getByText("First").click();
  await p.keyboard.press("End");
  await p.keyboard.type(" one");
  await p.evaluate(settingsStub);
  await pickMore(p, "Settings");
  await field.waitFor({ state: "hidden" });
  await p.locator(".kd-settings-section[aria-current]").press("Escape");
  await field.waitFor();
  await p.keyboard.type(" more");
  expect(await markdown(p)).toBe("First one more\n\nSecond");
}, 60_000);

it.concurrent("writes a text in HTML as lines, with only what those hold", async () => {
  const { p, field } = await write("<div>One <b>two</b></div><ul><li>Point</li></ul>", "html");
  await p.keyboard.press("Enter");
  await p.keyboard.type("Next");
  await p.keyboard.press("Enter");
  await p.keyboard.press("Enter");
  await p.keyboard.type("2 * 3 > 4");
  await p.keyboard.press("Enter");
  await p.keyboard.type("/");
  const kinds = p.getByRole("listbox", { name: "Add" }).getByRole("option");
  await kinds.first().waitFor();
  expect(await kinds.count()).toBe(5);
  await p.keyboard.press("Backspace");
  await paste(field, "| a | b |\n| --- | --- |\n| 1 | 2 |");
  expect(await markdown(p)).toBe("One **two**\n- Point\n- Next\n2 * 3 > 4\na\nb\n1\n2");
}, 60_000);

it.concurrent("saves and leaves with the field's own keys, from code too, and on jk", async () => {
  const { p, field } = await write("```\na\n```");
  await field.getByText("a", { exact: true }).click();
  await p.keyboard.press("End");
  await p.keyboard.type("bc");
  await p.keyboard.press("Meta+Enter");
  await p.getByRole("dialog", { name: "Edit example-labs/atlas #187's description" }).waitFor();
  await p.keyboard.press("Escape");
  await expect.poll(() => field.evaluate((el) => el === document.activeElement)).toBe(true);
  await p.keyboard.type("jk");
  await expect.poll(() => field.evaluate((el) => el === document.activeElement)).toBe(false);
  expect(await markdown(p)).toBe("```\nabc\n```");
  await p.keyboard.press("Escape");
  await expect.poll(() => field.count()).toBe(0);
}, 60_000);

it.concurrent("keeps Save and the switch in sight under a long text", async () => {
  const { p } = await write(Array.from({ length: 60 }, (_, i) => `Paragraph ${i + 1}`).join("\n\n"));
  await p.getByText("Paragraph 1", { exact: true }).click();
  const { y = 0 } = (await p.getByRole("button", { name: "Markdown" }).boundingBox()) ?? {};
  expect(y).toBeGreaterThan(600);
  expect(y).toBeLessThan(760);
}, 60_000);

it.concurrent.each([true, false])(
  "has no serious axe issue (dark: %s)",
  async (dark) => {
    const { p, field } = await write(
      "Some words\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n- [x] Done\n\n<!-- x -->",
      "markdown",
      dark,
    );
    await p.evaluate(axe.source);
    const wrong = () =>
      p.evaluate(async () => {
        const { violations } = await (globalThis as unknown as { axe: typeof axe }).axe.run(".kd-edit");
        return violations
          .filter((v) => v.impact === "serious" || v.impact === "critical")
          .map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" ")}`);
      });
    await select(field, "Some");
    await p.getByRole("toolbar", { name: "Format" }).waitFor();
    expect(await wrong()).toEqual([]);
    await field.getByRole("cell", { name: "1" }).click();
    await p.getByRole("button", { name: "Add a row" }).waitFor();
    expect(await wrong()).toEqual([]);
    await p.keyboard.press("Meta+ArrowDown");
    await field.getByText("Done").click();
    await p.keyboard.press("End");
    await p.keyboard.type(" /");
    await p.getByRole("listbox", { name: "Add" }).waitFor();
    expect(await wrong()).toEqual([]);
  },
  60_000,
);

it.concurrent("keeps a link's title when its address stays, and refuses a place in the repository in HTML", async () => {
  const titled = '[the list](https://example.com "Formats")';
  const { p, field } = await write(titled);
  await select(field, "the list");
  await p.keyboard.press("Meta+k");
  await p.keyboard.press("Enter");
  expect(await markdown(p)).toBe(titled);
  await select(field, "the list");
  await p.keyboard.press("Meta+k");
  const address = p.getByRole("textbox", { name: "Where the words link to" });
  await address.fill("https://example.com/new");
  await p.keyboard.press("Enter");
  expect(await markdown(p)).toBe('[the list](https://example.com/new "Formats")');
  await p.close();

  const html = await write("<div>See the docs</div>", "html");
  await select(html.field, "the docs");
  await html.p.keyboard.press("Meta+k");
  await html.p.getByRole("textbox", { name: "Where the words link to" }).fill("docs/x");
  const link = html.p.getByRole("toolbar", { name: "Format" }).getByRole("button", { name: "Link" });
  expect(await link.isDisabled()).toBe(true);
  await html.p.keyboard.press("Enter");
  await html.p.keyboard.press("Escape");
  expect(await markdown(html.p)).toBe("See the docs");
  await html.p.close();
});

it.concurrent("is reached by hints, and so are its tasks' boxes", async () => {
  const { p, field } = await write("- [ ] One");
  await p.keyboard.type("jk");
  await p.keyboard.press("f");
  const hintOn = async (on: Locator) => {
    const at = await on.boundingBox();
    const hints = await p
      .locator(".kd-hint")
      .evaluateAll((all) =>
        all.map((el) => ({ says: el.textContent ?? "", box: el.getBoundingClientRect().toJSON() })),
      );
    const away = ({ box }: { box: DOMRect }) => Math.hypot(box.x - (at?.x ?? 0), box.y - (at?.y ?? 0));
    return hints.sort((a, b) => away(a) - away(b))[0]?.says ?? "";
  };
  await p.keyboard.type((await hintOn(field.locator(".kd-prose-box"))).toLowerCase());
  expect(await field.getByRole("checkbox").getAttribute("aria-checked")).toBe("true");
  await p.keyboard.press("f");
  await p.keyboard.type((await hintOn(field)).toLowerCase());
  expect(await field.evaluate((el) => el === document.activeElement)).toBe(true);
  await p.close();
});
