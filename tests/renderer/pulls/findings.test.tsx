// @vitest-environment jsdom

import type { FirstRead, InboxPull, PullIteration, SuggestedComment } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import type { Finding } from "@moonvane/core/protocol";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { foundIn, Reports } from "../../../src/renderer/pulls/findings.js";
import { keyOf } from "../../../src/renderer/pulls/next.js";
import { PullReview } from "../../../src/renderer/pulls/PullReview.js";
import type { ReviewReport } from "../../../src/shared/findings.js";
import { openFiles } from "../../helpers/open-files.js";
import { pressKey } from "../../helpers/press-key.js";
import { windowOf } from "../../helpers/setup-ui-sdk.js";
import { writeIn } from "../../helpers/write-in.js";

const file = (path: string, text: string): FileDiff => ({
  ...{ path, status: "modified", binary: false, added: 1, removed: 0, blob: path },
  hunks: [
    {
      ...{ oldStart: 3, oldLines: 1, newStart: 3, newLines: 2, section: "" },
      lines: [
        { kind: "context", old: 3, new: 3, text: "// before" },
        { kind: "add", new: 4, text },
      ],
    },
  ],
});
const files = [file("src/pay.ts", "charge()"), file("src/card.ts", "decline()")];

const finding = (title: string, more: Partial<Finding> = {}): Finding => ({
  ...{ path: "src/pay.ts", line: 4, severity: "blocking", verified: true, title },
  ...{ happens: `${title}, when it runs.`, proof: "Followed the call.", fix: "Read it first." },
  text: `Could you look at this: ${title}?`,
  ...more,
});
const TWICE = finding("Charged twice");
const SLOW = finding("Slow", { severity: "minor", verified: false, path: "src/card.ts" });
const FRAUD = finding("Fraud is retried", { severity: "should-fix", path: "docs/pay.md", line: 9 });
const report = (findings: Finding[], more: Partial<ReviewReport> = {}): ReviewReport => ({
  ...{ by: "team-review", commit: "abc", at: "2026-12-16T11:48:00Z", findings },
  ...more,
});

/** Claude's first read with these comments; null without any. */
const readOf = (comments: SuggestedComment[]): InboxPull["firstRead"] => {
  const none = { signals: null, chapters: null, walk: null } satisfies Partial<FirstRead>;
  return comments.length > 0 ? { state: "read", read: { summary: "Retries.", order: [], comments, ...none } } : null;
};
const AGAIN: SuggestedComment = { path: "src/pay.ts", line: 3, text: "Does this charge a second time?" };
const NAME: SuggestedComment = { path: "src/card.ts", line: 4, text: "Name it after the bank's word." };
/** A report whose first finding is the same problem as AGAIN. */
const bothFound = (findings: Finding[]) =>
  report(findings, { twice: { of: "read", same: [{ finding: 0, comment: AGAIN }] } });

let nextId = 7300;
type Props = Parameters<typeof PullReview>[0];
async function open(
  reports: ReviewReport[],
  given: Partial<Pick<Props, "diff" | "iterations">> = {},
  read: SuggestedComment[] = [],
) {
  const pull: InboxPull = {
    ...{ organization: "contoso", project: "Shop", repository: "web-shop", projectId: "p", repositoryId: "r" },
    ...{ id: nextId++, title: "Retry payments", author: { id: "anna", name: "Anna Lind" }, draft: false },
    ...{ created: "2026-12-16T10:00:00Z", source: "retry", target: "main", head: "abc", conflicts: false },
    ...{ reviewers: [], stats: { files: 2, added: 2, removed: 0 }, tags: [], url: "https://dev.azure.com/x" },
    comments: { open: 0, yours: { answered: 0, all: 0 } },
    about: { description: "", workItems: [], titlesError: null },
    checks: { build: "passed", policies: { passed: 0, required: 0 }, list: [] },
    ...{ me: "me", askedAs: "me", group: "waiting", toWorkThrough: null, firstRead: readOf(read) },
  };
  const review = (now: ReviewReport[]) => (
    <Reports value={{ [keyOf(pull)]: now }}>
      <PullReview
        pull={pull}
        now={Date.parse("2026-12-16T12:00:00Z")}
        syncedAt=""
        diff={() => Promise.resolve(files)}
        iterations={() => Promise.resolve([])}
        pushRead={() => Promise.reject(new Error("No read"))}
        lines={() => Promise.resolve([])}
        threads={() => Promise.resolve([])}
        post={() => Promise.reject(new Error("Nothing is posted here"))}
        onReviewing={() => undefined}
        readYours={undefined}
        onBack={() => undefined}
        {...given}
      />
    </Reports>
  );
  const { rerender } = render(review(reports));
  await screen.findByRole("region", { name: /^Review !/ });
  openFiles();
  if (!given.diff) await screen.findByRole("article", { name: "src/card.ts" });
  return { handIn: (now: ReviewReport[]) => rerender(review(now)) };
}

