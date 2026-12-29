// @vitest-environment jsdom
import type { FileDiff, Hunk } from "@moonvane/core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { carryColours, type Editing, editHunk, linesToEdit } from "../../../src/renderer/review/edit-lines.js";
import { ReviewView } from "../../../src/renderer/review/ReviewView.js";
import type { SessionDiff } from "../../../src/shared/ipc.js";
import { bindKeys } from "../../helpers/bind-keys.js";
import { clickInLine, codeLine, cursorLine, selectLines } from "../../helpers/code-lines.js";
import "../../helpers/setup-ui-sdk.js";

type Line = Hunk["lines"][number];
const hunk = (lines: Line[]): Hunk => ({
  ...{ oldStart: 3, oldLines: 4, newStart: 3, newLines: 5, section: "" },
  lines,
});
const file = (more: Partial<SessionDiff> = {}): SessionDiff => ({
  ...{ path: "src/a.txt", status: "modified", binary: false, added: 2, removed: 1, blob: "b1" },
  hunks: [
    hunk([
      { kind: "context", text: "three", old: 3, new: 3 },
      { kind: "del", text: "was", old: 4 },
      { kind: "add", text: "four", new: 4 },
      { kind: "add", text: "five", new: 5 },
      { kind: "context", text: "six", old: 5, new: 6 },
      { kind: "context", text: "seven", old: 6, new: 7 },
    ]),
  ],
  ...more,
});
const whole = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const at = (line: number, end?: number): Editing => ({
  ...{ path: "src/a.txt", line, removed: false, caret: { line, column: 0 } },
  ...(end !== undefined && { end }),
});

describe("linesToEdit", () => {
  const from = (line: number, run = true, f: FileDiff = file()) =>
    linesToEdit(f, { path: f.path, line, removed: false }, 2, run);

  it("takes the added lines the cursor is in, or the one unchanged line", () => {
    expect(from(5)).toMatchObject({ line: 4, end: 5, caret: { line: 5, column: 2 } });
    expect(from(6)).toEqual({ path: "src/a.txt", line: 6, removed: false, caret: { line: 6, column: 2 } });
  });

  it("takes only the lines you selected", () => {
    expect(from(5, false)).toEqual({ path: "src/a.txt", line: 5, removed: false, caret: { line: 5, column: 2 } });
  });

  it("has nothing to change on a removed line, in a deleted file or in a picture", () => {
    expect(linesToEdit(file(), { path: "src/a.txt", line: 4, removed: true }, 0, true)).toBeNull();
    expect(from(4, true, file({ status: "deleted" }))).toBeNull();
    expect(from(4, true, file({ binary: true }))).toBeNull();
  });
});

describe("editHunk", () => {
  it("has three lines on each side of what you changed, as far as the file goes", () => {
    const { lines, ...where } = editHunk(whole, at(4, 5), "4\n5\nand more");
    expect(where).toEqual({ oldStart: 1, oldLines: 8, newStart: 1, newLines: 9, section: "" });
    expect(lines.map((l) => `${l.kind} ${l.text}`)).toEqual([
      ...["context one", "context two", "context three", "del four", "del five"],
      ...["add 4", "add 5", "add and more", "context six", "context seven", "context eight"],
    ]);
  });

  it("takes the lines away when nothing is left of them", () => {
    expect(editHunk(whole, at(4), "").lines.filter((l) => l.kind === "add")).toEqual([]);
  });

  it("ends the lines as the file's end, also a last line that ends otherwise", () => {
    const added = (h: Hunk) => h.lines.flatMap((l) => (l.kind === "add" ? [l.text] : []));
    expect(added(editHunk(["a\r", "b\r"], at(1), "A\nand more"))).toEqual(["A\r", "and more\r"]);
    expect(added(editHunk(["a\r", "b"], at(2), "B\nand more"))).toEqual(["B\r", "and more"]);
  });
});

describe("carryColours", () => {
  it("keeps the colours around what you type, which goes on in the colour before it", () => {
    const string = (text: string) => ({ text, role: "string" as const });
    const end = [{ text: "end", role: "keyword" as const }];
    const was = { text: 'a = "b"\nend', lines: [[{ text: "a = " }, string('"b"')], end] };
    expect(carryColours(was, 'a = "bcd"\nend')).toEqual([
      [{ text: "a = " }, string('"b'), string("cd"), string('"')],
      end,
    ]);
    expect(carryColours(was, 'a = "b"\n\nend')).toEqual([was.lines[0], [], end]);
  });
});

