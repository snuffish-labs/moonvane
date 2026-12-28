// @vitest-environment jsdom

import type { InboxPull, PullIteration, PullThread, SuggestedComment } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Reviewing } from "../../../src/renderer/pulls/count.js";
import { PullReview } from "../../../src/renderer/pulls/PullReview.js";
import { TOGGLE_ZEN } from "../../../src/renderer/review/toggle-zen.js";
import { BOX, cursorLine } from "../../helpers/code-lines.js";
import { findWord } from "../../helpers/find.js";
import { openFiles } from "../../helpers/open-files.js";
import { pressKey } from "../../helpers/press-key.js";
import { windowOf } from "../../helpers/setup-ui-sdk.js";

const hunk = (at: number, text: string): FileDiff["hunks"][number] => ({
  ...{ oldStart: at, oldLines: 1, newStart: at, newLines: 2, section: "" },
  lines: [
    { kind: "context", old: at, new: at, text: `// ${text}` },
    { kind: "add", new: at + 1, text },
  ],
});
const file = (path: string, ...hunks: FileDiff["hunks"]): FileDiff => ({
  ...{ path, status: "modified", binary: false, added: 1, removed: 0, blob: path, hunks },
});
const files = [
  file("src/pay.ts", hunk(3, "retry()"), hunk(40, "wait()")),
  file("src/card.ts", hunk(8, "decline()")),
  file("package-lock.json", hunk(1, "lock")),
];
/** What src/pay.ts has between the first push and the second. */
const WAITS = file("src/pay.ts", hunk(40, "wait()"));
const push = (id: number, reviewed: boolean): PullIteration => ({
  ...{ id, head: `h${id}`, created: "2026-12-16T10:00:00Z", author: "Anna Lind", reviewed },
  ...{ commits: [{ id: `c${id}`, message: "Wait longer" }], files: 1, paths: ["src/pay.ts"] },
});
const pushes = [push(1, true), push(2, false)];
const chapter = (title: string, paths: string[], minutes: number) => ({
  ...{ title, story: `${title}, in short.`, note: "", paths, minutes },
});
const chapters = [chapter("Retries", ["src/pay.ts"], 6), chapter("Cards", ["src/card.ts"], 3)];
const threads: PullThread[] = [
  {
    ...{ id: 5, status: "active", path: "src/card.ts", line: 9, removed: false, iteration: null },
    comments: [{ id: 1, author: "Anna Lind", text: "Why here?", published: "2026-12-16T10:00:00Z" }],
  },
];

let nextId = 9100;
/** A review on Files, of a pull request of its own: zen mode is kept per pull request while the app runs. */
async function open({
  read = true,
  onFiles = true,
  comments = [] as SuggestedComment[],
  said = threads,
  diff = files,
  pushes = [] as PullIteration[],
} = {}) {
  const pull: InboxPull = {
    ...{ organization: "contoso", project: "Shop", repository: "web-shop", projectId: "p", repositoryId: "r" },
    ...{ id: nextId++, title: "Retry payments", author: { id: "anna", name: "Anna Lind" }, draft: false },
    ...{ created: "2026-12-16T10:00:00Z", source: "retry", target: "main", head: "abc", conflicts: false },
    ...{ reviewers: [], stats: { files: 3, added: 4, removed: 0 }, tags: [], url: "https://dev.azure.com/x" },
    comments: { open: 0, yours: { answered: 0, all: 0 } },
    about: { description: "", workItems: [], titlesError: null },
    checks: { build: "passed", policies: { passed: 0, required: 0 }, list: [] },
    ...{ me: "me", askedAs: "me", group: "waiting", toWorkThrough: null },
    firstRead: read
      ? {
          state: "read",
          read: {
            ...{ summary: "", comments, signals: null, chapters, walk: null },
            order: [{ path: "src/pay.ts", why: "Start here." }],
          },
        }
      : null,
  };
  const onReviewing = vi.fn<(r: Reviewing | null) => void>();
  const view = (active: boolean) => (
    <PullReview
      active={active}
      pull={pull}
      now={Date.parse("2026-12-16T12:00:00Z")}
      syncedAt=""
      diff={(_, range) => Promise.resolve(range ? [WAITS] : diff)}
      iterations={() => Promise.resolve(pushes)}
      pushRead={() => Promise.reject(new Error("No read"))}
      lines={() => Promise.resolve([])}
      threads={() => Promise.resolve(said)}
      post={() => Promise.reject(new Error("Nothing is posted here"))}
      onReviewing={onReviewing}
      readYours={undefined}
      onBack={() => undefined}
    />
  );
  const { rerender } = render(view(true));
  const review = await screen.findByRole("region", { name: /^Review !/ });
  if (onFiles) {
    openFiles();
    await screen.findByRole("article", { name: "src/card.ts" });
  }
  const setActive = (active: boolean) => rerender(view(active));
  return { review, setActive, where: () => onReviewing.mock.lastCall?.[0]?.zen };
}