const tabs = () => screen.getAllByRole("tab").map((t) => t.textContent);
const openTab = () => fireEvent.click(screen.getByRole("tab", { name: /^Findings/ }));
const openList = () => {
  fireEvent.click(screen.getByRole("button", { name: /^Findings \d/ }));
  return within(screen.getByRole("navigation", { name: "Findings" }));
};
const titles = () => screen.getAllByRole("button", { name: /(Verified|Plausible|Added|Discarded)$/ });
const rows = (from: { getAllByRole: typeof screen.getAllByRole }) =>
  from.getAllByRole("listitem").map((li) => li.querySelector(".kd-listed-row")?.firstChild?.textContent ?? "");
/** The finding the keys act on, whose line has the cursor. */
const currentCard = () => document.querySelector('[data-suggestion][data-current="true"]')?.getAttribute("aria-label");
const draft = (text: string) => screen.findByText(`Could you look at this: ${text}?`);

beforeEach(() => {
  vi.stubGlobal("matchMedia", windowOf(false));
});
/** The keys the foot lists. */
const foot = () => [...document.querySelectorAll(".kd-keys-bar-hints > span")].map((k) => k.textContent);

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

it("shows a finding on its line with what happens, the proof and the fix, and adds its comment to your review", async () => {
  await open([report([TWICE])]);
  expect(screen.getByText(/Claude has 1 finding in this PR/)).toBeTruthy();
  expect(document.querySelector(".kd-pull-tally-left")?.textContent).toContain("N next finding");
  expect(foot()).toContain("Nnext finding");
  const card = screen.getByRole("region", { name: "Finding on line 4: Charged twice" });
  expect(card.textContent).toContain("BlockingCharged twiceVerified");
  pressKey("n");
  expect(card.textContent).toContain("Charged twice, when it runs.");
  expect(card.textContent).toContain("Followed the call.");
  // What its author gets shows only once you change it or add it.
  expect(screen.queryByText("Could you look at this: Charged twice?")).toBeNull();
  pressKey("a");
  expect(await draft("Charged twice")).toBeTruthy();
  expect(screen.queryByRole("region", { name: /^Finding on line/ })).toBeNull();
  expect(screen.getByText(/1 comment drafted/)).toBeTruthy();
});

it("leaves a finding to handle again once you discard the comment you added from it, edited or not", async () => {
  await open([report([TWICE, SLOW])]);
  const list = openList();
  fireEvent.click(list.getByRole("button", { name: /^Charged twice/ }));
  pressKey("a");
  const added = (await draft("Charged twice")).closest("article") as HTMLElement;
  expect(list.getByText("1 of 2 handled")).toBeTruthy();
  fireEvent.click(within(added).getByRole("button", { name: "Edit" }));
  const box = screen.getByRole("textbox", { name: "Edit your draft" });
  fireEvent.keyDown(writeIn(box, "Charged two times"), { key: "Enter", metaKey: true });
  const edited = (await screen.findByText("Charged two times")).closest("article") as HTMLElement;
  fireEvent.click(within(edited).getByRole("button", { name: /^Discard/ }));
  expect(list.getByText("0 of 2 handled")).toBeTruthy();
  expect(list.getByRole("button", { name: /^Charged twice/ }).textContent).toMatch(/Verified$/);
  expect(screen.getByRole("region", { name: "Finding on line 4: Charged twice" })).toBeTruthy();
});

it("lists them the most serious first in the files' place, and marks what you did with each", async () => {
  await open([report([SLOW, FRAUD, TWICE])]);
  const list = openList();
  expect(screen.queryByRole("navigation", { name: "Changed files" })).toBeNull();
  expect(list.getByText("0 of 3 handled")).toBeTruthy();
  expect(rows(list)).toEqual(["Charged twice", "Fraud is retried", "Slow"]);
  fireEvent.click(list.getByRole("button", { name: /^Slow/ }));
  expect(currentCard()).toBe("Finding on line 4: Slow");
  pressKey("x");
  expect(list.getByText("1 of 3 handled")).toBeTruthy();
  expect(list.getByRole("button", { name: /^Slow/ }).textContent).toMatch(/Discarded$/);
  fireEvent.click(screen.getByRole("button", { name: "Folders" }));
  expect(screen.getByRole("navigation", { name: "Changed files" })).toBeTruthy();
});