describe("changing lines in a session's review", () => {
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

  async function open(first: SessionDiff = file()) {
    let now = first;
    const edit = vi.fn(async (_session: string, _path: string, _hunk: Hunk) => undefined);
    const send = vi.fn();
    const diff = vi.fn(async () => [now]);
    const refused = () => Promise.reject(new Error("Not part of this test"));
    render(
      <ReviewView
        {...{ sessionId: "1", link: "kept", diff, edit, send, revert: refused, open: refused }}
        newer={() => Promise.resolve(0)}
        reviewed={() => Promise.resolve()}
        lines={() => Promise.resolve(whole)}
        onChat={() => undefined}
      />,
    );
    await screen.findByRole("article", { name: "src/a.txt" });
    return { edit, send, diff, becomes: (f: SessionDiff) => (now = f) };
  }
  const press = (key: string, more = {}) =>
    fireEvent.keyDown(document.activeElement ?? document.body, { key, ...more });
  const box = () => screen.queryByRole("region", { name: /^Change/ });
  const written = () => box()?.querySelector("textarea") as HTMLTextAreaElement;
  const save = () => within(box() as HTMLElement).getByRole<HTMLButtonElement>("button", { name: /^Save/ });
  const type = (value: string) => fireEvent.change(written(), { target: { value } });

  it("opens on the added lines the cursor is in with E, and saves them with ⌘↵, without sending the review", async () => {
    const { edit, send, becomes } = await open();
    clickInLine(5);
    press("e");
    expect(written().value).toBe("four\nfive");
    expect(document.activeElement).toBe(written());
    expect(written().selectionStart).toBe("four\n".length);
    expect(codeLine(4)).toBeNull();
    expect(codeLine(6)).not.toBeNull();
    expect(box()?.textContent).toContain("Lines 4 to 5 of a.txt");
    type("FOUR\nfive");
    await waitFor(() => expect(save().disabled).toBe(false));
    written().setSelectionRange(6, 6);
    becomes(file({ blob: "b2" }));
    press("Enter", { metaKey: true });
    await waitFor(() => expect(box()).toBeNull());
    expect(edit).toHaveBeenCalledWith("1", "src/a.txt", editHunk(whole, at(4, 5), "FOUR\nfive"));
    expect(send).not.toHaveBeenCalled();
    expect(cursorLine()).toBe("src/a.txt 5");
  });

  it("opens on the key it is changed to alone", async () => {
    bindKeys({ "review.edit": "F6" });
    await open();
    clickInLine(5);
    press("e");
    expect(box()).toBeNull();
    press("F6");
    expect(box()).not.toBeNull();
  });

  it("opens on the lines selected alone", async () => {
    await open();
    selectLines(5, 6);
    press("e");
    expect(written().value).toBe("five\nsix");
  });

  it("opens from a line's menu", async () => {
    await open();
    fireEvent.contextMenu(codeLine(6)?.querySelector(".kd-diff-code") as Element);
    fireEvent.click(await screen.findByRole("menuitem", { name: /^Change this line/ }));
    expect(written().value).toBe("six");
  });

  it("lets go with Esc, and the cursor is where it was", async () => {
    const { edit } = await open();
    clickInLine(5);
    press("e");
    type("gone");
    press("Escape");
    expect(box()).toBeNull();
    expect(edit).not.toHaveBeenCalled();
    expect(cursorLine()).toBe("src/a.txt 5");
  });

  it("says why it wasn't saved, and keeps your words", async () => {
    const { edit } = await open();
    edit.mockRejectedValue(new Error("That change no longer matches src/a.txt, so it wasn't saved"));
    clickInLine(6);
    press("e");
    type("mine");
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    expect((await screen.findByRole("alert")).textContent).toContain("so it wasn't saved");
    expect(written().value).toBe("mine");
    expect(save().disabled).toBe(false);
  });

  it("reads the file again as you leave a field it refused", async () => {
    const { edit, diff } = await open();
    edit.mockRejectedValue(new Error("no"));
    clickInLine(6);
    press("e");
    press("Escape");
    expect(diff).toHaveBeenCalledTimes(1);
    press("e");
    type("mine");
    await waitFor(() => expect(save().disabled).toBe(false));
    fireEvent.click(save());
    await screen.findByRole("alert");
    expect(diff).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(written(), { key: "Escape" });
    await waitFor(() => expect(diff).toHaveBeenCalledTimes(2));
  });

  it("goes back to words you haven't saved rather than drop them for a review, a scope, a revert or a comment", async () => {
    const { send } = await open();
    clickInLine(5);
    press("e");
    type("mine");
    fireEvent.click(screen.getByRole("button", { name: /^Approve/ }));
    fireEvent.click(screen.getByRole("button", { name: "Whole session" }));
    fireEvent.click(screen.getByRole("button", { name: "Revert hunk" }));
    fireEvent.click(screen.getByRole("button", { name: "Revert" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Save or cancel your change first.");
    clickInLine(6);
    press("c");
    expect(send).not.toHaveBeenCalled();
    expect(written().value).toBe("mine");
    expect(document.activeElement).toBe(written());
  });

  it("has nothing to change in a file others changed", async () => {
    await open(file({ editors: { self: false, others: ["Another session"] } }));
    clickInLine(5);
    press("e");
    expect(box()).toBeNull();
  });
});
