// @vitest-environment jsdom
import type { WorkItemDetails } from "@moonvane/azure-devops/protocol";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { findWord } from "../../helpers/find.js";
import "../../helpers/setup-ui-sdk.js";
import type { Editing } from "../../../src/renderer/devops/item/Edit.js";
import { foldOf } from "../../../src/renderer/devops/item/folds.js";
import { WorkItemPage } from "../../../src/renderer/devops/item/WorkItemPage.js";
import { Claude } from "../../../src/renderer/devops/with-claude.js";
import { ONLINE } from "./no-outbox.js";
import { html, details as itemOf } from "./work-item-details.js";

afterEach(cleanup);

const markdown = (text: string) => ({ format: "markdown" as const, text });

const LONG = markdown(
  [
    "Try the card again for a while before we give up.",
    "",
    "## When to try again",
    "- Too little money: after **1 hour**, 1 day and 3 days",
    "- The bank does not answer: after 5 minutes",
    "- A closed card: never",
    "",
    "## What the customer sees",
    "- [ ] Checkout says the payment is pending",
    "- [x] One email when the last try fails",
    "",
    "## Out of scope",
    "Invoices and gift cards.",
    "",
    "## How to test",
    "1. Pay with the declined test card",
    "2. Move the clock one hour forward",
    "",
    "### On your own machine",
    "```sh",
    "# not a heading",
    "npm test -- retry",
    "```",
    "",
    "## Open questions",
    "- Who answers the customer?",
  ].join("\n"),
);

const NAMES = ["When to try again", "What the customer sees", "Out of scope", "How to test", "Open questions"];