it("filters the list by title and place, and ↵ goes to the first", async () => {
  await open([report([TWICE, SLOW])]);
  const list = openList();
  const box = list.getByRole("searchbox", { name: "Filter findings" });
  writeIn(box, "card.ts");
  expect(rows(list)).toEqual(["Slow"]);
  fireEvent.keyDown(box, { key: "Enter" });
  expect(currentCard()).toBe("Finding on line 4: Slow");
  writeIn(box, "nothing");
  expect(list.getByText("No finding matches “nothing”.")).toBeTruthy();
  fireEvent.keyDown(box, { key: "Escape" });
  expect(rows(list)).toEqual(["Charged twice", "Slow"]);
});

it("goes above the files when the diff doesn't show its line, or when it was found before the latest push", async () => {
  await open([report([FRAUD]), report([TWICE], { by: "security-review", commit: "older" })]);
  const above = within(screen.getByRole("region", { name: "Claude's other suggestions" }));
  expect(above.getByText("docs/pay.md, line 9")).toBeTruthy();
  expect(above.getByText("src/pay.ts, line 4 · found before the latest push")).toBeTruthy();
});

it("reads as a report in a tab of its own, one finding at a time, and goes on to the next one left", async () => {
  await open([report([TWICE, FRAUD, SLOW])]);
  openTab();
  const tab = within(screen.getByRole("region", { name: "Findings tab" }));
  expect(tab.getByText("team-review · 12 min ago · 2 verified")).toBeTruthy();
  expect(tab.getByRole("heading", { name: "Charged twice" })).toBeTruthy();
  expect(tab.getByText("The comment Anna would get")).toBeTruthy();
  expect(await tab.findByText("Could you look at this: Charged twice?")).toBeTruthy();
  pressKey("a");
  expect(screen.getByText("1 of 3 handled")).toBeTruthy();
  expect(tab.getByRole("heading", { name: "Fraud is retried" })).toBeTruthy();
  expect(tab.getByText("Line 9 isn't among the lines this pull request changes.")).toBeTruthy();
  pressKey("j");
  expect(tab.getByRole("heading", { name: "Slow" })).toBeTruthy();
  pressKey("k");
  pressKey("k");
  expect(tab.getByText("You added it to your review.")).toBeTruthy();
  expect(titles().map((r) => r.querySelector(".kd-listed-end")?.textContent)).toEqual([
    "Added",
    "Verified",
    "Plausible",
  ]);
});

it("does nothing with a finding you handled, and never with one the tab doesn't show", async () => {
  await open([report([TWICE, SLOW])]);
  const list = openList();
  fireEvent.click(list.getByRole("button", { name: /^Slow/ }));
  pressKey("x");
  fireEvent.click(list.getByRole("button", { name: /^Charged twice/ }));
  openTab();
  pressKey("j");
  pressKey("x");
  pressKey("a");
  expect(screen.getByRole("heading", { name: "Slow" })).toBeTruthy();
  expect(screen.getByText("1 of 2 handled")).toBeTruthy();
});

it("moves with ↑ and ↓ in its rows, and the keys act on the row you are on", async () => {
  await open([report([TWICE, FRAUD, SLOW])]);
  const list = openList();
  list.getByRole("button", { name: /^Charged twice/ }).focus();
  pressKey("ArrowDown");
  pressKey("x");
  const said = list.getAllByRole("listitem").map((li) => li.querySelector(".kd-listed-end")?.textContent);
  expect(said).toEqual(["Verified", "Discarded", "Plausible"]);
  openTab();
  const first = within(screen.getByRole("navigation", { name: "Findings" })).getByRole("button", { name: /^Charged/ });
  first.focus();
  fireEvent.click(first);
  pressKey("ArrowDown");
  pressKey("ArrowDown");
  expect(screen.getByRole("heading", { name: "Slow" })).toBeTruthy();
});

it("stays on a finding whose comment you emptied, which isn't added", async () => {
  await open([report([TWICE, SLOW])]);
  openTab();
  pressKey("e");
  writeIn(await screen.findByRole("textbox", { name: /^Edit the suggestion/ }), " ");
  fireEvent.click(screen.getByRole("button", { name: /^Add to my review/ }));
  expect(screen.getByRole("heading", { name: "Charged twice" })).toBeTruthy();
  expect(screen.getByText("0 of 2 handled")).toBeTruthy();
});

