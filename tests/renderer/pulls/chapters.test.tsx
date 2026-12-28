// @vitest-environment jsdom

import type { Chapter, FirstRead, InboxPull } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PullReview } from "../../../src/renderer/pulls/PullReview.js";
import { openFiles } from "../../helpers/open-files.js";
import { windowOf } from "../../helpers/setup-ui-sdk.js";
import { writeIn } from "../../helpers/write-in.js";

// Wide enough for the context rail.
beforeEach(() => vi.stubGlobal("matchMedia", windowOf(false)));
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

const file = (path: string): FileDiff => ({
  ...{ path, status: "modified", binary: false, added: 1, removed: 0, blob: path, hunks: [] },
});
const files = [
  "docs/rooms.md",
  "src/Clock.cs",
  "src/Harvest.cs",
  "src/Room.cs",
  "src/RoomList.cs",
  "package-lock.json",
];
const chapter = (title: string, minutes: number, note: string, ...paths: string[]): Chapter => ({
  ...{ title, minutes, note, paths, story: `${title}, in short.` },
});
const CHAPTERS = [
  chapter("Rooms count", 6, "Counted in crates. Never over the limit.", "src/Room.cs", "src/RoomList.cs"),
  chapter("Harvests book", 4, "", "src/Harvest.cs", "package-lock.json"),
  chapter("Only generated", 0, "", "package-lock.json"),
  chapter("Docs", 0, "", "docs/rooms.md"),
];
const pull: InboxPull = {
  ...{ organization: "contoso", project: "Orchard", projectId: "p", repositoryId: "r", repository: "orchard" },
  ...{ id: 0, title: "Book a cool room", author: { id: "anna", name: "Anna Lind" }, source: "rooms", target: "main" },
  ...{ created: "2026-12-22T10:00:00Z", draft: false, head: "abc", conflicts: false, reviewers: [], tags: [] },
  ...{ me: "me", askedAs: "me", toWorkThrough: null, group: "waiting", url: "https://dev.azure.com/contoso" },
  stats: { files: files.length, added: 6, removed: 0 },
  checks: { build: "passed", policies: { passed: 1, required: 1 }, list: [] },
  comments: { open: 0, yours: { answered: 0, all: 0 } },
  about: { description: "", workItems: [], titlesError: null },
  firstRead: null,
};

const readOf = (chapters: Chapter[] | null, over: Partial<FirstRead> = {}): FirstRead => ({
  ...{ summary: "", comments: [], signals: null, walk: null, chapters },
  order: [{ path: "src/Room.cs", why: "The others build on it." }],
  ...over,
});

let id = 200;
/** Opens the review on Files with Claude's `chapters`; null for a read without any. */
async function open(
  chapters: Chapter[] | null = CHAPTERS,
  diffs = files.map(file),
  claude: { firstRead?: InboxPull["firstRead"]; readAgain?: () => Promise<void> } = {},
) {
  const landed = vi.fn();
  const back = vi.fn();
  id += 1;
  render(
    <PullReview
      pull={{
        ...{ ...pull, id },
        firstRead: claude.firstRead ?? { state: "read", read: readOf(chapters) },
      }}
      now={Date.parse("2026-12-22T12:00:00Z")}
      syncedAt="2026-12-22T12:00:00Z"
      diff={() => Promise.resolve(diffs)}
      iterations={() => Promise.resolve([])}
      pushRead={() => Promise.reject(new Error("No read"))}
      lines={() => Promise.resolve([])}
      threads={() => Promise.resolve([])}
      post={() => Promise.reject(new Error("No post"))}
      onReviewing={(at) => landed(at?.landed)}
      readYours={undefined}
      readAgain={claude.readAgain}
      onBack={back}
    />,
  );
  openFiles();
  await screen.findByRole("region", { name: "Diffs" });
  return { review: screen.getByRole("region", { name: `Review !${id}` }), landed, back };
}
const press = (...keys: string[]) => {
  for (const key of keys) fireEvent.keyDown(document.activeElement as Element, { key, shiftKey: /^[A-Z]$/.test(key) });
};
const list = () => within(screen.getByRole("navigation", { name: "Changed files" }));
const rail = () => within(screen.getByRole("complementary", { name: "Context" }));
const block = () => screen.queryByRole("region", { name: "This chapter" });
const says = () => block()?.querySelector("h4")?.textContent;
const read = () => fireEvent.click(rail().getByRole("button", { name: "Read this chapter" }));
const shown = () => screen.getAllByRole("article").map((a) => a.getAttribute("aria-label"));
const folders = () => fireEvent.click(list().getByRole("button", { name: "Folders" }));
const pick = (name: string) => fireEvent.click(list().getByText(name).closest("button") as HTMLElement);
const row = (name: string) => list().getByText(name).closest('[role="treeitem"]') as HTMLElement;
/** What the row the keys are on says; not of a button in it. */
const focused = () => (document.activeElement?.role === "treeitem" ? document.activeElement.textContent : null);
const opened = () =>
  list()
    .queryAllByRole("button", { expanded: true })
    .map((b) => b.textContent)
    .filter((text) => /^\d/.test(text ?? ""));

