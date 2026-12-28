import type { Locator, Page } from "playwright-core";
import type { BridgeData } from "../../src/renderer/example/bridge.js";
import { myWork, sprint51 } from "../../src/renderer/example/devops-data.js";
import { issuePage } from "../../src/renderer/example/issue-page.js";
import { type Board, builtWindow, writesBesideBoards } from "./compare-boards.js";
import { inboxOf, now } from "./compare-data.js";
import { azurePulls, gitHubRead } from "./github-data.js";

/** The field longer texts are written in, beside its boards, part of `npm run compare`. */
builtWindow(4486);

const TEXT = `Paste coordinates in any common format and the map goes there. Today the search finds nothing for \`59.33, 18.07\`, so people drag the map by hand.

## Formats

| Format | Example | Read today |
| --- | --- | --- |
| Decimal degrees | \`59.33, 18.07\` | Yes |
| Degrees and minutes | \`59°20′N 18°4′E\` | No |
| A comma as the decimal sign | \`59,33 18,07\` | No |

## What is left

- [x] Centre the map on the place, with a pin
- [ ] Say so when the text isn’t a place

\`\`\`
parsePlace("59°20′N 18°4′E")
\`\`\`

<!-- Reported from the phone app -->`;

const mine = myWork(now);
const data: BridgeData = {
  ...{ past: [], sessions: [], waiting: [], diffs: [] },
  inbox: inboxOf(azurePulls(now)),
  gitHub: gitHubRead(now),
  sprint: sprint51(now),
  work: { ...mine, items: mine.items.slice(0, 2) },
  items: { 187: { ...issuePage(now), description: { format: "markdown", text: TEXT } } },
};

async function toItem(p: Page) {
  await p
    .locator(".kd-list")
    .getByRole("button", { name: "Paste coordinates into search", exact: true })
    .first()
    .press("Enter");
  await p.getByRole("complementary", { name: "Details" }).waitFor();
}

/** Selects `words` in `text` with the mouse, whose menu then shows. */
async function selectIn(p: Page, text: Locator, words: string) {
  const at = await text.evaluate((el, said) => {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const from = node.textContent?.indexOf(said) ?? -1;
      if (from < 0) continue;
      range.setStart(node, from);
      range.setEnd(node, from + said.length);
      const { left, right, top, bottom } = range.getBoundingClientRect();
      return { left, right, y: (top + bottom) / 2 };
    }
    throw new Error("The words to select aren't there");
  }, words);
  await p.mouse.move(at.left + 1, at.y);
  await p.mouse.down();
  await p.mouse.move(at.right, at.y, { steps: 4 });
  await p.mouse.up();
  await p.getByRole("toolbar", { name: "Format" }).waitFor();
}

/** The description of #187 as you write in it. */
async function toText(p: Page) {
  await toItem(p);
  await p.keyboard.press("i");
  const text = p.getByRole("textbox", { name: "The description of #187" });
  await text.getByRole("cell", { name: "Decimal degrees" }).waitFor();
  return text;
}

const BOARDS: Pick<Board, "board" | "open">[] = [
  {
    board: "ME-select",
    open: async (p) => {
      await selectIn(p, await toText(p), "the map goes there");
    },
  },
  {
    board: "ME-add",
    open: async (p) => {
      const text = await toText(p);
      await text.getByText("Say so when the text").click();
      await p.keyboard.press("End");
      await p.keyboard.press("Enter");
      await p.keyboard.press("Enter");
      await p.keyboard.type("/ta");
      await p.getByRole("listbox", { name: "Add" }).waitFor();
    },
  },
  {
    board: "ME-table",
    open: async (p) => {
      const text = await toText(p);
      await text
        .getByRole("row", { name: /^Degrees and minutes/ })
        .getByText("No")
        .click();
      await p.keyboard.press("End");
      await p.keyboard.type(", **since v2.3**");
      await p.getByRole("button", { name: "Add a column" }).waitFor();
    },
  },
  {
    board: "ME-markdown",
    open: async (p) => {
      await toText(p);
      await p.keyboard.press("Meta+/");
      await p.getByRole("button", { name: "Markdown", pressed: true }).waitFor();
    },
  },
  {
    board: "ME-comment",
    open: async (p) => {
      await toItem(p);
      await p.keyboard.press("r");
      await p.locator(".kd-prose").waitFor();
      const lines = ["Yes, both. I read it in this order:", "1. **Decimal degrees**, as `59.33, 18.07`"];
      for (const line of [...lines, "Degrees and minutes", ""]) {
        await p.keyboard.type(line);
        await p.keyboard.press("Enter");
      }
      await p.keyboard.type("@mira is a comma as the decimal sign enough?");
      await selectIn(p, p.locator(".kd-prose"), "comma as the decimal sign");
    },
  },
];
writesBesideBoards(BOARDS.map((board) => ({ ...board, keys: ["Meta+Shift+d"], data })));
