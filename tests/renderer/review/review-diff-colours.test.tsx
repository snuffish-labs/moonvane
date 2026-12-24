// @vitest-environment jsdom

import type { FileDiff } from "@moonvane/core";
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import "../../helpers/setup-ui-sdk.js";
import { FileDiffView } from "../../../src/renderer/review/FileDiffView.js";
import { colourLines, oldFileOf, useColours } from "../../../src/renderer/review/highlight.js";

afterEach(cleanup);

// The comment opens above the hunk: only the whole file says line 4 is inside it.
const NOW = [
  "class A",
  "{",
  "    /*",
  "     * try again later,",
  "     * return to the start.",
  "     */",
  "    int x = 1;",
  "}",
];
const file: FileDiff = {
  path: "src/A.cs",
  status: "modified",
  binary: false,
  added: 1,
  removed: 1,
  blob: "b",
  hunks: [
    {
      oldStart: 5,
      oldLines: 3,
      newStart: 5,
      newLines: 3,
      section: "",
      lines: [
        { kind: "del", text: "     * return to the top.", old: 5 },
        { kind: "add", text: "     * return to the start.", new: 5 },
        { kind: "context", text: "     */", old: 6, new: 6 },
        { kind: "context", text: "    int x = 1;", old: 7, new: 7 },
      ],
    },
  ],
};

const kinds = (row: Element | null | undefined) =>
  [...(row?.querySelectorAll(".kd-code") ?? [])].map((c) => `${c.getAttribute("data-kind")}:${c.textContent?.trim()}`);
// Waits for the colouring itself, which a busy CPU slows, so `waitFor` only has to wait for React to paint it.
const coloured = (lang: string, ...sides: string[][]) =>
  Promise.all(sides.map((lines) => colourLines(lines.join("\n"), lang)));
const hunkSide = (drop: "add" | "del") => file.hunks[0]?.lines.filter((l) => l.kind !== drop).map((l) => l.text) ?? [];
const rowOf = (text: string) =>
  screen.getByText((_, el) => el?.classList.contains("kd-diff-code") === true && el.textContent === text);

it("colours a diff from the whole file once it is read, so a comment opened above the hunk stays a comment", async () => {
  render(<FileDiffView file={file} folded={false} lines={() => Promise.resolve(NOW)} split={false} />);
  // From the hunk alone, `return` reads as a keyword.
  await coloured("csharp", hunkSide("add"), hunkSide("del"));
  await waitFor(() => expect(kinds(rowOf("     * return to the start."))).toContain("keyword:return"));
  fireEvent.click(screen.getByRole("button", { name: "Show 4 unchanged lines" }));
  await coloured("csharp", oldFileOf(NOW, file), NOW);
  // The changed word is marked, so the comment comes in pieces; every piece is comment.
  const roles = (text: string) => new Set(kinds(rowOf(text)).map((k) => k.split(":")[0]));
  await waitFor(() => expect(roles("     * return to the start.")).toEqual(new Set(["comment"])));
  expect(roles("     * return to the top.")).toEqual(new Set(["comment"]));
  expect(rowOf("     * return to the start.").querySelector("mark")?.textContent).toBe("start");
  expect(kinds(rowOf("    int x = 1;"))).toContain("keyword:int");
});

it("shows a file it has no grammar for as plain text", () => {
  render(
    <FileDiffView
      file={{ ...file, path: "notes.txt" }}
      folded={false}
      lines={() => Promise.resolve(NOW)}
      split={false}
    />,
  );
  expect(document.querySelectorAll(".kd-code")).toHaveLength(0);
  expect(rowOf("    int x = 1;")).toBeTruthy();
});

it("discards stale highlight results when switching files rapidly", async () => {
  const fileB: FileDiff = {
    path: "src/b.ts",
    status: "modified",
    binary: false,
    added: 1,
    removed: 0,
    blob: "b2",
    hunks: [
      {
        oldStart: 1,
        oldLines: 1,
        newStart: 1,
        newLines: 1,
        section: "",
        lines: [{ kind: "add", text: "const answer = 99;", new: 1 }],
      },
    ],
  };
  const { result, rerender } = renderHook(
    ({ f, whole }: { f: FileDiff; whole: readonly string[] | null }) => useColours(f, whole),
    { initialProps: { f: file, whole: NOW as readonly string[] | null } },
  );
  rerender({ f: fileB, whole: ["const answer = 99;"] });
  await coloured("typescript", [], ["const answer = 99;"]);
  await waitFor(() => {
    const tokens = result.current.tokensOf({ kind: "add", text: "const answer = 99;", new: 1 });
    expect(tokens.some((t) => t.role === "number" && t.text === "99")).toBe(true);
  });
  expect(result.current.error).toBeNull();
});
