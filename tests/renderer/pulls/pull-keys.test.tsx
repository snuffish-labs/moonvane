// @vitest-environment jsdom

import type { InboxPull, PullIteration, PullThread, Step } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PullReview } from "../../../src/renderer/pulls/PullReview.js";
import { YourPull, type YoursActions } from "../../../src/renderer/pulls/YourPull.js";
import { keyText } from "../../../src/shared/key-map.js";
import { bindKeys } from "../../helpers/bind-keys.js";
import { selectLines } from "../../helpers/code-lines.js";
import { NEW_KEYS, pressKey } from "../../helpers/press-key.js";
import { rightClick } from "../../helpers/right-click.js";
import { windowOf } from "../../helpers/setup-ui-sdk.js";
import { writeIn } from "../../helpers/write-in.js";

const file = (path: string): FileDiff => ({
  ...{ path, status: "modified", binary: false, added: 2, removed: 0, blob: path },
  hunks: [
    {
      ...{ oldStart: 3, oldLines: 0, newStart: 3, newLines: 2, section: "" },
      lines: [
        { kind: "add", text: "pay(card)", new: 3 },
        { kind: "add", text: "later()", new: 4 },
      ],
    },
  ],
});
const steps: Step[] = [
  { title: "Charge", text: "The card.", path: "src/pay.ts", from: 3, to: 4, notes: [], remark: null },
  { title: "Wait", text: "Try later.", path: "docs/pay.md", from: 3, to: 4, notes: [], remark: null },
];
const read = {
  ...{ summary: "Cards.", order: [], signals: null },
  comments: [
    { path: "src/pay.ts", line: 3, text: "Can this charge twice?" },
    { path: "src/pay.ts", line: 4, text: "How much later?" },
  ],
  chapters: [
    { title: "Pay", story: "", note: "", paths: ["src/pay.ts"], minutes: 10 },
    { title: "Docs", story: "", note: "", paths: ["docs/pay.md"], minutes: 5 },
  ],
  walk: { lead: "Cards.", steps },
};
const pull: InboxPull = {
  ...{ organization: "contoso", project: "Shop", projectId: "p", repositoryId: "r", repository: "web-shop" },
  author: { id: "anna", name: "Anna Lind" },
  ...{ created: "2026-12-22T10:00:00Z", draft: false, source: "feature/cards", target: "main", head: "abc" },
  conflicts: false,
  reviewers: [{ id: "me", name: "Sam K", vote: 0, required: true }],
  stats: { files: 2, added: 4, removed: 0 },
  checks: { build: "passed", policies: { passed: 1, required: 1 }, list: [] },
  ...{ url: "https://dev.azure.com/contoso", me: "me", askedAs: "me", toWorkThrough: null, id: 7, title: "Take cards" },
  comments: { open: 0, yours: { answered: 0, all: 0 } },
  tags: [],
  about: { description: "", workItems: [], titlesError: null },
  group: "waiting",
  firstRead: { state: "read", read },
};
const thread: PullThread = {
  ...{ id: 1, status: "active", path: "src/pay.ts", line: 3, removed: false, iteration: null },
  comments: [{ id: 1, author: "Anna Lind", text: "Retry once?", published: "2026-12-16T10:00:00Z" }],
};
const push = (id: number, reviewed = false): PullIteration => ({
  ...{ id, author: "Anna Lind", created: "2026-12-16T10:00:00Z", head: `h${id}`, reviewed },
  ...{ commits: [], files: 1, paths: [] },
});
const refused = () => Promise.reject(new Error("not part of this test"));

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("matchMedia", windowOf(false));
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Macintosh");
  // jsdom lays nothing out; the button beside a selection asks where it is.
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
});
afterEach(() => {
  cleanup();
  window.getSelection()?.removeAllRanges();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// What was viewed is kept per pull request while the window is open, so each review gets its own.
let id = 0;
type Tab = "Overview" | "Files" | "Threads" | "Iterations";
async function open(tab: Tab, over: Partial<InboxPull> = {}, pushes = [push(1), push(2)], threads = [thread]) {
  const readAgain = vi.fn(() => Promise.resolve());
  const range = vi.fn();
  render(
    <PullReview
      pull={{ ...pull, id: ++id, ...over }}
      now={Date.parse("2026-12-22T12:00:00Z")}
      syncedAt=""
      diff={(_, between) => {
        range(between ?? null);
        return Promise.resolve(["src/pay.ts", "docs/pay.md"].map(file));
      }}
      iterations={() => Promise.resolve(pushes)}
      threads={() => Promise.resolve(threads)}
      lines={() => Promise.resolve(["a", "b", "pay(card)", "later()"])}
      {...{ pushRead: refused, post: refused, readAgain, readYours: undefined }}
      onReviewing={() => undefined}
      onBack={() => undefined}
    />,
  );
  await waitFor(() => expect(screen.queryByText(/^Reading the changes/)).toBeNull());
  if (tab !== "Overview") fireEvent.click(await screen.findByRole("tab", { name: new RegExp(`^${tab} · [1-9]`) }));
  if (tab === "Files") await screen.findByRole("article", { name: "src/pay.ts" });
  return { review: screen.getByRole("region", { name: `Review !${id}` }), readAgain, range };
}
const region = (name: string) => screen.getByRole("region", { name });
const tabShown = () => screen.getByRole("tab", { selected: true }).textContent;
const chipOf = (button: RegExp, within_: HTMLElement = document.body) =>
  within(within_).getByRole("button", { name: button }).querySelector(".kd-kbd")?.textContent;
/** What the foot says of the key on `chip`. */
const foot = (chip: string) =>
  [...document.querySelectorAll(".kd-keys-bar-hints > *")].find((h) => h.querySelector(".kd-kbd")?.textContent === chip)
    ?.textContent;
const drafted = () => screen.queryByText(/^Your review: /)?.textContent;

describe.each(NEW_KEYS)("a pull request's review, its keys changed to %s", (key) => {
  const chip = keyText(key, true);

  describe("in Files", () => {
    it("marks a file viewed", async () => {
      bindKeys({ "review.viewed": key });
      const { review } = await open("Files");
      pressKey("V", review);
      expect(screen.getByText("0 of 2 viewed")).toBeTruthy();
      expect(foot(chip)).toBe(`${chip}viewed`);
      pressKey(key, review);
      expect(screen.getByText("1 of 2 viewed")).toBeTruthy();
    });

    it("hides the file list and the rail", async () => {
      bindKeys({ "review.tree": key });
      const { review } = await open("Files");
      const tree = () => screen.queryByRole("navigation", { name: "Changed files" });
      pressKey("Mod+B", review);
      expect(tree()).not.toBeNull();
      pressKey(key, review);
      expect(tree()).toBeNull();
      bindKeys({ "pull.rail": key });
      const rail = () => screen.queryByRole("complementary", { name: "Context" });
      const shown = rail() !== null;
      pressKey("Mod+\\", review);
      fireEvent.keyDown(review, { key: "'", code: "Backslash", metaKey: true });
      expect(rail() !== null).toBe(shown);
      pressKey(key, review);
      expect(rail() !== null).toBe(!shown);
    });

    it("goes to the list's filter and to the open chapter", async () => {
      bindKeys({ "review.filter": key });
      const { review } = await open("Files");
      const filter = () => screen.getByRole("searchbox", { name: "Filter files" });
      pressKey("/", review);
      expect(document.activeElement).not.toBe(filter());
      pressKey(key, review);
      expect(document.activeElement).toBe(filter());
      bindKeys({ "pull.chapter": key });
      expect(screen.getByTitle("In the order Claude suggests reading them").textContent).toBe(`Suggested${chip}`);
      pressKey("Shift+C", review);
      expect(document.activeElement).toBe(filter());
      pressKey(key, review);
      expect(document.activeElement?.textContent).toContain("Pay");
      expect(document.activeElement?.getAttribute("role")).toBe("treeitem");
      expect(foot(chip)).toBe(`${chip}chapters`);
    });

    it("goes to a file", async () => {
      bindKeys({ "pull.goTo": key });
      const { review } = await open("Files");
      pressKey("Mod+P", review);
      expect(screen.queryByRole("dialog", { name: "Go to" })).toBeNull();
      act(() => (screen.getAllByRole("treeitem")[0] as HTMLElement).focus());
      expect(foot(chip)).toBe(`${chip}go to file`);
      pressKey(key, review);
      expect(screen.getByRole("dialog", { name: "Go to" }).querySelector(".kd-palette-hint")?.textContent).toBe(chip);
    });

    it("goes into zen mode and out", async () => {
      bindKeys({ "pull.zen": key });
      const { review } = await open("Files");
      const zen = () => document.querySelector(".kd-zen-map") !== null;
      pressKey("Shift+Z", review);
      expect(zen()).toBe(false);
      pressKey(key, review);
      expect(zen()).toBe(true);
      pressKey(key, review);
      expect(zen()).toBe(false);
    });

    it("comments on the selection", async () => {
      bindKeys({ "review.comment": key });
      await open("Files");
      selectLines(3, 4);
      await act(async () => fireEvent(document, new Event("selectionchange")));
      pressKey("C");
      expect(screen.queryByRole("textbox", { name: /^Comment on/ })).toBeNull();
      expect(foot(chip)).toBe(`${chip}comment on the selection`);
      pressKey(key);
      expect(screen.getByRole("textbox", { name: "Comment on src/pay.ts lines 3–4" })).toBeTruthy();
    });

    it("goes to the next suggestion", async () => {
      bindKeys({ "pull.nextSuggestion": key });
      const { review } = await open("Files");
      expect(document.querySelector(".kd-pull-tally-left")?.textContent).toContain(`· ${chip} next suggestion`);
      expect(foot(chip)).toBe(`${chip}next suggestion`);
      pressKey("N", review);
      expect(screen.queryByRole("button", { name: /^Add to my review/ })).toBeNull();
      pressKey(key, review);
      act(() => screen.getByRole("button", { name: /^Add to my review/ }).focus());
      expect(foot(chip)).toBe(`${chip}next`);
    });

    it.each([
      ["pull.addSuggestion", "A", /^Add to my review/, "add", "Your review: 1 comment drafted"],
      ["pull.discard", "X", /^Discard/, "discard", "Your review: 0 comments drafted"],
      ["pull.editSuggestion", "E", /^Edit/, "edit", undefined],
    ] as const)("acts on a suggestion: %s", async (shortcut, was, button, says, after) => {
      bindKeys({ [shortcut]: key });
      const { review } = await open("Files");
      pressKey("N", review);
      const left = () => document.querySelector(".kd-pull-tally-left")?.textContent;
      const before = left();
      act(() => screen.getByRole("button", { name: button }).focus());
      expect(chipOf(button)).toBe(chip);
      expect(foot(chip)).toBe(`${chip}${says}`);
      pressKey(was);
      expect(left()).toBe(before);
      expect(screen.queryByRole("textbox", { name: /^Edit the suggestion/ })).toBeNull();
      pressKey(key);
      if (after === undefined) expect(screen.getByRole("textbox", { name: /^Edit the suggestion/ })).toBeTruthy();
      else {
        expect(left()).not.toBe(before);
        expect(drafted()).toBe(after);
      }
    });
  });

  describe("in Overview", () => {
    it("starts", async () => {
      bindKeys({ "pull.start": key });
      await open("Overview");
      expect(chipOf(/^Start/, screen.getByRole("complementary", { name: "Your review" }))).toBe(chip);
      expect(foot(chip)).toBe(`${chip}start`);
      pressKey("S");
      expect(tabShown()).toBe("Overview");
      pressKey(key);
      expect(tabShown()).toBe("Files · 2");
    });

    it("comments on the step", async () => {
      bindKeys({ "review.comment": key });
      await open("Overview");
      const step = await screen.findByRole("article", { name: "Step 1" });
      expect(chipOf(/^Comment/, step)).toBe(chip);
      expect(foot(chip)).toBe(`${chip}comment`);
      pressKey("C");
      expect(screen.queryByRole("textbox")).toBeNull();
      pressKey(key);
      expect(within(step).getByRole("textbox", { name: /^Comment on/ })).toBeTruthy();
    });

    it("has Claude read it again", async () => {
      bindKeys({ "pull.reply": key });
      const { readAgain } = await open("Overview", { firstRead: { state: "failed", error: "It stopped." } });
      expect(chipOf(/^Read again/)).toBe(chip);
      expect(foot(chip)).toBe(`${chip}read again`);
      pressKey("R");
      expect(readAgain).not.toHaveBeenCalled();
      pressKey(key);
      expect(readAgain).toHaveBeenCalledOnce();
    });

    it("shows only what's new", async () => {
      bindKeys({ "pull.onlyNew": key });
      const { range } = await open("Overview", {}, [push(1, true), push(2)]);
      await screen.findByRole("button", { name: /^Show only what's new/ });
      expect(chipOf(/^Show only what's new/)).toBe(chip);
      pressKey("N");
      expect(tabShown()).toBe("Overview");
      pressKey(key);
      expect(tabShown()).toContain("Files");
      await waitFor(() => expect(range).toHaveBeenLastCalledWith({ from: 1, to: 2 }));
    });
  });

  describe("in Threads", () => {
    it("replies", async () => {
      bindKeys({ "pull.reply": key });
      await open("Threads");
      const tab = region("Threads tab");
      expect(chipOf(/^Reply/, region("Thread on pay.ts:3"))).toBe(chip);
      expect(foot(chip)).toBe(`${chip}reply`);
      fireEvent.contextMenu(tab.querySelector(".kd-threads-row") as Element);
      expect((await screen.findByRole("menuitem", { name: /^Reply/ })).textContent).toBe(`Reply${chip}`);
      fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
      pressKey("R", tab);
      expect(screen.queryByRole("textbox", { name: "Reply in thread 1" })).toBeNull();
      pressKey(key, tab);
      expect(screen.getByRole("textbox", { name: "Reply in thread 1" })).toBeTruthy();
    });

    it("resolves", async () => {
      bindKeys({ "pull.discard": key });
      await open("Threads");
      const tab = region("Threads tab");
      expect(chipOf(/^Resolve/, region("Thread on pay.ts:3"))).toBe(chip);
      expect(foot(chip)).toBe(`${chip}resolve`);
      fireEvent.contextMenu(tab.querySelector(".kd-threads-row") as Element);
      expect((await screen.findByRole("menuitem", { name: /^Resolve/ })).textContent).toBe(`Resolve${chip}`);
      fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
      pressKey("X", tab);
      expect(tab.textContent).not.toContain("Resolved when you post.");
      pressKey(key, tab);
      expect(tab.textContent).toContain("Resolved when you post.");
    });
  });

  it("opens every change from Iterations", async () => {
    bindKeys({ "pull.everyChange": key });
    await open("Iterations", {}, [push(1, true), push(2)]);
    const tab = region("Iterations tab");
    expect(chipOf(/^All changes/)).toBe(chip);
    expect(foot(chip)).toBe(`${chip}all changes`);
    pressKey("A", tab);
    expect(tabShown()).toContain("Iterations");
    pressKey(key, tab);
    expect(tabShown()).toContain("Files");
  });

  it("sets either end of the comparison from a push's menu, with keys on the picked push only", async () => {
    const { range } = await open("Iterations", {}, [push(1), push(2), push(3)]);
    const row = (n: number) =>
      within(region("Iterations tab"))
        .getByText(`Iteration ${n}`, { selector: ".kd-pushes-title" })
        .closest("li") as Element;
    await waitFor(() => expect(range).toHaveBeenCalled());
    let menu = await rightClick(row(3), /^Iteration 3$/);
    expect(menu.rows).toEqual(["Compare from hereF", "Compare to hereT"]);
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    menu = await rightClick(row(2), /^Iteration 2$/);
    expect(menu.rows).toEqual(["Compare from here", "Compare to here"]);
    menu.pick(/^Compare to/);
    await waitFor(() => expect(range).toHaveBeenLastCalledWith({ from: 0, to: 2 }));
    (await rightClick(row(1), /^Iteration 1$/)).pick(/^Compare from/);
    await waitFor(() => expect(range).toHaveBeenLastCalledWith({ from: 1, to: 2 }));
    // FROM stands before TO.
    await rightClick(row(3), /^Iteration 3$/);
    const from = screen.getByRole("menuitem", { name: /^Compare from/ });
    expect(from.getAttribute("aria-disabled")).toBe("true");
  });

  describe("on your own pull request", () => {
    const openYours = async () => {
      const actions: YoursActions = {
        ...{
          fix: refused,
          reply: refused,
          push: refused,
          bringIn: refused,
          setWaiting: refused,
          markReady: refused,
          leftHere: refused,
          failedBuilds: [],
          buildsTrouble: () => null,
          fixBuild: refused,
        },
        ...{ fixState: () => Promise.resolve(null), suggest: () => Promise.resolve([]), ringOf: () => null },
        ...{ seen: () => Promise.resolve(), read: () => Promise.resolve(), onOpenSession: () => undefined },
      };
      const yours = { ...pull, id: ++id, author: { id: "me", name: "Sam K" }, group: "yours" as const };
      const diff = () => Promise.resolve([file("src/pay.ts")]);
      const threads = () => Promise.resolve([thread]);
      render(
        <YourPull
          {...{ pull: yours, threads, actions, diff, start: null, now: 0 }}
          lines={() => Promise.resolve([])}
          iterations={async () => [push(1, false), push(2)]}
          onBack={() => undefined}
        />,
      );
      await screen.findByRole("listitem", { name: /^Anna Lind on/ });
      return region(`Your PR !${id}`);
    };

    it("replies on a card", async () => {
      bindKeys({ "ownPull.reply": key });
      const view = await openYours();
      expect(foot(chip)).toBe(`${chip}reply`);
      pressKey("R", view);
      expect(screen.queryByRole("textbox")).toBeNull();
      pressKey(key, view);
      expect(screen.getByRole("textbox")).toBeTruthy();
    });

    it("sets Waiting for Reviewer", async () => {
      bindKeys({ "ownPull.askAgain": key });
      const view = await openYours();
      expect(chipOf(/^Set Waiting for Reviewer/)).toBe(chip);
      pressKey("Mod+Shift+R", view);
      expect(screen.queryByRole("alert")).toBeNull();
      pressKey(key, view);
      expect((await screen.findByRole("alert")).textContent).toBeTruthy();
    });

    it("shows its files' keys", async () => {
      bindKeys({ "review.viewed": key });
      const view = await openYours();
      fireEvent.click(screen.getByRole("tab", { name: /^Files/ }));
      await screen.findByRole("article", { name: "src/pay.ts" });
      expect(foot(chip)).toBe(`${chip}viewed`);
      pressKey(key, within(view).getByRole("tabpanel", { name: "Files" }));
      expect(screen.getByText("1 of 1 viewed")).toBeTruthy();
    });
  });
});

it("keeps ⌘ with the key a US keyboard types \\ with for the rail, until a shortcut has what it types", async () => {
  const { review } = await open("Files");
  const rail = () => screen.queryByRole("complementary", { name: "Context" }) !== null;
  const shown = rail();
  // A Swedish Mac types \ with ⌥⇧7.
  fireEvent.keyDown(review, { key: "\\", code: "Digit7", metaKey: true, altKey: true, shiftKey: true });
  expect(rail()).toBe(!shown);
  fireEvent.keyDown(review, { key: "\\", code: "Digit7", metaKey: true, altKey: true, shiftKey: true });
  const press = () => fireEvent.keyDown(review, { key: "'", code: "Backslash", metaKey: true });
  press();
  expect(rail()).toBe(!shown);
  bindKeys({ "window.history": "Mod+'" });
  press();
  expect(rail()).toBe(!shown);
});

describe("the keys in Threads once a reply's box or its Discard has gone", () => {
  const other: PullThread = { ...thread, id: 2, line: 4 };
  const box = () => screen.queryByRole("textbox", { name: "Reply in thread 1" });
  /** Presses a key where the focus is, as a keyboard does. */
  const press = (key: string, held = {}) => fireEvent.keyDown(document.activeElement as Element, { key, ...held });
  const write = async () => {
    await open("Threads", {}, undefined, [thread, other]);
    press("r");
    writeIn(box() as HTMLElement, "Yes, once.");
  };
  const save = () => press("Enter", { metaKey: true });
  const works = () => {
    expect(box()).toBeNull();
    press("x");
    expect(region("Thread on pay.ts:3").textContent).toContain("Resolved when you post.");
    press("j");
    expect(region("Thread on pay.ts:4")).toBeTruthy();
    press("r");
    expect(screen.getByRole("textbox", { name: "Reply in thread 2" })).toBeTruthy();
  };

  it("work after ⌘↵ saves the reply", async () => {
    await write();
    save();
    expect(region("Thread on pay.ts:3").textContent).toContain("Yes, once.");
    works();
  });

  it("work after Esc drops it", async () => {
    await write();
    press("Escape");
    works();
  });

  it("work after Cancel", async () => {
    await write();
    fireEvent.click(screen.getByRole("button", { name: /^Cancel/ }));
    works();
  });

  it("work after a saved reply is discarded", async () => {
    await write();
    save();
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(region("Thread on pay.ts:3").textContent).not.toContain("Yes, once.");
    works();
  });

  it("go back to the reply being written, with its words, when an earlier one is discarded", async () => {
    await write();
    save();
    press("r");
    writeIn(box() as HTMLElement, "And log it.");
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    press("r");
    expect((box() as HTMLTextAreaElement).value).toBe("And log it.");
    expect(document.activeElement).toBe(box());
  });
});

it("keeps stepping the tabs with ⇧⇥ from the Threads tab, which goes away with the focus in it", async () => {
  await open("Threads");
  screen.getByRole("region", { name: "Threads tab" }).focus();
  const step = () => fireEvent.keyDown(document.activeElement as Element, { key: "Tab", shiftKey: true });
  const shown = (name: RegExp) => screen.getByRole("tab", { name }).getAttribute("aria-selected");
  step();
  expect(shown(/^Files/)).toBe("true");
  step();
  expect(shown(/^Overview/)).toBe("true");
});
