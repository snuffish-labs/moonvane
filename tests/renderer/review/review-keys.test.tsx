// @vitest-environment jsdom
import type { FileDiff } from "@moonvane/core";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CloudRow } from "../../../src/main/cloud/cloud-sessions.js";
import { CloudReview } from "../../../src/renderer/cloud/CloudReview.js";
import { Newer } from "../../../src/renderer/review/Newer.js";
import { ReviewView } from "../../../src/renderer/review/ReviewView.js";
import { keyText } from "../../../src/shared/key-map.js";
import { bindKeys } from "../../helpers/bind-keys.js";
import { commentOnLine, selectLines } from "../../helpers/code-lines.js";
import { NEW_KEYS, pressKey } from "../../helpers/press-key.js";
import "../../helpers/setup-ui-sdk.js";

const file = (path: string): FileDiff => ({
  ...{ path, status: "modified", binary: false, added: 2, removed: 0, blob: path },
  hunks: [
    {
      ...{ oldStart: 4, oldLines: 0, newStart: 4, newLines: 2, section: "" },
      lines: [
        { kind: "add", text: "one", new: 4 },
        { kind: "add", text: "two", new: 5 },
      ],
    },
  ],
});
const diff = () => Promise.resolve([file("a.ts"), file("b.ts")]);
const refused = () => Promise.reject(new Error("not part of this test"));
const session: CloudRow = {
  ...{ id: "cloud-csv", name: "CSV export", task: "Add a CSV export.", openedAt: 1, folder: "/work/shop" },
  ...{ repository: "acme/shop-web", branch: "claude/csv-export", from: "main" },
  pushed: { sha: "9a40c57", subject: "Test it", at: 2, ahead: null },
  ...{ pull: null, home: null, readAt: 3, failed: null, unread: null },
};

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Macintosh");
  // jsdom lays nothing out; the button beside a selection asks where it is.
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
});
afterEach(() => {
  cleanup();
  window.getSelection()?.removeAllRanges();
  vi.restoreAllMocks();
});

const kinds = ["session", "cloud"] as const;
const onChat = vi.fn();
async function open(kind: (typeof kinds)[number]) {
  render(
    kind === "session" ? (
      <ReviewView
        {...{ diff, lines: refused, revert: refused, open: refused, reviewed: refused, send: () => undefined }}
        newer={() => Promise.resolve(0)}
        {...{ sessionId: "1", link: "kept", onChat }}
      />
    ) : (
      <CloudReview session={session} diff={diff} lines={refused} onBack={() => undefined} />
    ),
  );
  await screen.findByRole("article", { name: "a.ts" });
  return screen.getByRole("region", { name: kind === "session" ? "Review changes" : "Review the branch" });
}
const nav = () => screen.queryByRole("navigation", { name: "Changed files" });
const filter = () => screen.queryByRole("searchbox", { name: "Filter files" });
const chipIn = (el: Element | null | undefined) => el?.querySelector(".kd-kbd")?.textContent;
/** What the foot says of the key on `chip`. */
const footOf = (review: Element, chip: string) =>
  [...review.querySelectorAll(".kd-keys-bar-hints > *")].find((hint) => chipIn(hint) === chip)?.textContent;