describe("the chapter at the rail's head", () => {
  it("holds what Claude says of it, what to check to tick, and how far through it you are", async () => {
    await open();
    expect(rail().getAllByRole("region")[0]).toBe(block());
    expect(says()).toBe("Chapter 1 of 46 min");
    expect(block()?.textContent).toContain("Rooms countRooms count, in short.");
    const checks = within(rail().getByRole("list", { name: "What to check" })).getAllByRole<HTMLInputElement>(
      "checkbox",
    );
    expect(checks.map((c) => c.closest("label")?.textContent)).toEqual(["Counted in crates.", "Never over the limit."]);
    fireEvent.click(checks[0] as HTMLElement);
    expect(checks.map((c) => c.checked)).toEqual([true, false]);
    expect(block()?.textContent).toContain("0 of 2 files viewed");
    press("v");
    expect(block()?.textContent).toContain("1 of 2 files viewed");
    expect(rail().getByRole("region", { name: "This file" }).textContent).toContain("The others build on it.");
  });

  it("leaves what the rail says of the file's uses true while it is read alone, and a use brings its file back", async () => {
    const adds = (path: string, text: string) => ({
      ...file(path),
      hunks: [
        {
          ...{ oldStart: 0, oldLines: 0, newStart: 1, newLines: 1, section: "" },
          lines: [{ kind: "add" as const, new: 1, text }],
        },
      ],
    });
    await open(CHAPTERS, [
      ...[file("docs/rooms.md"), file("src/Clock.cs"), adds("src/Harvest.cs", "Room next;")],
      ...[adds("src/Room.cs", "public class Room"), file("src/RoomList.cs"), file("package-lock.json")],
    ]);
    const used = () => rail().getByRole("region", { name: "Used in this PR" });
    expect(used().textContent).toContain("Room1 lineHarvest");
    read();
    expect(shown()).toEqual(["src/Room.cs", "src/RoomList.cs"]);
    expect(used().textContent).toContain("Room1 lineHarvest");
    fireEvent.click(within(used()).getByRole("button", { name: "Harvest" }));
    expect(shown()).toContain("src/Harvest.cs");
  });

  it("is the open one in Suggested, and the file in view's while that is folded and in Folders", async () => {
    await open();
    const docs = () => fireEvent.click(list().getByRole("button", { name: /Docs/ }));
    docs();
    expect(says()).toBe("Chapter 4 of 4skim");
    docs();
    expect(says()).toBe("Chapter 1 of 46 min");
    folders();
    pick("Harvest.cs");
    expect(says()).toBe("Chapter 2 of 44 min");
    // A generated file isn't counted, and Claude put this one in no chapter.
    expect(block()?.textContent).toContain("0 of 1 file viewed");
    pick("Clock.cs");
    expect(block()).toBeNull();
  });

  it("reads one chapter at a time, and All files, there or over the list, brings the others back", async () => {
    const { review } = await open();
    read();
    expect(shown()).toEqual(["src/Room.cs", "src/RoomList.cs"]);
    expect(list().getByText("Chapter 1: Rooms count")).toBeTruthy();
    fireEvent.click(rail().getByRole("button", { name: "All files" }));
    expect(shown()).toHaveLength(files.length);
    folders();
    pick("Harvest.cs");
    read();
    expect(shown()).toEqual(["src/Harvest.cs", "package-lock.json"]);
    fireEvent.click(list().getByRole("button", { name: "All files" }));
    expect(shown()).toHaveLength(files.length);
    expect(document.activeElement).toBe(review);
  });

  it("stands over the tree in a narrow review, which has no rail, and reading it closes the list", async () => {
    vi.stubGlobal("matchMedia", windowOf(true));
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Files" }));
    expect(list().getByRole("region", { name: "This chapter" })).toBe(block());
    // Not in what scrolls with the rows: the list finds a row by how far it is scrolled.
    expect(list().getByRole("tree").parentElement?.contains(block())).toBe(false);
    writeIn(list().getByRole("searchbox"), "room");
    expect(block()).toBeNull();
    writeIn(list().getByRole("searchbox"), "");
    fireEvent.click(list().getByRole("button", { name: "Read this chapter" }));
    expect(screen.queryByRole("navigation", { name: "Changed files" })).toBeNull();
    expect(shown()).toEqual(["src/Room.cs", "src/RoomList.cs"]);
  });
});