describe("a long description's folds", () => {
  it("are its top headings, each with how much is under it and its first words", () => {
    const fold = foldOf(LONG);
    if (fold === null || fold === "cut") throw new Error("not folded");
    expect(fold.first).toEqual(markdown("Try the card again for a while before we give up."));
    expect(fold.parts.map(({ name, count, words }) => [name, count, words])).toEqual([
      [
        NAMES[0],
        3,
        "Too little money: after 1 hour, 1 day and 3 days · The bank does not answer: after 5 minutes · A closed card: never",
      ],
      [NAMES[1], 2, "Checkout says the payment is pending · One email when the last try fails"],
      [NAMES[2], 1, "Invoices and gift cards."],
      [
        NAMES[3],
        2,
        "Pay with the declined test card · Move the clock one hour forward · On your own machine · # not a heading · npm test -- retry",
      ],
      [NAMES[4], 1, "Who answers the customer?"],
    ]);
    // A heading under the top ones, and a # in code, stay in their part as they were written.
    expect(fold.parts[3]?.text.text).toContain("### On your own machine\n```sh\n# not a heading");
  });

  it("are the lines that are only bold when an HTML text has no headings, and keep its text as text", () => {
    const points = (n: number) => `<ul>${Array.from({ length: n }, (_, i) => `<li>Point ${i + 1}</li>`).join("")}</ul>`;
    const fold = foldOf(
      html(
        `<div><div>Try the card again.</div><div><b>When to try again:</b><br></div>${points(8)}` +
          `<p><strong>Out of scope</strong></p><div>Invoices &lt;and&gt; gift <b>cards</b>.</div><div>Later.</div><div>Maybe.</div></div>`,
      ),
    );
    if (fold === null || fold === "cut") throw new Error("not folded");
    expect(fold.first).toEqual(html("<div>Try the card again.</div>"));
    expect(fold.parts).toEqual([
      {
        name: "When to try again",
        count: 8,
        words: expect.stringMatching(/^Point 1 · Point 2 · /),
        text: html(points(8)),
      },
      {
        name: "Out of scope",
        count: 3,
        words: "Invoices <and> gift cards. · Later. · Maybe.",
        text: html("<div>Invoices &lt;and&gt; gift <b>cards</b>.</div><div>Later.</div><div>Maybe.</div>"),
      },
    ]);
  });

  it("cut an HTML text at its highest headings only", () => {
    const fold = foldOf(
      html(
        `<p>First.</p><h2>One</h2>${"<p>a</p>".repeat(6)}<h3>Under one</h3><p>b</p><h2>Two</h2>${"<p>c</p>".repeat(6)}`,
      ),
    );
    if (fold === null || fold === "cut") throw new Error("not folded");
    expect(fold.parts.map((part) => [part.name, part.count])).toEqual([
      ["One", 8],
      ["Two", 6],
    ]);
  });

  it("take one heading over all of it for the text's title, and cut at the headings under it", () => {
    const parts = ["One", "Two", "Three"].map((name) => `## ${name}\n\n${"A line.\n\n".repeat(4)}`).join("");
    const fold = foldOf(markdown(`# Retry card payments\n\nWhy we do it.\n\n${parts}`));
    if (fold === null || fold === "cut") throw new Error("not folded");
    expect(fold.first).toEqual(markdown("# Retry card payments\n\nWhy we do it."));
    expect(fold.parts.map((part) => [part.name, part.count])).toEqual([
      ["One", 4],
      ["Two", 4],
      ["Three", 4],
    ]);
  });

  it("read a heading's name as it shows, and take no word with marks around it for one", () => {
    const body = "A line.\n\n".repeat(5);
    const fold = foldOf(
      markdown(`## About C#\n${body}## Tests ##\n${body}__init__\n\n## \n\n**Not: a** heading **here**\n${body}`),
    );
    if (fold === null || fold === "cut") throw new Error("not folded");
    expect(fold.parts.map((part) => part.name)).toEqual(["About C#", "Tests"]);
  });

  it("count a paragraph as one line however its source wraps", () => {
    const wrapped = "Try the card again for a\nwhile before we give up, and tell the\ncustomer what is happening.";
    // Two paragraphs over 13 lines of source are two lines to read.
    expect(foldOf(markdown(`${wrapped}\n${wrapped}\n\n${wrapped}\n${wrapped}\nThe end.`))).toBeNull();
    const fold = foldOf(markdown(`## One\n${wrapped}\n\n## Two\n${"- A point\n".repeat(12)}`));
    if (fold === null || fold === "cut") throw new Error("not folded");
    expect(fold.parts[0]).toMatchObject({
      count: 1,
      words: "Try the card again for a while before we give up, and tell the customer what is happening.",
    });
  });

  it("leave the headings inside a <details> to what that folds itself", () => {
    const body = "A line.\n\n".repeat(6);
    const logs = `<details><summary>Logs</summary>\n\n## Run 1\n\n${body}## Run 2\n\n${body}</details>`;
    expect(foldOf(markdown(`${body}${logs}`))).toBe("cut");
    const fold = foldOf(markdown(`## One\n${body}## Two\n${logs}\n\n## Three\nThe end.`));
    if (fold === null || fold === "cut") throw new Error("not folded");
    expect(fold.parts.map((part) => part.name)).toEqual(["One", "Two", "Three"]);
    expect(fold.parts[1]?.text.text).toContain("## Run 2");
  });

  it("take a table's row for one line, so a short text with a table shows whole", () => {
    const row = `<tr>${"<td>Cell</td>".repeat(5)}</tr>`;
    expect(
      foldOf(html(`<div>One sentence.</div><div>Another.</div><table><tbody>${row.repeat(3)}</tbody></table>`)),
    ).toBeNull();
  });

  it("leave a short text whole, and only cut a long one that has no headings to fold at", () => {
    expect(foldOf(markdown("## One\nShort.\n## Two\nAlso short."))).toBeNull();
    const lines = Array.from({ length: 14 }, (_, i) => `Line ${i + 1}.`).join("\n\n");
    expect(foldOf(markdown(lines))).toBe("cut");
    expect(foldOf(markdown(`## All of it\n\n${lines}`))).toBe("cut");
  });
});

const STORY = itemOf(9012, { ...{ type: "User Story", title: "Retry card payments", rev: 23 }, description: LONG });