/** The changes on screen: each file's path with the code its hunks change. */
const shown = () =>
  [...document.querySelectorAll<HTMLElement>(".kd-review-file:not([hidden])")].map((f) => [
    f.dataset.path,
    ...[...f.querySelectorAll('.kd-review-hunk:not([hidden]) [data-kind="add"] .kd-diff-code')].map(
      (c) => c.textContent,
    ),
  ]);
const press = (...keys: string[]) => {
  for (const key of keys) pressKey(key);
};

const PAY = ["src/pay.ts", "retry()"];
const WAIT = ["src/pay.ts", "wait()"];
const CARD = ["src/card.ts", "decline()"];

beforeEach(() => {
  vi.stubGlobal("matchMedia", windowOf(false));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("zen mode", () => {
  it("shows one change alone, and J and K go through them across files, past the generated ones", async () => {
    const { where } = await open();
    expect([shown().length, where()]).toEqual([3, null]);
    press("Shift+Z");
    expect([shown(), where()]).toEqual([[PAY], "change 1 of 3 · ~9 min left"]);
    // The cursor stands on what changed, for C and the other keys of a line.
    expect(cursorLine()).toBe("src/pay.ts 4");
    press("j");
    expect([shown(), where()]).toEqual([[WAIT], "change 2 of 3 · ~9 min left"]);
    press("j");
    expect([shown(), where()]).toEqual([[CARD], "change 3 of 3 · ~3 min left"]);
    // The lockfile isn't read, so this is the last, and the end comes after it.
    press("j", "j");
    expect([shown(), where()]).toEqual([[], "all read"]);
    press("k");
    expect(shown()).toEqual([CARD]);
    press("k", "k", "k");
    expect(shown()).toEqual([PAY]);
    fireEvent.click(screen.getByRole("button", { name: /^Next change/ }));
    expect(shown()).toEqual([WAIT]);
  });

  it("tells a chapter's story at its first change, and why a file matters at its first", async () => {
    await open();
    press("Shift+Z");
    const said = () => ["Retries, in short.", "Start here.", "Cards, in short."].map((t) => !!screen.queryByText(t));
    expect(said()).toEqual([true, true, false]);
    press("j");
    expect(said()).toEqual([false, false, false]);
    // ]] goes to the next chapter's first change.
    press("]", "]");
    expect([shown(), said()]).toEqual([[CARD], [false, false, true]]);
    press("[", "[");
    expect(shown()).toEqual([PAY]);
  });

  it("goes through the files in the list's order when Claude hasn't read them", async () => {
    const { where } = await open({ read: false });
    press("Shift+Z");
    expect(shown()).toEqual([CARD]);
    expect(where()).toBe("change 1 of 3");
  });

  it("shows the change that holds what a motion goes to, and leaves for a file it doesn't go through", async () => {
    const { where } = await open();
    press("Shift+Z", "]", "t");
    expect([shown(), cursorLine()]).toEqual([[CARD], "src/card.ts 9"]);
    press("[", "c");
    expect([shown(), cursorLine()]).toEqual([[WAIT], "src/pay.ts 41"]);
    press("g", "g");
    expect(shown()).toEqual([PAY]);
    press("Shift+G");
    expect(shown()).toEqual([WAIT]);
    press("]", "f", "]", "f");
    expect(where()).toBeNull();
    expect(shown()).toHaveLength(3);
  });

  it("starts at the change you are at, and comes out at the line you were on", async () => {
    const { where } = await open();
    press("]", "c", "]", "c");
    expect(cursorLine()).toBe("src/pay.ts 41");
    press("Shift+Z");
    expect([shown(), cursorLine()]).toEqual([[WAIT], "src/pay.ts 41"]);
    press("j", "Escape");
    expect(where()).toBeNull();
    expect([shown().length, cursorLine()]).toEqual([3, "src/card.ts 9"]);
  });

  it("keeps a comment being written while you go to other changes and out", async () => {
    await open();
    press("Shift+Z", "c");
    const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { ...BOX, hidden: true });
    fireEvent.change(box(), { target: { value: "Why three" } });
    // J in the box is a letter.
    pressKey("j", box());
    expect(shown()).toEqual([PAY]);
    const review = screen.getByRole("region", { name: /^Review !/ });
    for (const key of ["j", "j", "Escape"]) {
      pressKey(key, review);
      expect(box().value).toBe("Why three");
    }
    expect(shown()).toHaveLength(3);
  });

  it("goes to Files from another tab, by its key or Space z, at the first file you haven't viewed", async () => {
    const { review, where } = await open();
    act(() => screen.getByRole("article", { name: "src/pay.ts" }).focus());
    press("v");
    fireEvent.click(screen.getByRole("tab", { name: "Overview" }));
    act(() => void window.dispatchEvent(new Event(TOGGLE_ZEN)));
    await screen.findByRole("article", { name: "src/card.ts" });
    expect([shown(), where()]).toEqual([[CARD], "change 3 of 3 · ~3 min left"]);
    // Another tab is as it always is, and Files goes on in zen mode.
    pressKey("Tab", review);
    expect([screen.getByRole("tab", { name: /^Threads/, selected: true }) !== null, where()]).toEqual([true, null]);
  });
  it("starts anew from another tab, not at what was looked at before it", async () => {
    await open();
    press("Shift+Z", "j", "Shift+Z");
    fireEvent.click(screen.getByRole("tab", { name: "Overview" }));
    press("Shift+Z");
    await waitFor(() => expect(shown()).toEqual([PAY]));
  });

  it("shows the change just read when something else in the review ends it", async () => {
    await open();
    press("Shift+Z", "j");
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => undefined);
    // To the files' list.
    press("/");
    expect(shown()).toHaveLength(3);
    expect((scrolled.mock.contexts[0] as Element | undefined)?.textContent).toContain("wait()");
    scrolled.mockRestore();
  });

  it("shows the change that holds each match of find", async () => {
    await open({ diff: [file("src/pay.ts", hunk(3, "retry()"), hunk(40, "retry(2)")), ...files.slice(1)] });
    press("Shift+Z");
    const { field } = await findWord("retry(");
    const seen = [];
    for (let i = 0; i < 4; i++) {
      seen.push(shown()[0]?.[1]);
      pressKey("Enter", field);
      await act(async () => undefined);
    }
    expect(new Set(seen)).toEqual(new Set(["retry()", "retry(2)"]));
  });

  it("goes on to the next chapter while one is read alone", async () => {
    await open();
    fireEvent.click(screen.getAllByRole("button", { name: "Read this chapter" })[0] as HTMLElement);
    await waitFor(() => expect(screen.queryByRole("article", { name: "src/card.ts" })).toBeNull());
    press("Shift+Z", "]", "]");
    expect(shown()).toEqual([CARD]);
  });

  it("shows a suggestion you went on from before a key acts on it", async () => {
    const comment = { path: "src/pay.ts", line: 4, text: "Three tries?" };
    const { review } = await open({ comments: [comment] });
    press("Shift+Z", "n", "j");
    expect(shown()).toEqual([WAIT]);
    pressKey("x", review);
    expect(shown()).toEqual([PAY]);
    expect(screen.getAllByText("Three tries?").length).toBeGreaterThan(0);
    press("x");
    expect(screen.queryByText("Three tries?")).toBeNull();
  });

  it("jumps from Finish review to a thread in a file you have viewed", async () => {
    const { review } = await open();
    act(() => screen.getByRole("article", { name: "src/card.ts" }).focus());
    press("v");
    press("Shift+Z");
    pressKey("Tab", review);
    pressKey("x", screen.getByRole("region", { name: "Threads tab" }));
    pressKey("Mod+Enter", review);
    fireEvent.click(await screen.findByRole("button", { name: "Jump" }));
    await waitFor(() => expect(shown()).toEqual([CARD]));
  });

  it("asks before it draws a very large change", async () => {
    const big = hunk(1, "line");
    big.lines = Array.from({ length: 1001 }, (_, i) => ({ kind: "add", new: i + 1, text: `line ${i}` }));
    await open({ diff: [file("src/big.ts", big), ...files] });
    press("Shift+Z");
    press("]", "f");
    const up = () => document.querySelector<HTMLElement>(".kd-review-file:not([hidden])");
    while (up()?.dataset.path !== "src/big.ts") press("j");
    expect(up()?.querySelectorAll(".kd-diff-code")).toHaveLength(0);
    expect(up()?.textContent).toContain("Large diff · 1,001 lines");
    // Gone past without Show, it isn't read.
    press("j");
    expect(up()?.dataset.path).not.toBe("src/big.ts");
    press("Escape");
    expect(isViewed("src/big.ts")).toBe(false);
  });

  it("stays where you scrolled a change to while another pane has the keys", async () => {
    const { setActive } = await open();
    press("Shift+Z");
    const pane = document.querySelector(".kd-review-diffs") as HTMLElement;
    pane.scrollTop = 90;
    setActive(false);
    setActive(true);
    expect(pane.scrollTop).toBe(90);
    press("j");
    expect(pane.scrollTop).toBe(0);
  });

  it("has what is said of a change under it, with its line, and none of it between the lines", async () => {
    await open({ comments: [{ path: "src/card.ts", line: 9, text: "Name the code." }] });
    press("Shift+Z", "j", "j");
    const under = document.querySelector(".kd-review-file:not([hidden]) .kd-zen-notes") as HTMLElement;
    const [thread, suggestion] = under.querySelectorAll<HTMLElement>(".kd-zen-said");
    expect(thread?.textContent).toMatch(/Line 9, Anna Lind.*Why here\?.*Reply/);
    expect(suggestion?.textContent).toMatch(/Line 9.*Name the code\..*Add to my review.*Edit.*Discard/);
    expect(screen.getAllByText("Why here?")).toHaveLength(1);
    // ]t and N still land on the line it is on.
    press("]", "t");
    expect(cursorLine()).toBe("src/card.ts 9");
    // Alone under the change it is read as it stands, so A takes it at once, and it stays there as your draft.
    press("a");
    expect(under.textContent).toMatch(/You · line 9Name the code\.Draft, only you see it/);
    expect(screen.queryByText("Add to my review")).toBeNull();
    // Out of zen each is back under its line.
    press("Escape");
    expect(document.querySelector(".kd-zen-said")).toBeNull();
    expect(screen.getByRole("region", { name: "Thread 5" })).toBeTruthy();
  });

  it("goes to the first suggestion of a change with several before a key acts on one", async () => {
    const on = (text: string) => ({ path: "src/pay.ts", line: 4, text });
    await open({ comments: [on("First."), on("Second.")] });
    press("Shift+Z", "x");
    expect(document.querySelector('[data-current="true"]')?.textContent).toContain("First.");
    press("x");
    expect([screen.queryByText("First."), screen.queryByText("Second.") !== null]).toEqual([null, true]);
  });

  it("replies with R to the thread under the change, and leaves the key alone without one", async () => {
    await open();
    press("Shift+Z", "r");
    expect(screen.queryByRole("textbox", { name: /^Reply/ })).toBeNull();
    press("j", "j", "r");
    const box = screen.getByRole("textbox", { name: "Reply in thread 5" });
    fireEvent.change(box, { target: { value: "For fraud." } });
    pressKey("Mod+Enter", box);
    const thread = screen.getByRole("region", { name: "Thread 5" });
    expect(thread.textContent).toContain("YouFor fraud.Draft reply, only you see it");
  });

  it("goes on after the suggestion you handled, past the ones you skipped", async () => {
    const on = (text: string) => ({ path: "src/pay.ts", line: 4, text });
    await open({ comments: [on("First."), on("Second."), on("Third.")] });
    press("Shift+Z", "n", "n", "x", "n");
    expect(document.querySelector('[data-current="true"]')?.textContent).toContain("Third.");
  });

  it("brings what is said into view, also under a change taller than it", async () => {
    await open({ comments: [{ path: "src/card.ts", line: 9, text: "Name the code." }] });
    press("Shift+Z");
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => undefined);
    const last = () => scrolled.mock.contexts.at(-1) as Element | undefined;
    press("]", "t");
    expect(last()?.getAttribute("aria-label")).toBe("Thread 5");
    press("n");
    expect(last()?.textContent).toContain("Name the code.");
    // It is the current one already, and comes back into view all the same.
    press("k");
    scrolled.mockClear();
    press("x");
    expect(last()?.textContent).toContain("Name the code.");
    scrolled.mockRestore();
  });

  it("goes back to the reply being written rather than lose it for another", async () => {
    const [on] = threads as [PullThread];
    await open({ said: [on, { ...on, id: 6, path: "src/pay.ts", line: 4 }] });
    press("Shift+Z", "r");
    fireEvent.change(screen.getByRole("textbox", { name: "Reply in thread 6" }), { target: { value: "Half" } });
    const review = screen.getByRole("region", { name: /^Review !/ });
    for (const key of ["j", "j", "r"]) pressKey(key, review);
    expect(shown()).toEqual([PAY]);
    expect((document.activeElement as HTMLTextAreaElement).value).toBe("Half");
  });

  it("says when a thread is on a line that was removed", async () => {
    const [on] = threads as [PullThread];
    const gone = hunk(8, "decline()");
    gone.lines.splice(1, 0, { kind: "del", old: 9, text: "fail()" });
    await open({ said: [{ ...on, removed: true }], diff: [file("src/card.ts", gone)] });
    press("Shift+Z");
    expect(screen.getByRole("region", { name: "Thread 5" }).textContent).toContain("Removed line 9, Anna Lind");
  });

  const isViewed = (path: string) =>
    within(screen.getByRole("article", { name: path })).getByRole<HTMLInputElement>("checkbox").checked;

  it("marks a file viewed once all its changes have shown and you go on", async () => {
    await open();
    press("Shift+Z", "]", "]", "j");
    // Its first change never showed: ]] went past it, and the end says so.
    expect(screen.getByRole("heading", { name: "You have read 2 of 3 changes" })).toBeTruthy();
    press("Escape");
    expect([isViewed("src/pay.ts"), isViewed("src/card.ts")]).toEqual([false, true]);
    press("Shift+Z");
    while (screen.queryByRole("region", { name: "The end of the changes" }) === null) press("j");
    press("k", "k");
    press("j", "j");
    expect(screen.getByRole("heading", { name: "You have read all 3 changes" })).toBeTruthy();
    press("Shift+Z");
    expect([isViewed("src/pay.ts"), isViewed("src/card.ts")]).toEqual([true, true]);
  });

  it("ends with every change, what waits, and the ways on", async () => {
    const at = (path: string, line: number, text: string) => ({ path, line, text });
    const loose = at("src/card.ts", 90, "No such line.");
    await open({ comments: [at("src/pay.ts", 4, "One."), at("src/pay.ts", 41, "Two."), loose] });
    press("Shift+Z", "a", "j", "j", "j");
    const end = screen.getByRole("region", { name: "The end of the changes" });
    expect(document.activeElement).toBe(end);
    expect([...end.querySelectorAll("li")].map((li) => li.textContent)).toEqual([
      "✓pay.ts · lines 3–41 comment drafted",
      "●pay.ts · lines 40–41Suggestion on line 41 waits",
      "✓card.ts · lines 8–9Read",
    ]);
    expect(end.textContent).toContain("2 suggestions have no answer yet. One comment is ready to send.");
    expect(end.textContent).toContain("2 of 2 files viewed");
    // What has no line in the diff stands there too.
    expect(screen.getByText("No such line.")).toBeTruthy();
    press("Mod+Shift+Enter");
    expect(await screen.findByRole("dialog", { name: /^Finish review/ })).toBeTruthy();
    fireEvent.keyDown(document.activeElement as Element, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: /^Go to the next suggestion/ }));
    expect(shown()).toEqual([WAIT]);
  });

  it("goes from the end to a change, or out to the last one", async () => {
    await open();
    press("Shift+Z", "j", "j", "j");
    fireEvent.click(screen.getByRole("button", { name: /^pay.ts · lines 40/ }));
    expect(shown()).toEqual([WAIT]);
    press("j", "j", "Escape");
    await waitFor(() => expect(cursorLine()).toBe("src/card.ts 9"));
  });

  it("marks files viewed on every way on, but not past a held key or against you", async () => {
    await open();
    press("Shift+Z");
    for (let i = 0; i < 4; i++) fireEvent.keyDown(document.activeElement as Element, { key: "j", repeat: true });
    expect(screen.getByRole("heading", { name: "You have read 0 of 3 changes" })).toBeTruthy();
    press("k", "k", "k", "j", "]", "]");
    press("k", "v", "j");
    press("Shift+Z");
    // ]] marked it, V took the mark off, and going on again leaves it off.
    expect(isViewed("src/pay.ts")).toBe(false);
  });

  it("tells a suggestion you discarded from one you added and posted", async () => {
    const on = (line: number, text: string) => ({ path: "src/pay.ts", line, text });
    await open({ comments: [on(4, "One."), on(41, "Two.")] });
    press("Shift+Z", "x", "j", "a", "j", "j");
    const says = () => [...document.querySelectorAll(".kd-zen-end-says")].map((el) => el.textContent);
    expect(says()).toEqual(["Suggestion discarded", "1 comment drafted", "Read"]);
    press("k", "k");
    fireEvent.click(
      within(document.querySelector(".kd-zen-said") as HTMLElement).getByRole("button", { name: "Discard" }),
    );
    press("j", "j");
    expect(says()).toEqual(["Suggestion discarded", "Read", "Read"]);
  });

  it("goes through the open threads alone from Threads, until you go to another change", async () => {
    const [on] = threads as [PullThread];
    const settled: PullThread = { ...on, id: 6, status: "fixed", path: "src/pay.ts", line: 4 };
    const { review, where } = await open({ said: [on, settled, { ...on, id: 7, path: "src/pay.ts", line: 41 }] });
    pressKey("Tab", review);
    pressKey("Shift+Z", review);
    await waitFor(() => expect(shown()).toEqual([WAIT]));
    expect(where()).toBe("change 1 of 2 · open threads");
    press("j");
    expect(shown()).toEqual([CARD]);
    press("j");
    expect(screen.getByRole("heading", { name: "You have read all 2 changes with open threads" })).toBeTruthy();
    // A file isn't viewed for the changes that were left out.
    press("k", "[", "c", "[", "c");
    expect([shown(), where()]).toEqual([[PAY], "change 1 of 3 · ~9 min left"]);
    press("Escape");
    expect([isViewed("src/pay.ts"), isViewed("src/card.ts")]).toEqual([false, true]);
  });

  it("goes through only what was pushed since you looked from Iterations", async () => {
    const { review, where } = await open({ pushes });
    fireEvent.click(screen.getByRole("tab", { name: /^Iterations/ }));
    pressKey("Shift+Z", review);
    await waitFor(() => expect([shown(), where()]).toEqual([[WAIT], "change 1 of 1 · ~6 min left"]));
    // Only a part of the file showed, so it isn't viewed.
    press("j");
    expect(screen.getByRole("heading", { name: "You have read the one change" })).toBeTruthy();
    press("Escape");
    expect(isViewed("src/pay.ts")).toBe(false);
  });

  it("starts over with the changes Files lists: the new pushes, then every open thread, then the new pushes", async () => {
    const { review, where } = await open({ pushes });
    // Files has no tabs in zen mode: Tab goes to Threads, and then Iterations.
    const zenFrom = (...tabs: string[]) => {
      for (const key of [...tabs, "Shift+Z"]) pressKey(key, review);
    };
    // At the end, whose last change is one the pushes have at the same place.
    press("Shift+Z", "]", "c", "j", "j");
    expect(where()).toBe("all read");
    zenFrom("Tab", "Tab");
    await waitFor(() => expect([shown(), where()]).toEqual([[WAIT], "change 1 of 1 · ~6 min left"]));
    // Its thread is in a file nobody pushed to since.
    zenFrom("Tab");
    await waitFor(() => expect([shown(), where()]).toEqual([[CARD], "change 1 of 1 · open threads"]));
    zenFrom("Tab", "Tab");
    await waitFor(() => expect([shown(), where()]).toEqual([[WAIT], "change 1 of 1 · ~6 min left"]));
  });

  it("goes to the next chapter from the open threads, though none is there, and marks the file it read viewed", async () => {
    const at = (id: number, line: number) => ({ ...(threads[0] as PullThread), id, path: "src/pay.ts", line });
    const { review, where } = await open({ said: [at(5, 4), at(6, 41)] });
    fireEvent.click(screen.getByRole("tab", { name: /^Threads/ }));
    pressKey("Shift+Z", review);
    await waitFor(() => expect([shown(), where()]).toEqual([[PAY], "change 1 of 2 · open threads"]));
    press("j", "]", "]");
    expect([shown(), where()]).toEqual([[CARD], "change 3 of 3 · ~3 min left"]);
    press("Escape");
    expect(isViewed("src/pay.ts")).toBe(true);
  });
});