it("waits for the diff before it says anything of a line or goes to one", async () => {
  let read: (now: FileDiff[]) => void = () => undefined;
  await open([report([TWICE, SLOW])], { diff: () => new Promise((resolve) => (read = resolve)) });
  openTab();
  pressKey("j");
  expect(screen.getByText("Line 4.")).toBeTruthy();
  pressKey("Enter");
  expect(currentCard()).toBeUndefined();
  await act(async () => read(files));
  expect(currentCard()).toBe("Finding on line 4: Slow");
});

it("shows the whole pull request's lines after you compared two pushes", async () => {
  const push = (id: number, head: string): PullIteration => ({
    ...{
      id,
      author: "Anna Lind",
      description: "",
      created: "2026-12-16T10:00:00Z",
      commits: [],
      base: "base",
      head,
      files: 1,
      paths: ["src/pay.ts"],
      reviewed: false,
    },
  });
  await open([report([TWICE])], {
    diff: (_, range) => Promise.resolve(range ? [file("src/pay.ts", "older()")] : files),
    iterations: () => Promise.resolve([push(1, "one"), push(2, "two"), push(3, "abc")]),
  });
  fireEvent.click(await screen.findByRole("tab", { name: /^Iterations · 3/ }));
  const list = screen.getByRole("tabpanel");
  fireEvent.click(within(list).getAllByRole("button", { name: /Iteration 2|^2/ })[0] as HTMLElement);
  pressKey("t");
  fireEvent.click(screen.getByRole("button", { name: /^Open in Files/ }));
  await screen.findByText("older()");
  openTab();
  expect(await within(screen.getByRole("region", { name: "Findings tab" })).findByText("charge()")).toBeTruthy();
});

it("changes the comment in the tab before it is added", async () => {
  await open([report([TWICE])]);
  openTab();
  pressKey("e");
  const box = await screen.findByRole("textbox", { name: "Edit the suggestion on src/pay.ts line 4" });
  writeIn(box, "Shorter.");
  fireEvent.keyDown(box, { key: "Enter", metaKey: true });
  expect(screen.getByText("1 of 1 handled")).toBeTruthy();
  openFiles();
  expect(await screen.findByText("Shorter.")).toBeTruthy();
});

it("opens a finding in Files with ↵, on its card and with the list beside it", async () => {
  await open([report([TWICE, SLOW])]);
  openTab();
  pressKey("j");
  pressKey("Enter");
  expect(currentCard()).toBe("Finding on line 4: Slow");
  expect(screen.getByRole("navigation", { name: "Findings" })).toBeTruthy();
});

it("has the tab only while a review handed something in, and says when it found nothing", async () => {
  const { handIn } = await open([]);
  expect(tabs()).toEqual(["Overview", "Files · 2", "Threads · 0", "Iterations · 0"]);
  expect(screen.queryByRole("button", { name: /^Findings/ })).toBeNull();
  handIn([report([])]);
  expect(tabs()[2]).toBe("Findings · 0");
  openTab();
  expect(screen.getByText("The review found nothing to change.")).toBeTruthy();
  handIn([]);
  expect(screen.getByRole("tab", { name: "Overview" }).getAttribute("aria-selected")).toBe("true");
});

it("keeps what you handled when the review runs again", async () => {
  const { handIn } = await open([report([TWICE])]);
  pressKey("n");
  pressKey("x");
  handIn([report([TWICE, SLOW], { at: "2026-12-16T11:58:00Z" })]);
  expect(openList().getByText("1 of 2 handled")).toBeTruthy();
});

it("takes one comment on one line from two reviews as one finding", () => {
  const again = report([{ ...TWICE, title: "Paid twice" }, SLOW], { by: "security-review" });
  const found = foundIn([report([TWICE]), again], { head: "abc", firstRead: null });
  expect(found.map((c) => c.finding.title)).toEqual(["Charged twice", "Slow"]);
});

