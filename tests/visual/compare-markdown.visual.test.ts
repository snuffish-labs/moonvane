import type { Page } from "playwright-core";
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

/** The description of #187 as you write in it. */
async function toText(p: Page) {
  await p
    .locator(".kd-list")
    .getByRole("button", { name: "Paste coordinates into search", exact: true })
    .first()
    .press("Enter");
  await p.getByRole("complementary", { name: "Details" }).waitFor();
  await p.keyboard.press("i");
  const text = p.getByRole("textbox", { name: "The description of #187" });
  await text.getByRole("cell", { name: "Decimal degrees" }).waitFor();
  return text;
}

const BOARDS: Pick<Board, "board" | "open">[] = [
  {
    board: "ME-select",
    open: async (p) => {
      const text = await toText(p);
      const words = await text.getByText("Paste coordinates in any").evaluate((el) => {
        const range = document.createRange();
        const said = el.firstChild;
        const at = said?.textContent?.indexOf("the map goes there") ?? -1;
        if (!said || at < 0) throw new Error("The words to select aren't there");
        range.setStart(said, at);
        range.setEnd(said, at + "the map goes there".length);
        const { left, right, top, bottom } = range.getBoundingClientRect();
        return { left, right, y: (top + bottom) / 2 };
      });
      await p.mouse.move(words.left + 1, words.y);
      await p.mouse.down();
      await p.mouse.move(words.right, words.y, { steps: 4 });
      await p.mouse.up();
      await p.getByRole("toolbar", { name: "Format" }).waitFor();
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
];
writesBesideBoards(BOARDS.map((board) => ({ ...board, keys: ["Meta+Shift+d"], data })));
