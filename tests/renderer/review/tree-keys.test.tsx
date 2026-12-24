// @vitest-environment jsdom

import type { FileDiff } from "@moonvane/core";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { rowsOf } from "../../../src/renderer/review/tree.js";
import { placesOf } from "../../../src/renderer/review/tree-keys.js";
import { list, open, pane, readTo, row, rows, tree } from "./open-review.js";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const file = (path: string): FileDiff => ({
  ...{ path, status: "modified", binary: false, added: 1, removed: 0, blob: null, hunks: [] },
});

it("counts a row's place among those in the same folder, not across two folders", () => {
  const rows = rowsOf(["a/one.ts", "a/two.ts", "b/three.ts", "four.ts"].map(file), null, { turned: new Set(), at: 0 });
  expect(rows.map((r, i) => [r.id, r.depth, ...Object.values(placesOf(rows)[i] ?? {})])).toEqual([
    ["a/", 0, 1, 3],
    ["a/one.ts", 1, 1, 2],
    ["a/two.ts", 1, 2, 2],
    ["b/", 0, 2, 3],
    ["b/three.ts", 1, 1, 1],
    ["four.ts", 0, 3, 3],
  ]);
});

const at = () => document.activeElement?.textContent;
/** What the row with the focus says of what is viewed: ticked or not, and how many. */
const seen = () => ["aria-checked", "aria-description"].map((a) => document.activeElement?.getAttribute(a));
const focus = (el: HTMLElement) => act(() => el.focus());
/** Presses keys where the focus is, as a keyboard does. */
const press = (...keys: string[]) => {
  for (const key of keys) fireEvent.keyDown(document.activeElement as Element, { key });
};
const DOMAIN = "server/src/Orchard.Domain";
const both = ["session", "pull"] as const;