describe("the keys to the chapters", () => {
  it("goes with ⇧C to the open chapter in Suggested, also from Folders with the tree hidden, or a folded one", async () => {
    const { review } = await open();
    folders();
    fireEvent.keyDown(review, { key: "b", ctrlKey: true });
    press("C");
    expect(list().getByRole("button", { name: /^Suggested/, pressed: true })).toBeTruthy();
    expect(focused()).toContain("Rooms count");
    fireEvent.click(list().getByRole("button", { name: /Rooms count/, expanded: true }));
    expect(opened()).toEqual([]);
    press("C");
    expect(opened()).toEqual(["1 · Rooms count6 min"]);
    expect(focused()).toContain("Rooms count");
  });

  it("goes with ⇧C to the list's first row without chapters, and is a letter in the filter", async () => {
    await open(null);
    press("C");
    expect(document.activeElement).toBe(list().getAllByRole("treeitem")[0]);
    const filter = list().getByRole("searchbox");
    filter.focus();
    press("C");
    expect(document.activeElement).toBe(filter);
  });

  it("steps the chapters with ]] and [[, past one with only generated files, and stops at the ends", async () => {
    const { landed } = await open();
    press("]", "]");
    expect(opened()).toEqual(["2 · Harvests book4 min"]);
    expect(says()).toBe("Chapter 2 of 44 min");
    expect(landed).toHaveBeenLastCalledWith("chapter 2 of 4");
    press("]", "]");
    expect(opened()).toEqual(["4 · Docsskim"]);
    press("]", "]");
    expect(opened()).toEqual(["4 · Docsskim"]);
    expect(landed).toHaveBeenLastCalledWith("No next chapter");
    // From the diffs the focus stays there.
    expect(document.activeElement?.closest("nav")).toBeNull();
  });

  it("leaves the focus on its row with ]] and [[, and takes it along only from a row that goes", async () => {
    await open();
    press("C", "]", "]");
    expect(opened()).toEqual(["2 · Harvests book4 min"]);
    expect(focused()).toContain("Rooms count");
    row("Harvest.cs").focus();
    press("[", "[");
    expect(opened()).toEqual(["1 · Rooms count6 min"]);
    expect(focused()).toContain("Rooms count");
    // Each chapter read alone is a list of its own.
    read();
    row("RoomList.cs").focus();
    press("]", "]");
    expect(shown()).toEqual(["src/Harvest.cs", "package-lock.json"]);
    expect(focused()).toContain("Harvests book");
  });

  it("marks all of the chapter with V on its row, and folds it with ↵, also while it is read alone", async () => {
    await open();
    read();
    press("C", "v");
    expect(block()?.textContent).toContain("2 of 2 files viewed");
    expect(focused()).toContain("Rooms count");
    press("Enter");
    expect(opened()).toEqual([]);
    expect(says()).toBe("Chapter 1 of 46 min");
    press("Enter", "v");
    expect(opened()).toEqual(["1 · Rooms count6 min"]);
    expect(block()?.textContent).toContain("0 of 2 files viewed");
    // With its files hidden the row goes, and the focus with it to the list's foot.
    fireEvent.click(list().getByRole("button", { name: "Hide viewed" }));
    press("C", "v");
    expect(list().queryAllByRole("treeitem")).toEqual([]);
    expect(document.activeElement?.textContent).toBe("Hide viewed");
    expect(shown()).toEqual(["src/Room.cs", "src/RoomList.cs"]);
  });

  it("passes a chapter by that Hide viewed leaves out, as the list does", async () => {
    await open();
    pick("Room.cs");
    press("v");
    pick("RoomList.cs");
    press("v");
    fireEvent.click(list().getByRole("button", { name: "Hide viewed" }));
    expect(opened()).toEqual(["2 · Harvests book4 min"]);
    expect(says()).toBe("Chapter 2 of 44 min");
    press("[", "[");
    expect(says()).toBe("Chapter 2 of 44 min");
  });

  it("goes to the open chapter's row while a filter has them all open", async () => {
    await open();
    press("]", "]");
    writeIn(list().getByRole("searchbox"), "s");
    press("C");
    expect(focused()).toContain("Harvests book");
  });

  it("leaves the focus in the list alone when ]] opens nothing", async () => {
    await open();
    folders();
    row("RoomList.cs").focus();
    press("]", "]");
    expect(document.activeElement).toBe(row("RoomList.cs"));
  });

  it("reads the next chapter with ]] while one is read, and says where the chapters are in Folders", async () => {
    const { landed } = await open();
    read();
    press("]", "]");
    expect(shown()).toEqual(["src/Harvest.cs", "package-lock.json"]);
    fireEvent.click(rail().getByRole("button", { name: "All files" }));
    folders();
    press("]", "]");
    await waitFor(() => expect(landed).toHaveBeenLastCalledWith("The chapters are in Suggested"));
    expect(shown()).toHaveLength(files.length);
  });
});

