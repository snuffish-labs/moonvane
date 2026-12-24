// @vitest-environment jsdom

import type { FileDiff } from "@moonvane/core";
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { rowsOf } from "../../../src/renderer/review/tree.js";
import { rowOf, scrollFor } from "../../../src/renderer/review/tree-mark.js";
import { open, pull, readTo, row, rows } from "./open-review.js";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const file = (path: string): FileDiff => ({
  ...{ path, status: "modified", binary: false, added: 1, removed: 0, blob: null, hunks: [] },
});
const chapter = (title: string, ...paths: string[]) => ({ title, minutes: 1, paths });

describe("rowOf", () => {
  const files = ["src/a.ts", "src/deep/er/b.ts", "src/c.ts", "package-lock.json"].map(file);
  const names = (turned: string[], at: number | null, chapters: ReturnType<typeof chapter>[] | null, path: string) => {
    const rows = rowsOf(files, chapters, { turned: new Set(turned), at });
    return rows[rowOf(rows, path)]?.id;
  };

  it("is the file's own row, or the outermost folded one that holds it", () => {
    expect(names([], 0, null, "src/deep/er/b.ts")).toBe("src/deep/er/b.ts");
    expect(names(["src/deep/er/"], 0, null, "src/deep/er/b.ts")).toBe("src/deep/er/");
    expect(names(["src/", "src/deep/er/"], 0, null, "src/deep/er/b.ts")).toBe("src/");
    expect(names([], 0, null, "package-lock.json")).toBe("generated files");
    expect(names([], 0, null, "src/gone.ts")).toBeUndefined();
  });

  it("is the folded chapter, not a folder of the same path in another one", () => {
    const chapters = [chapter("One", "src/a.ts"), chapter("Two", "src/c.ts")];
    expect(names(["chapter 0: src/"], 0, chapters, "src/c.ts")).toBe("chapter 1");
    expect(names(["chapter 0: src/"], 0, chapters, "src/a.ts")).toBe("chapter 0: src/");
  });
});

describe("scrollFor", () => {
  // Rows of 20 under 4 of room: row 5 is at 104.
  const to = (scrolled: number, tall: number, held: boolean) =>
    scrollFor({ scrolled, tall }, { top: 104, height: 20, held }, 4);

  it("stays while the row shows, which a held one doesn't behind the line over the list", () => {
    expect([to(100, 200, false), to(100, 200, true)]).toEqual([null, 64]);
    expect([to(84, 200, true), to(0, 124, true)]).toEqual([null, null]);
  });

  it("shows one more row past it, whole and right under the line when it's held", () => {
    expect([to(300, 200, false), to(300, 200, true)]).toEqual([80, 64]);
    expect([to(0, 100, false), to(0, 100, true)]).toEqual([48, 48]);
  });

  it("shows the row itself in a list with no room for more", () => {
    for (const from of [0, 300]) {
      const at = to(from, 45, true) ?? from;
      // Between the line and the list's bottom.
      expect(104 - at).toBeGreaterThanOrEqual(20);
      expect(124 - at).toBeLessThanOrEqual(45);
    }
  });
});

/** The button in the row that shows `text` at its start. */
const button = (text: string) => row(text).querySelector("button") as HTMLElement;
/** What the list says is current, and that nothing else is. */
const current = () => {
  const [at, ...more] = rows().filter((r) => r.hasAttribute("aria-current"));
  expect(more).toEqual([]);
  expect(at?.hasAttribute("data-here")).toBe(true);
  return at?.querySelector(".kd-cut-name, .kd-tree-name")?.textContent;
};