function Page({ item, items }: { item: WorkItemDetails; items: ReturnType<typeof bridge> }) {
  const [editing, setEditing] = useState<Editing>();
  return (
    <Claude value={{ sessions: [], onStart: vi.fn(), onSession: vi.fn() }}>
      <WorkItemPage
        {...ONLINE}
        {...{ item, items, editing }}
        {...{ from: "My work", now: 0, onBack: vi.fn(), onOpen: vi.fn(), onSettings: vi.fn() }}
        onEditing={setEditing}
        drafting={{ draft: undefined, onDraft: vi.fn(), onLate: vi.fn() }}
      />
    </Claude>
  );
}

const bridge = (item: WorkItemDetails) => ({
  ...{ known: async () => null, read: vi.fn(async () => item), start: vi.fn(), organizations: vi.fn() },
  ...{ picture: vi.fn(), comment: vi.fn(), check: vi.fn(), states: vi.fn(), sprints: vi.fn(), move: vi.fn() },
  ...{
    link: vi.fn(),
    split: vi.fn(),
    teammates: vi.fn(),
    people: vi.fn(async () => []),
    linkables: vi.fn(async () => []),
    createTasks: vi.fn(),
    draft: vi.fn(),
    sumUp: vi.fn(),
  },
  ...{ history: vi.fn(), edit: vi.fn() },
});

async function open(item: WorkItemDetails) {
  const items = bridge(item);
  render(<Page item={item} items={items} />);
  await screen.findByText(item.state, { selector: "dd" });
  return items;
}

const key = (k: string, shiftKey = false) =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key: k, shiftKey });
const lines = () => screen.getAllByRole("button", { expanded: false }).filter((b) => b.hasAttribute("data-unfold"));
const unfolded = () =>
  screen
    .queryAllByRole("button", { expanded: true })
    .filter((b) => b.hasAttribute("data-unfold"))
    .map((b) => b.textContent);