describe("what Claude read of each chapter", () => {
  const said = () => [...document.querySelectorAll('.kd-tree-row[data-kind="said"]')].map((r) => r.textContent);
  const missed = [{ chapter: 0, why: "it took longer than 10 minutes" }];

  it("is said under a chapter it couldn't read, whose rail says why and has R read it again", async () => {
    const readAgain = vi.fn(() => Promise.reject(new Error("You are signed out")));
    await open(CHAPTERS, files.map(file), {
      firstRead: { state: "read", read: readOf(CHAPTERS, { missed }) },
      readAgain,
    });
    expect(said()).toEqual(["Claude couldn't read these 2 files"]);
    expect(list().getAllByRole("treeitem")[0]?.getAttribute("aria-description")).toContain(
      "Claude couldn't read these",
    );
    expect(block()?.textContent).toContain("Claude couldn't read this chapter: it took longer than 10 minutes.");
    press("r");
    expect(readAgain).toHaveBeenCalledWith({ organization: "contoso", repositoryId: "r", id });
    expect((await rail().findByRole("alert")).textContent).toContain("You are signed out");
    // The keys pass the words by.
    row("1 · Rooms count").focus();
    press("ArrowDown");
    expect(focused()).toContain("src");
    press("ArrowUp");
    expect(focused()).toContain("1 · Rooms count");
  });

  it("counts the files it saw only in part, and says nothing where it read them all or nobody noted it", async () => {
    const seen = {
      "src/Room.cs": { changes: "some", file: "part" },
      "src/RoomList.cs": { changes: "all", file: "none" },
      "src/Harvest.cs": { changes: "none", file: "none" },
    } as const;
    await open(CHAPTERS, files.map(file), { firstRead: { state: "read", read: readOf(CHAPTERS, { seen }) } });
    expect(said()).toEqual(["Claude read 1 file only in part", "Claude didn't read 1 file"]);
    expect(block()?.textContent).not.toContain("Claude couldn't");
    cleanup();
    await open();
    expect(said()).toEqual([]);
  });

  it("is on the chapters' rows while it reads, with the chapters and comments it has so far", async () => {
    const comments = [{ path: "docs/rooms.md", line: 1, text: "Which rooms?" }];
    const at = ["reading", "in line", "in line", "read"] as const;
    const so = { ...readOf(CHAPTERS), chapters: CHAPTERS, comments, at: [...at] };
    await open(CHAPTERS, files.map(file), { firstRead: { state: "reading", so } });
    expect(row("1 · Rooms count").textContent).toContain("reading6 min");
    expect(row("2 · Harvests book").textContent).toContain("in line4 min");
    expect(row("4 · Docs").textContent).not.toContain("in line");
    expect(block()?.textContent).toContain("Claude is reading this chapter.");
    expect(screen.getByText("Which rooms?")).toBeTruthy();
    cleanup();
    // The rest of a read that missed a chapter.
    const rest = ["in line", "read", "read", "read"] as const;
    const read = readOf(CHAPTERS, { missed });
    await open(CHAPTERS, files.map(file), { firstRead: { state: "read", read, rest: [...rest] }, readAgain: vi.fn() });
    expect(said()).toEqual([]);
    expect(row("1 · Rooms count").textContent).toContain("in line");
    expect(screen.queryByRole("button", { name: /Read again/ })).toBeNull();
  });

  it("says what it couldn't read while it reads on, and has Read again once it failed", async () => {
    const at = ["missed", "read", "reading", "in line"] as const;
    const so = { ...readOf(CHAPTERS), chapters: CHAPTERS, comments: [], missed, at: [...at] };
    const readAgain = vi.fn(async () => undefined);
    await open(CHAPTERS, files.map(file), { firstRead: { state: "reading", so }, readAgain });
    expect(said()).toEqual(["Claude couldn't read these 2 files"]);
    expect(block()?.textContent).toContain("Claude couldn't read this chapter: it took longer than 10 minutes.");
    expect(rail().queryByRole("button", { name: /Read again/ })).toBeNull();
    cleanup();
    await open(CHAPTERS, files.map(file), { firstRead: { state: "failed", error: "No network", so }, readAgain });
    expect(row("1 · Rooms count")).toBeTruthy();
    press("r");
    expect(readAgain).toHaveBeenCalledOnce();
  });

  it("doesn't say that it couldn't read a chapter it read alone, but why it isn't done", async () => {
    const alone = [{ chapter: 0, why: "No network", alone: true as const }];
    await open(CHAPTERS, files.map(file), {
      firstRead: { state: "read", read: readOf(CHAPTERS, { missed: alone }) },
      readAgain: vi.fn(),
    });
    expect(said()).toEqual([]);
    expect(block()?.textContent).toContain(
      "Claude read this chapter, but couldn't hold it against the others: No network.",
    );
    expect(rail().getByRole("button", { name: /Read again/ })).toBeTruthy();
  });
});