it("has one card for a problem the first read found too, which says so and shows its words", async () => {
  await open([bothFound([TWICE, SLOW])], {}, [AGAIN, NAME]);
  const cards = () => [...document.querySelectorAll("[data-suggestion]")].map((c) => c.getAttribute("aria-label"));
  expect(cards()).toEqual([
    "Finding on line 4: Charged twice",
    "Finding on line 4: Slow",
    "Claude's suggestion on line 4",
  ]);
  const list = openList();
  const ends = list.getAllByRole("listitem").map((li) => li.querySelector(".kd-listed-end")?.textContent);
  expect(ends).toEqual(["By both · Verified", "Plausible"]);
  fireEvent.click(list.getByRole("button", { name: /^Charged twice/ }));
  const card = within(screen.getByRole("region", { name: "Finding on line 4: Charged twice" }));
  expect(card.getByText(/first read found this too/)).toBeTruthy();
  expect(card.queryByText(AGAIN.text)).toBeNull();
  fireEvent.click(card.getByRole("button", { name: "Show its words" }));
  expect(await card.findByText(AGAIN.text)).toBeTruthy();
  fireEvent.click(card.getByRole("button", { name: "Hide its words" }));
  expect(card.queryByText(AGAIN.text)).toBeNull();
  openTab();
  const tab = within(screen.getByRole("region", { name: "Findings tab" }));
  fireEvent.click(tab.getByRole("button", { name: "Show its words" }));
  expect(await tab.findByText(AGAIN.text)).toBeTruthy();
});

it("handles both with one answer, and leaves both again when its draft goes", async () => {
  const { handIn } = await open([bothFound([TWICE, SLOW])], {}, [AGAIN]);
  const suggestion = () => screen.queryByRole("region", { name: "Claude's suggestion on line 3" });
  pressKey("n");
  pressKey("a");
  const added = (await draft("Charged twice")).closest("article") as HTMLElement;
  // Without the report the first read's comment would stand alone, and it is handled too.
  handIn([]);
  expect(suggestion()).toBeNull();
  handIn([bothFound([TWICE, SLOW])]);
  fireEvent.click(within(added).getByRole("button", { name: /^Discard/ }));
  expect(screen.getByRole("region", { name: "Finding on line 4: Charged twice" })).toBeTruthy();
  handIn([]);
  expect(suggestion()).toBeTruthy();
  handIn([bothFound([TWICE, SLOW])]);
  fireEvent.click(openList().getByRole("button", { name: /^Charged twice/ }));
  pressKey("x");
  handIn([]);
  expect(suggestion()).toBeNull();
});

it("leaves a finding to answer also when you added the first read's comment before", async () => {
  const { handIn } = await open([], {}, [AGAIN]);
  pressKey("n");
  pressKey("a");
  await screen.findByText(AGAIN.text);
  handIn([bothFound([TWICE])]);
  expect(openList().getByText("0 of 1 handled")).toBeTruthy();
  expect(screen.getByRole("region", { name: "Finding on line 4: Charged twice" })).toBeTruthy();
});

it("keeps the card of the first read's comment while you change it, until you go on", async () => {
  const { handIn } = await open([], {}, [AGAIN]);
  pressKey("n");
  pressKey("e");
  writeIn(screen.getByRole("textbox", { name: /^Edit the suggestion/ }), "Mine");
  handIn([bothFound([TWICE])]);
  const box = screen.getByRole("textbox", { name: /^Edit the suggestion/ });
  expect(box.textContent || (box as HTMLTextAreaElement).value).toBe("Mine");
  fireEvent.keyDown(box, { key: "Escape" });
  pressKey("n");
  expect(currentCard()).toBe("Finding on line 4: Charged twice");
  expect(screen.queryByRole("region", { name: "Claude's suggestion on line 3" })).toBeNull();
});

it("has one card also when the finding has the words of another of the first read's comments", async () => {
  const same: SuggestedComment = { path: TWICE.path, line: TWICE.line, text: TWICE.text };
  await open([bothFound([TWICE])], {}, [same, AGAIN]);
  expect(document.querySelectorAll("[data-suggestion]")).toHaveLength(1);
});

it("keeps what the first read found too when another skill wrote the same comment", () => {
  const again = report([TWICE], { by: "security-review" });
  const read = { head: "abc", firstRead: readOf([AGAIN]) };
  expect(foundIn([again, bothFound([TWICE])], read).map((c) => [c.finding.title, c.twin])).toEqual([
    ["Charged twice", AGAIN],
  ]);
});

it("keeps both cards after a push, when the first read is of other lines", async () => {
  await open(
    [bothFound([TWICE])].map((r) => ({ ...r, commit: "older" })),
    {},
    [AGAIN],
  );
  expect(screen.getByRole("region", { name: "Claude's suggestion on line 3" })).toBeTruthy();
  expect(screen.queryByText(/first read found this too/)).toBeNull();
});
