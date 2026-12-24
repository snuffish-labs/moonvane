// @vitest-environment jsdom

import type { FileDiff } from "@moonvane/core";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clickInLine, cursorLine, focusedFile, selectLines } from "../../helpers/code-lines.js";
import "../../helpers/setup-ui-sdk.js";
import { Diffs, useDiffs } from "../../../src/renderer/review/Diffs.js";
import { isViewed } from "../../../src/renderer/review/viewed.js";

afterEach(() => {
  cleanup();
  window.getSelection()?.removeAllRanges();
});

const file = (path: string): FileDiff => ({
  path,
  status: "added",
  binary: false,
  added: 2,
  removed: 0,
  blob: path,
  hunks: [
    {
      oldStart: 0,
      oldLines: 0,
      newStart: 1,
      newLines: 2,
      section: "",
      lines: [
        { kind: "add", text: `first of ${path}`, new: 1 },
        { kind: "add", text: `second of ${path}`, new: 2 },
      ],
    },
  ],
});
/** Changed at line 9 alone, so the lines before it are in a gap, and with a line it lost there. */
const gapped: FileDiff = {
  ...file("c.txt"),
  status: "modified",
  added: 1,
  removed: 1,
  hunks: [
    {
      oldStart: 9,
      oldLines: 1,
      newStart: 9,
      newLines: 1,
      section: "",
      lines: [
        { kind: "del", text: "was", old: 9 },
        { kind: "add", text: "is", new: 9 },
      ],
    },
  ],
};
const FILES = [file("a.txt"), file("b.txt")];

const onWrite = vi.fn();
beforeEach(() => onWrite.mockClear());

let diffs: ReturnType<typeof useDiffs>;

/** The two files' diffs with no review around them; `diffs` is what a review can ask of them. */
function Pane({ files, seen }: { files: FileDiff[]; seen: Map<string, string> }) {
  diffs = useDiffs(files, seen);
  return (
    <Diffs
      of={diffs}
      acts={{
        onToggle: () => undefined,
        onWrite,
        onAdd: () => undefined,
        onDiscard: () => undefined,
        lines: () => Promise.resolve(Array.from({ length: 9 }, (_, i) => `line ${i + 1}`)),
      }}
      writing={null}
      notes={[]}
      file={(f) => ({ folded: isViewed(seen, f), drafts: [], split: false })}
    />
  );
}

/** Draws them with the files at `viewed` marked so, which folds them. */
const draw = (viewed: string[] = [], files = FILES) =>
  render(<Pane files={files} seen={new Map(viewed.map((path) => [path, path]))} />);

const article = (path: string) => screen.getByRole("article", { name: path });

describe("a review's diffs", () => {
  it("go to a file's top with the focus in it, and say when it isn't among them", () => {
    draw(["a.txt"]);
    expect(diffs.go({ path: "b.txt", line: null })).toBe(true);
    expect(cursorLine()).toBe("b.txt 1");
    // Folded, it has no line for the cursor, so the file itself has the focus.
    expect(diffs.go({ path: "a.txt", line: null })).toBe(true);
    expect(document.activeElement).toBe(article("a.txt"));
    expect(diffs.go({ path: "c.txt", line: null })).toBe(false);
    expect(document.activeElement).toBe(article("a.txt"));
  });

  it("go to a line, now or one the file lost, and to a folded file whole", () => {
    draw(["a.txt"], [...FILES, gapped]);
    diffs.go({ path: "b.txt", line: 2 });
    expect(cursorLine()).toBe("b.txt 2");
    diffs.go({ path: "c.txt", line: 9, removed: true });
    expect(cursorLine()).toBe("c.txt old 9");
    expect(diffs.go({ path: "a.txt", line: 2 })).toBe(true);
    expect(document.activeElement).toBe(article("a.txt"));
  });

  it("open the gap that hides a line and go to it, unless the focus has moved on or stays where it is", async () => {
    draw([], [...FILES, gapped]);
    diffs.go({ path: "c.txt", line: 4 });
    expect(document.activeElement).toBe(article("c.txt"));
    await waitFor(() => expect(cursorLine()).toBe("c.txt 4"));

    cleanup();
    draw([], [...FILES, gapped]);
    diffs.go({ path: "c.txt", line: 4 });
    diffs.go({ path: "a.txt", line: null });
    await within(article("c.txt")).findByText("line 4");
    expect(cursorLine()).toBe("a.txt 1");

    cleanup();
    draw([], [...FILES, gapped]);
    diffs.go({ path: "c.txt", line: 4 }, true);
    await within(article("c.txt")).findByText("line 4");
    expect(document.activeElement).toBe(document.body);
  });

  it("move from file to file, and past the last one only when they go round", () => {
    draw();
    diffs.move("file", 1, false);
    expect(focusedFile()).toBe("a.txt");
    diffs.move("file", 1, false);
    expect(focusedFile()).toBe("b.txt");
    diffs.move("file", 1, false);
    expect(focusedFile()).toBe("b.txt");
    diffs.move("file", 1, true);
    expect(focusedFile()).toBe("a.txt");
  });

  it("say which file V marks: the one it is pressed in, else the first not viewed", () => {
    draw(["a.txt"]);
    expect(diffs.fileForV(article("a.txt"))?.path).toBe("a.txt");
    expect(diffs.fileForV(document.body)?.path).toBe("b.txt");
    cleanup();
    draw(["a.txt", "b.txt"]);
    expect(diffs.fileForV(document.body)).toBeUndefined();
  });

  it("offer a comment on the lines selected", () => {
    // jsdom lays nothing out, and the button stands where the selection does.
    Range.prototype.getClientRects = () => [new DOMRect(0, 0, 1, 0)] as unknown as DOMRectList;
    draw();
    selectLines(1, 2, { within: article("b.txt") });
    fireEvent.mouseUp(document);
    fireEvent.click(screen.getByRole("button", { name: /^Comment/ }));
    expect(onWrite).toHaveBeenCalledWith({ path: "b.txt", line: 1, end: 2, removed: false });
  });

  it("take the focus back on the line the cursor was on, or whole when it was on none", () => {
    draw();
    const pane = screen.getByRole("region", { name: "Diffs" });
    diffs.refocus();
    expect(document.activeElement).toBe(pane);
    clickInLine(2, { within: article("b.txt") });
    fireEvent(document, new Event("selectionchange"));
    (document.activeElement as HTMLElement).blur();
    diffs.refocus();
    expect(cursorLine()).toBe("b.txt 2");
  });
});