describe("the arrow keys in a file list", () => {
  it.each(both)("are one tab stop in a %s's review: the marked row, then the one the keys are on", async (kind) => {
    await open(kind);
    readTo("CoolRoom.cs");
    const stops = () => [...tree().querySelectorAll<HTMLElement>("*")].filter((el) => el.tabIndex >= 0);
    expect(stops()).toEqual([row("CoolRoom.cs")]);
    focus(row("CoolRoom.cs"));
    press("ArrowDown", "ArrowDown");
    expect(stops()).toEqual([document.activeElement]);
    expect(at()).not.toContain("CoolRoom.cs");
    focus(pane());
    expect(stops()).toEqual([row("CoolRoom.cs")]);
  });

  it.each(both)("move without the diffs, and stop at the ends, in a %s's review", async (kind) => {
    await open(kind);
    readTo("CoolRoom.cs");
    const read = pane().scrollTop;
    focus(row("CoolRoom.cs"));
    press("Home");
    expect(document.activeElement).toBe(rows()[0]);
    press("ArrowUp");
    expect(document.activeElement).toBe(rows()[0]);
    press("ArrowDown");
    expect(document.activeElement).toBe(rows()[1]);
    press("End");
    expect(document.activeElement).toBe(rows().at(-1));
    press("ArrowDown");
    expect(document.activeElement).toBe(rows().at(-1));
    expect(pane().scrollTop).toBe(read);
    expect(row("CoolRoom.cs").getAttribute("aria-current")).toBe("true");
  });

  it.each(both)("fold, open and go in and out of a folder in a %s's review", async (kind) => {
    await open(kind);
    readTo("CoolRoom.cs");
    focus(row("CoolRoom.cs"));
    press("ArrowRight");
    expect(at()).toContain("CoolRoom.cs");
    press("ArrowLeft");
    const folder = document.activeElement as HTMLElement;
    expect(at()).toBe("Rooms");
    const open_ = () => folder.getAttribute("aria-expanded");
    press("ArrowLeft");
    expect([open_(), document.activeElement]).toEqual(["false", folder]);
    press("ArrowRight");
    expect([open_(), document.activeElement]).toEqual(["true", folder]);
    press("Enter");
    expect(open_()).toBe("false");
    press("Enter");
    expect(open_()).toBe("true");
    press("ArrowRight");
    expect(document.activeElement).toBe(rows()[rows().indexOf(folder) + 1]);
    expect(document.activeElement?.getAttribute("aria-level")).toBe(
      String(Number(folder.getAttribute("aria-level")) + 1),
    );
  });

  it.each(both)("go to the file in the diffs with ↵ in a %s's review", async (kind) => {
    await open(kind);
    focus(row("Harvest.cs"));
    press("Enter");
    const article = screen.getByRole("article", { name: `${DOMAIN}/Harvest/Harvest.cs` });
    expect(article.contains(document.activeElement)).toBe(true);
    expect(row("Harvest.cs").getAttribute("aria-current")).toBe("true");
  });

  it.each(both)("mark the file or the folder with V in a %s's review, and take it back", async (kind) => {
    await open(kind);
    readTo("CoolRoom.cs");
    focus(row("CoolRoom.cs"));
    press("v");
    expect(at()).toContain("CoolRoom.cs");
    expect(seen()).toEqual(["true", expect.stringContaining(`Viewed. ${DOMAIN}/Rooms/CoolRoom.cs`)]);
    press("ArrowLeft");
    expect(seen()).toEqual(["mixed", "1 of 3 viewed"]);
    press("V");
    expect(seen()).toEqual(["true", "3 of 3 viewed"]);
    press("v");
    expect(seen()).toEqual(["false", "0 of 3 viewed"]);
    expect(row("CoolRoom.cs").getAttribute("aria-checked")).toBe("false");
    // The generated files aren't counted, and V there marks no other file either.
    press("End", "v");
    expect(at()).toMatch(/^Generated/);
    expect(rows().filter((r) => !["false", null].includes(r.getAttribute("aria-checked")))).toEqual([]);
  });

  it("mark a chapter with V and open one with ↵", async () => {
    await open("pull");
    focus(row("2 · "));
    press("v");
    expect(seen()).toEqual(["true", expect.stringMatching(/^(\d+) of \1 viewed$/)]);
    press("Enter");
    expect([row("1 · "), row("2 · ")].map((r) => r.getAttribute("aria-expanded"))).toEqual(["false", "true"]);
    expect(document.activeElement).toBe(row("2 · "));
  });

  it("keep the focus in the list as the file V marks goes out of it", async () => {
    await open("session");
    fireEvent.click(list().getByRole("button", { name: "Hide viewed" }));
    focus(row("CoolRoom.cs"));
    const place = rows().indexOf(document.activeElement as HTMLElement);
    press("v");
    expect(rows().filter((r) => r.textContent?.startsWith("CoolRoom.cs"))).toEqual([]);
    expect(document.activeElement).toBe(rows()[place]);
    press("ArrowDown");
    expect(document.activeElement).toBe(rows()[place + 1]);
  });

  it("mark one file, not one after the other, while V is held", async () => {
    await open("session");
    fireEvent.click(list().getByRole("button", { name: "Hide viewed" }));
    focus(row("RoomFullException.cs"));
    const before = rows().length;
    press("v");
    const next = document.activeElement as HTMLElement;
    fireEvent.keyDown(next, { key: "v", repeat: true });
    expect(document.activeElement).toBe(next);
    expect(rows()).toHaveLength(before - 1);
  });

  it("go on from the row you clicked, whose controls hand it the focus", async () => {
    await open("session");
    const harvest = row("Harvest.cs");
    focus(within(harvest).getByRole("checkbox"));
    expect(document.activeElement).toBe(harvest);
    focus(within(harvest).getByRole("button"));
    expect(document.activeElement).toBe(harvest);
    press("ArrowDown");
    expect(document.activeElement).toBe(rows()[rows().indexOf(harvest) + 1]);
  });

  it("open a file's menu from its row, whose own keys stay in the menu", async () => {
    await open("session");
    const harvest = row("Harvest.cs");
    focus(harvest);
    fireEvent.contextMenu(harvest);
    const menu = await screen.findByRole("menu");
    const [item] = within(menu).getAllByRole("menuitem");
    focus(item as HTMLElement);
    expect(document.activeElement).toBe(item);
    for (const key of ["ArrowUp", "Home", "v"]) fireEvent.keyDown(item as HTMLElement, { key });
    expect(menu.contains(document.activeElement)).toBe(true);
    expect(harvest.getAttribute("aria-checked")).toBe("false");
    fireEvent.keyDown(menu, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  });
});

describe("the review's own keys from the list", () => {
  it("go to the next file and hunk in a session's review", async () => {
    await open("session");
    const inDiffs = () => pane().contains(document.activeElement);
    for (const key of ["j", "k", "]", "["]) {
      focus(row("Harvest.cs"));
      press(key);
      expect(inDiffs(), key).toBe(true);
    }
  });

  it("leave ⌘↵, ⇧↵ and other keys with a modifier alone", async () => {
    await open("session");
    focus(row("Harvest.cs"));
    for (const mod of [{ metaKey: true }, { ctrlKey: true }, { altKey: true }, { shiftKey: true }])
      expect(fireEvent.keyDown(document.activeElement as Element, { key: "ArrowDown", ...mod })).toBe(true);
    expect(at()).toContain("Harvest.cs");
  });

  it("go to the next change and suggestion, and open the Chapters lens, in a pull request's", async () => {
    await open("pull");
    for (const keys of [["]", "c"], ["n"]]) {
      focus(rows()[1] as HTMLElement);
      press(...keys);
      expect(tree().contains(document.activeElement), keys.join("")).toBe(false);
    }
    focus(rows()[1] as HTMLElement);
    fireEvent.keyDown(document.activeElement as Element, { key: "C", shiftKey: true });
    expect(screen.getByRole("navigation", { name: "Chapters" })).toBeTruthy();
  });
});