describe("a long description on an item's page", () => {
  it("shows what stands before its first heading, and a line for each heading", async () => {
    await open(STORY);
    expect(screen.getByText("Try the card again for a while before we give up.")).toBeTruthy();
    expect(lines().map((line) => line.textContent)).toEqual([
      expect.stringMatching(/^When to try again 3 Too little money/),
      expect.stringMatching(/^What the customer sees 2 Checkout says/),
      "Out of scope 1 Invoices and gift cards.",
      expect.stringMatching(/^How to test 2 Pay with the declined test card/),
      "Open questions 1 Who answers the customer?",
    ]);
    // The first words are words of the line, not the text itself.
    expect(screen.queryByRole("listitem", { name: /Too little money/ })).toBeNull();
    expect(document.querySelector(".kd-item-folds li li, .kd-item-folds pre")).toBeNull();
    expect(screen.getByText("unfold, fold")).toBeTruthy();
  });

  it("unfolds a line to the author's lists and code as they wrote them, and sends nothing", async () => {
    const items = await open(STORY);
    fireEvent.click(screen.getByRole("button", { name: /^How to test/ }));
    const part = screen.getByRole("button", { name: "How to test 2" }).closest("li") as HTMLElement;
    expect(
      within(part)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["Pay with the declined test card", "Move the clock one hour forward"]);
    expect(within(part).getByRole("heading", { name: "On your own machine" })).toBeTruthy();
    expect(part.querySelector("pre")?.textContent).toContain("# not a heading\nnpm test -- retry");
    fireEvent.click(screen.getByRole("button", { name: "How to test 2" }));
    expect(unfolded()).toEqual([]);
    for (const sends of [items.edit, items.comment, items.move, items.link, items.createTasks])
      expect(sends).not.toHaveBeenCalled();
  });

  it("opens the next line on →, all of them with ⇧, and folds them again on ←", async () => {
    await open(STORY);
    key("ArrowRight");
    expect(unfolded()).toEqual(["When to try again 3 "]);
    key("ArrowRight");
    expect(unfolded()).toEqual(["When to try again 3 ", "What the customer sees 2 "]);
    key("ArrowLeft");
    expect(unfolded()).toEqual(["When to try again 3 "]);
    key("ArrowRight", true);
    expect(unfolded()).toHaveLength(5);
    key("ArrowLeft", true);
    expect(unfolded()).toEqual([]);
  });

  it("opens the line that has the focus before any other, and folds it again", async () => {
    await open(STORY);
    screen.getByRole("button", { name: /^How to test/ }).focus();
    key("ArrowRight");
    expect(unfolded()).toEqual(["How to test 2 "]);
    key("ArrowRight");
    expect(unfolded()).toEqual(["When to try again 3 ", "How to test 2 "]);
    key("ArrowLeft");
    expect(unfolded()).toEqual(["When to try again 3 "]);
  });

  it("leaves the arrows to the browser while text is marked", async () => {
    await open(STORY);
    const words = screen.getByText("Try the card again for a while before we give up.");
    getSelection()?.selectAllChildren(words);
    key("ArrowRight", true);
    key("ArrowRight");
    expect(unfolded()).toEqual([]);
    getSelection()?.removeAllRanges();
    key("ArrowRight");
    expect(unfolded()).toHaveLength(1);
  });

  it("folds a text that has changed anew, since its lines are others", async () => {
    const items = await open(STORY);
    key("ArrowRight", true);
    expect(unfolded()).toHaveLength(5);
    items.read.mockResolvedValue({ ...STORY, description: markdown(`## Why\nOrders are lost.\n\n${LONG.text}`) });
    fireEvent.keyDown(document.body, { key: "r", ctrlKey: true });
    await screen.findByRole("button", { name: /^Why/ });
    expect(unfolded()).toEqual([]);
  });

  it("leaves the arrows alone in a text field", async () => {
    await open(STORY);
    key("r");
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "ArrowRight" });
    expect(unfolded()).toEqual([]);
  });

  it("shows the whole text as it was written when you edit it", async () => {
    await open(STORY);
    key("i");
    expect(screen.getByRole<HTMLTextAreaElement>("textbox", { name: "The description of #9012" }).value).toBe(
      LONG.text,
    );
    expect(screen.queryByRole("button", { name: /^How to test/ })).toBeNull();
  });

  it("cuts a long text without headings to its first lines, with Show all", async () => {
    const text = Array.from({ length: 14 }, (_, i) => `Line ${i + 1}.`).join("\n\n");
    await open({ ...STORY, description: markdown(text) });
    const read = screen.getByText("Line 1.").closest(".kd-item-read");
    expect(read?.hasAttribute("data-cut")).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    expect(read?.hasAttribute("data-cut")).toBe(false);
    key("ArrowLeft");
    expect(read?.hasAttribute("data-cut")).toBe(true);
    expect(screen.getByRole("button", { name: "Show all" })).toBeTruthy();
  });

  it("shows a cut text whole once the focus goes to a link in it", async () => {
    const text = Array.from({ length: 14 }, (_, i) => `Line ${i + 1}.`).join("\n\n");
    await open({ ...STORY, description: markdown(`${text}\n\n[The sheet](https://example.com/sheet)`) });
    const link = screen.getByRole("link", { name: "The sheet" });
    expect(link.closest(".kd-item-read")?.hasAttribute("data-cut")).toBe(true);
    fireEvent.focusIn(link);
    expect(link.closest(".kd-item-read")?.hasAttribute("data-cut")).toBe(false);
    expect(screen.getByRole("button", { name: "Show less" })).toBeTruthy();
  });

  it("shows a short description whole, with no key for folding", async () => {
    await open({ ...STORY, description: markdown("## Why\nCustomers lose orders.") });
    expect(screen.getByRole("heading", { name: "Why" })).toBeTruthy();
    expect(document.querySelector("[data-unfold]")).toBeNull();
    expect(screen.queryByText("unfold, fold")).toBeNull();
  });
});

describe("⌘F on an item's page", () => {
  it("counts a folded part's words once, and unfolds the part", async () => {
    await open(STORY);
    expect(screen.queryByText("Move the clock one hour forward")).toBeNull();
    const { count } = await findWord("clock one hour");
    expect(count).toBe("1 of 1");
    expect(unfolded()).toEqual([expect.stringContaining("How to test")]);
  });
});
