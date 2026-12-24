// @vitest-environment jsdom

import type { Chapter, InboxPull } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PullReview } from "../../../src/renderer/pulls/PullReview.js";
import { windowOf } from "../../helpers/setup-ui-sdk.js";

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

let id = 200;
/** Opens the review on Files with Claude's `chapters`; null for a read without any. */
async function open(chapters: Chapter[] | null = CHAPTERS) {
  const landed = vi.fn();
  id += 1;
  render(
    <PullReview
      pull={{
        ...{ ...pull, id },
        firstRead: {
          state: "read",
          read: {
            ...{ summary: "", comments: [], signals: null, walk: null, chapters },
            order: [{ path: "src/Room.cs", why: "The others build on it." }],
          },
        },
      }}
      now={Date.parse("2026-12-22T12:00:00Z")}
      syncedAt="2026-12-22T12:00:00Z"
      diff={() => Promise.resolve(files.map(file))}
      iterations={() => Promise.resolve([])}
      pushRead={() => Promise.reject(new Error("No read"))}
      lines={() => Promise.resolve([])}
      threads={() => Promise.resolve([])}
      post={() => Promise.reject(new Error("No post"))}
      onReviewing={(at) => landed(at?.landed)}
      readYours={undefined}
      onBack={() => undefined}
    />,
  );
  await screen.findByRole("region", { name: "Diffs" });
  return { review: screen.getByRole("region", { name: `Review !${id}` }), landed };
}
const press = (...keys: string[]) => {
  for (const key of keys)
    fireEvent.keyDown(document.activeElement as Element, { key, shiftKey: key !== key.toLowerCase() });
};
const list = () => within(screen.getByRole("navigation", { name: "Changed files" }));
const rail = () => within(screen.getByRole("complementary", { name: "Context" }));
const block = () => screen.queryByRole("region", { name: "This chapter" });
const says = () => block()?.querySelector("h4")?.textContent;
const read = () => fireEvent.click(rail().getByRole("button", { name: "Read this chapter" }));
const shown = () => screen.getAllByRole("article").map((a) => a.getAttribute("aria-label"));
const folders = () => fireEvent.click(list().getByRole("button", { name: "Folders" }));
const pick = (name: string) => fireEvent.click(list().getByText(name).closest("button") as HTMLElement);
const opened = () =>
  list()
    .getAllByRole("button", { expanded: true })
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

  it("is the open one in Suggested, and the file in view's while that is folded and in Folders", async () => {
    await open();
    const row = (name: RegExp) => list().getByRole("button", { name });
    fireEvent.click(row(/Docs/));
    expect(says()).toBe("Chapter 4 of 4skim");
    fireEvent.click(row(/Docs/));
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
    fireEvent.change(list().getByRole("searchbox"), { target: { value: "room" } });
    expect(block()).toBeNull();
    fireEvent.change(list().getByRole("searchbox"), { target: { value: "" } });
    fireEvent.click(list().getByRole("button", { name: "Read this chapter" }));
    expect(screen.queryByRole("navigation", { name: "Changed files" })).toBeNull();
    expect(shown()).toEqual(["src/Room.cs", "src/RoomList.cs"]);
  });
});

describe("the keys to the chapters", () => {
  it("goes with ⇧C to the open chapter in Suggested, also from Folders with the tree hidden, or a folded one", async () => {
    const { review } = await open();
    folders();
    fireEvent.keyDown(review, { key: "b", metaKey: true });
    press("C");
    expect(list().getByRole("button", { name: /^Suggested/, pressed: true })).toBeTruthy();
    const row = list().getByRole("button", { name: /Rooms count/, expanded: true });
    expect(document.activeElement).toBe(row);
    fireEvent.click(row);
    expect(opened()).toEqual([]);
    press("C");
    expect(opened()).toEqual(["1 · Rooms count6 min"]);
    expect(document.activeElement?.textContent).toContain("Rooms count");
  });

  it("goes with ⇧C to the list's first row without chapters, and is a letter in the filter", async () => {
    await open(null);
    press("C");
    expect(document.activeElement?.closest("li")).toBe(list().getAllByRole("listitem")[0]);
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
    // From the diffs the focus stays there; from the list it goes along.
    expect(document.activeElement?.closest("nav")).toBeNull();
    press("C", "[", "[");
    expect(document.activeElement?.textContent).toContain("Harvests book");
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
    fireEvent.change(list().getByRole("searchbox"), { target: { value: "s" } });
    press("C");
    expect(document.activeElement?.textContent).toContain("Harvests book");
  });

  it("leaves the focus in the list alone when ]] opens nothing", async () => {
    await open();
    folders();
    const row = list().getByText("RoomList.cs").closest("button") as HTMLElement;
    row.focus();
    press("]", "]");
    expect(document.activeElement).toBe(row);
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