describe.each(NEW_KEYS)("a review's keys, changed to %s", (key) => {
  const chip = keyText(key, true);

  it("shows the newest once files have changed under a session's review", () => {
    bindKeys({ "review.newest": key });
    const onShow = vi.fn();
    render(<Newer since={{ at: 1, files: 2 }} first={undefined} onShow={onShow} refocus={() => undefined} />);
    expect(chipIn(screen.getByRole("button", { name: /^Show the newest/ }))).toBe(chip);
    pressKey("R");
    expect(onShow).not.toHaveBeenCalled();
    pressKey(key);
    expect(onShow).toHaveBeenCalledOnce();
  });

  it.each(kinds)("marks a file viewed, in the diffs and in the list: %s", async (kind) => {
    bindKeys({ "review.viewed": key });
    const review = await open(kind);
    pressKey("V", review);
    expect(screen.getByText("0 of 2 viewed")).toBeTruthy();
    pressKey(key, review);
    expect(screen.getByText("1 of 2 viewed")).toBeTruthy();
    const row = screen.getAllByRole("treeitem")[1] as HTMLElement;
    row.focus();
    pressKey("V");
    expect(screen.getByText("1 of 2 viewed")).toBeTruthy();
    pressKey(key);
    expect(screen.getByText("2 of 2 viewed")).toBeTruthy();
    expect(chipIn(screen.getByRole("article", { name: "a.ts" }).querySelector(".kd-review-viewed"))).toBe(chip);
    expect(footOf(review, chip)).toBe(`${chip}viewed`);
    fireEvent.contextMenu(row.querySelector("button") as Element);
    expect((await screen.findByRole("menuitem", { name: /^Mark not viewed/ })).textContent).toContain(chip);
  });

  it.each(kinds)("goes to the filter, and from a text field with its other key: %s", async (kind) => {
    bindKeys({ "review.filter": key });
    const review = await open(kind);
    pressKey("/", review);
    expect(document.activeElement).not.toBe(filter());
    pressKey(key, review);
    expect(document.activeElement).toBe(filter());
    expect(chipIn(filter()?.closest("label"))).toBe(chip);
    expect(footOf(review, chip)).toBe(`${chip}filter files`);
    cleanup();
    bindKeys({ "review.filterToo": "Mod+Shift+U" });
    const again = await open(kind);
    pressKey("Mod+P", again);
    expect(document.activeElement).not.toBe(filter());
    const box = again.appendChild(document.createElement("textarea"));
    box.focus();
    pressKey("Mod+Shift+U");
    expect(document.activeElement).toBe(filter());
  });

  it.each(kinds)("hides and shows the file list: %s", async (kind) => {
    bindKeys({ "review.tree": key });
    const review = await open(kind);
    pressKey("Mod+B", review);
    expect(nav()).not.toBeNull();
    pressKey(key, review);
    expect(nav()).toBeNull();
    pressKey(key, review);
    expect(nav()).not.toBeNull();
    expect(footOf(review, chip)).toBe(`${chip}file list`);
  });

  it.each(kinds)("wraps a file's lines: %s", async (kind) => {
    bindKeys({ "review.wrap": key });
    await open(kind);
    const article = screen.getByRole("article", { name: "a.ts" });
    const wrap = within(article).getByRole("button", { name: /^Wrap/ });
    const was = wrap.getAttribute("aria-pressed");
    expect(chipIn(wrap)).toBe(chip);
    pressKey("W", article);
    expect(wrap.getAttribute("aria-pressed")).toBe(was);
    pressKey(key, article);
    expect(wrap.getAttribute("aria-pressed")).not.toBe(was);
  });

  it("comments on the selection", async () => {
    bindKeys({ "review.comment": key });
    const review = await open("session");
    selectLines(4, 5);
    await act(async () => fireEvent(document, new Event("selectionchange")));
    pressKey("C");
    expect(screen.queryByRole("textbox", { name: /^Comment on/ })).toBeNull();
    expect(chipIn(review.querySelector(".kd-review-selection"))).toBe(chip);
    expect(footOf(review, chip)).toBe(`${chip}comment on the selection`);
    pressKey(key);
    expect(screen.getByRole("textbox", { name: "Comment on a.ts lines 4–5" })).toBeTruthy();
  });

  it("goes to the chat, wherever the focus is", async () => {
    onChat.mockClear();
    bindKeys({ "session.message": key });
    const review = await open("session");
    pressKey("Mod+L", document.body);
    expect(onChat).not.toHaveBeenCalled();
    pressKey(key, document.body);
    expect(onChat).toHaveBeenCalledOnce();
    expect(footOf(review, chip)).toBe(`${chip}chat`);
  });
});

it("fills a comment with a suggestion on the key it is changed to", async () => {
  bindKeys({ "review.suggest": "Mod+Shift+U" });
  await open("session");
  commentOnLine(4);
  const box = screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Comment on a.ts line 4" });
  expect(chipIn(screen.getByRole("button", { name: /^Suggestion/ }))).toBe("⇧⌘U");
  pressKey("Mod+G", box);
  expect(box.value).toBe("");
  pressKey("Mod+Shift+U", box);
  expect(box.value).toContain("```suggestion\none\n```");
});

it("types a changed key's letter in a text field", async () => {
  bindKeys({ "review.viewed": "K", "review.tree": "T", "review.filterToo": "P", "session.message": "L" });
  onChat.mockClear();
  await open("session");
  commentOnLine(4);
  const box = screen.getByRole("textbox", { name: "Comment on a.ts line 4" });
  for (const letter of ["K", "T", "P", "L"]) pressKey(letter, box);
  expect(screen.getByText("0 of 2 viewed")).toBeTruthy();
  expect(nav()).not.toBeNull();
  expect(document.activeElement).toBe(box);
  expect(onChat).not.toHaveBeenCalled();
});