describe("what the foot says Claude read", () => {
  const all = { changes: "all", file: "whole" } as const;
  const given = { changes: "all", file: "none" } as const;
  const none = { changes: "none", file: "none" } as const;
  const missed = [{ chapter: 0, why: "it took longer than 10 minutes" }];
  const foot = () => screen.queryByRole("button", { name: /^Claude (has )?read / });
  const rows = () => {
    const panel = within(screen.getByRole("dialog", { name: /^What Claude/ }));
    return panel.getAllByRole("term").map((t) => `${t.textContent}: ${t.nextElementSibling?.textContent}`);
  };

  it("counts the files, and opens what it missed, saw in part, by its changes and whole", async () => {
    const seen = {
      ...{ "src/Room.cs": none, "src/RoomList.cs": all, "docs/rooms.md": given, "src/Clock.cs": all },
      "src/Harvest.cs": { changes: "some", file: "part", left: 40 },
    } as const;
    const readAgain = vi.fn(async () => undefined);
    await open(CHAPTERS, files.map(file), {
      firstRead: { state: "read", read: readOf(CHAPTERS, { missed, seen }) },
      readAgain,
    });
    // A file of a chapter it couldn't read doesn't count, though another chapter's read opened it.
    expect(foot()?.textContent).toBe("Claude read 2 of 5 files");
    fireEvent.click(foot() as HTMLElement);
    expect(rows()).toEqual([
      "Couldn't read: 1 · Rooms count, 2 files. It took longer than 10 minutes.",
      "Read in part: Harvest.cs: 40 of its changed lines didn't fit.",
      "Only the changes: 1 file, which Claude didn't open whole",
      "Whole files: 1 file",
    ]);
    fireEvent.keyDown(screen.getByRole("dialog", { name: "What Claude read" }), { key: "r" });
    expect(readAgain).toHaveBeenCalledOnce();
  });

  it("says how far it is with each chapter while it reads", async () => {
    const part = { changes: "some", file: "part", left: 12 } as const;
    const seen = { "src/Room.cs": all, "src/RoomList.cs": part, "src/Harvest.cs": none, "docs/rooms.md": none };
    const at = ["read", "reading", "in line", "in line"] as const;
    const so = { ...readOf(CHAPTERS), chapters: CHAPTERS, seen, at: [...at] };
    await open(CHAPTERS, files.map(file), { firstRead: { state: "reading", so } });
    expect(foot()?.textContent).toBe("Claude has read 1 of 4 files so far");
    fireEvent.click(foot() as HTMLElement);
    expect(rows()).toEqual([
      "Read: 1 · Rooms count, 1 of 2 files",
      "Reading: 2 · Harvests book, 1 file",
      "In line: 4 · Docs, 1 file",
      "Read in part: RoomList.cs: 12 of its changed lines didn't fit.",
    ]);
  });

  it("doesn't count the files of a chapter with only generated ones", async () => {
    const missed = [{ chapter: 2, why: "No network" }];
    const read = readOf(CHAPTERS, { missed, seen: { "src/Room.cs": all } });
    await open(CHAPTERS, files.map(file), { firstRead: { state: "read", read } });
    fireEvent.click(foot() as HTMLElement);
    expect(rows()[0]).toBe("Couldn't read: 3 · Only generated. No network.");
  });

  it("keeps its keys from the review: Esc closes it alone", async () => {
    const read = readOf(CHAPTERS, { seen: { "src/Room.cs": all } });
    const { back } = await open(CHAPTERS, files.map(file), { firstRead: { state: "read", read } });
    fireEvent.click(foot() as HTMLElement);
    const panel = screen.getByRole("dialog", { name: "What Claude read" });
    for (const key of ["v", "Tab", "Escape"]) fireEvent.keyDown(panel, { key });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "What Claude read" })).toBeNull());
    expect(back).not.toHaveBeenCalled();
    expect(screen.getByRole("tab", { name: /^Files/, selected: true })).toBeDefined();
    expect(screen.queryAllByRole("checkbox", { name: /^Viewed/, checked: true })).toEqual([]);
  });

  it("names three files it saw in part and counts the rest, and says nothing where nobody noted it", async () => {
    const part = { changes: "some", file: "none", left: 1 } as const;
    const seen = Object.fromEntries(["a", "b", "c", "d", "e"].map((name) => [`src/${name}.ts`, part]));
    await open(null, files.map(file), { firstRead: { state: "read", read: readOf(null, { seen }) } });
    fireEvent.click(foot() as HTMLElement);
    expect(rows()[0]).toMatch(/^Read in part: a\.ts: .*c\.ts: 1 of its changed lines didn't fit\.And 2 more\.$/);
    cleanup();
    await open();
    expect(foot()).toBeNull();
  });
});