describe("the mark on the file in view", () => {
  it.each(["session", "pull"] as const)("follows the diffs' scroll and a click in a %s's review", async (kind) => {
    await open(kind);
    const first = kind === "session" ? "CHANGELOG.md" : "Clock.cs";
    expect(current()).toBe(first);
    readTo("CoolRoom.cs");
    expect(current()).toBe("CoolRoom.cs");
    readTo(first);
    expect(current()).toBe(first);
    fireEvent.click(button("Harvest.cs"));
    expect(current()).toBe("Harvest.cs");
  });

  it.each(["session", "pull"] as const)(
    "is on the folded folder that holds the file in a %s's review",
    async (kind) => {
      await open(kind);
      readTo("CoolRoom.cs");
      fireEvent.click(button("Rooms"));
      expect(current()).toBe("Rooms");
      fireEvent.click(button("Orchard.Domain"));
      expect(current()).toBe("Orchard.Domain");
      // Reading on doesn't open what you folded.
      readTo("RoomFullException.cs");
      expect(current()).toBe("Orchard.Domain");
      fireEvent.click(button("Orchard.Domain"));
      fireEvent.click(button("Rooms"));
      expect(current()).toBe("RoomFullException.cs");
    },
  );

  it("starts at the first file again when the diffs are drawn anew", async () => {
    await open("pull");
    readTo("CoolRoom.cs");
    fireEvent.click(screen.getByRole("tab", { name: /^Overview/ }));
    fireEvent.click(screen.getByRole("tab", { name: /^Files/ }));
    expect(current()).toBe("Clock.cs");
  });
});

describe("the open chapter", () => {
  const [ONE, TWO, THREE] = ["1 · Rooms know their space", "2 · Harvests book a room", "3 · The room screens"];
  const opened = () => [ONE, TWO, THREE].map((title) => row(title).getAttribute("aria-expanded"));
  const press = (title: string) => fireEvent.click(button(title));

  it("is the one of the file in view", async () => {
    await open("pull");
    expect(opened()).toEqual(["true", "false", "false"]);
    readTo("HarvestMapper.cs");
    expect(opened()).toEqual(["false", "true", "false"]);
    expect(current()).toBe("HarvestMapper.cs");
  });

  it("stays folded, or the one you opened to look in, until the diffs move to another file", async () => {
    await open("pull");
    readTo("HarvestMapper.cs");
    press(TWO);
    readTo("HarvestMapper.cs");
    expect(opened()).toEqual(["false", "false", "false"]);
    expect(current()).toContain("Harvests book a room");
    press(THREE);
    readTo("HarvestMapper.cs");
    expect(opened()).toEqual(["false", "false", "true"]);
    expect(current()).toContain("Harvests book a room");
    readTo("ListHarvestsEndpoint.cs");
    expect(opened()).toEqual(["false", "true", "false"]);
  });

  it("is the one you picked in the Chapters lens when you come back from it", async () => {
    await open("pull");
    readTo("HarvestMapper.cs");
    fireEvent.click(screen.getByRole("button", { name: /^Chapters/ }));
    const lens = within(screen.getByRole("navigation", { name: "Chapters" }));
    expect(lens.getByRole("button", { name: /Harvests book a room/ }).getAttribute("aria-current")).toBe("true");
    fireEvent.click(lens.getByRole("button", { name: /The room screens/ }));
    fireEvent.click(screen.getByRole("button", { name: "Files" }));
    expect(opened()).toEqual(["false", "false", "true"]);
    readTo("HarvestMapper.cs");
    expect(opened()).toEqual(["false", "true", "false"]);
  });

  it("stays open while a generated file is in view, though a chapter names it", async () => {
    await open("pull", { generated: "The room screens" });
    readTo("HarvestMapper.cs");
    readTo("package-lock.json");
    expect(current()).toMatch(/^Generated/);
    expect(opened()).toEqual(["false", "true", "false"]);
  });

  it("stays folded when Claude's read goes and is back with the same file in view", async () => {
    const again = await open("pull");
    readTo("HarvestMapper.cs");
    press(TWO);
    again(null);
    again(pull?.firstRead ?? null);
    expect(opened()).toEqual(["false", "false", "false"]);
  });

  it("is the file's in a new read that puts it in another chapter", async () => {
    const again = await open("pull");
    readTo("HarvestMapper.cs");
    const moved = structuredClone(pull?.firstRead ?? null);
    const chapters = moved?.state === "read" ? moved.read.chapters : null;
    chapters?.[2]?.paths.push(...(chapters[1]?.paths.splice(0) ?? []));
    again(null);
    again(moved);
    expect(row(THREE).getAttribute("aria-expanded")).toBe("true");
    expect(current()).toBe("HarvestMapper.cs");
  });

  it("gives the review the focus of a row that goes as its chapter folds", async () => {
    await open("pull");
    row("Clock.cs").focus();
    readTo("HarvestMapper.cs");
    expect(document.activeElement).toBe(screen.getByRole("region", { name: "Review !2104" }));
  });
});
