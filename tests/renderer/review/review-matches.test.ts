import type { DiffLine, FileDiff } from "@moonvane/core";
import { describe, expect, it } from "vitest";
import { matchesIn, matchFrom } from "../../../src/renderer/review/matches.js";

const file = (path: string, ...lines: DiffLine[]): FileDiff => ({
  path,
  status: "modified",
  binary: false,
  added: 0,
  removed: 0,
  blob: "b",
  hunks: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, section: "", lines }],
});
const add = (text: string, line = 1): DiffLine => ({ kind: "add", text, new: line });
const NONE = new Map();
const textOf = (text: string, query: string) =>
  matchesIn([file("a.cs", add(text))], NONE, query).map((m) => text.slice(m.from, m.to));

describe("matchesIn", () => {
  it("finds every match in reading order, on the side each line is on", () => {
    const files = [
      file(
        "room.cs",
        { kind: "context", text: "var room = rooms[0];", old: 4, new: 9 },
        { kind: "del", text: "book(room);", old: 5 },
        add("Book(Room);", 10),
      ),
      file("dock.cs", add("no match"), add("// the room", 2)),
    ];
    expect(matchesIn(files, NONE, "room")).toEqual([
      { path: "room.cs", line: 9, removed: false, from: 4, to: 8, nth: 0 },
      { path: "room.cs", line: 9, removed: false, from: 11, to: 15, nth: 0 },
      { path: "room.cs", line: 5, removed: true, from: 5, to: 9, nth: 1 },
      { path: "room.cs", line: 10, removed: false, from: 5, to: 9, nth: 2 },
      { path: "dock.cs", line: 2, removed: false, from: 7, to: 11, nth: 1 },
    ]);
  });

  it("takes what is typed as it stands, not as a pattern", () => {
    expect(textOf("rooms[0].Book(a.b) // a-b", "s[0].")).toEqual(["s[0]."]);
    expect(textOf("aXb a.b", "a.b")).toEqual(["a.b"]);
    expect(textOf("a-b \\d {1} ^$|", "a-b \\d {1} ^$|")).toEqual(["a-b \\d {1} ^$|"]);
  });

  it("keeps its columns after a letter that is longer in lower case", () => {
    expect(textOf("İİ Room", "room")).toEqual(["Room"]);
  });

  it("finds nothing for an empty query", () => {
    expect(matchesIn([file("a.cs", add("room"))], NONE, "")).toEqual([]);
  });
});

describe("matchFrom", () => {
  const files = [
    file("a.cs", add("room", 1), { kind: "del", text: "room room", old: 7 }, add("room", 9)),
    file("b.cs", add("dock", 3)),
    file("c.cs", add("room", 4)),
  ];
  const from = (path: string, line: number, column = 0, removed = false) =>
    matchFrom(files, NONE, matchesIn(files, NONE, "room"), { path, line, removed, from: column });

  it("starts at the match where you are, else at the next one", () => {
    expect(from("a.cs", 7, 0, true)).toBe(1);
    expect(from("a.cs", 7, 1, true)).toBe(2);
    expect(from("a.cs", 5)).toBe(3);
    expect(from("b.cs", 3)).toBe(4);
  });

  it("goes round to the first after the last, and starts there from nowhere", () => {
    expect(from("c.cs", 4, 1)).toBe(0);
    expect(from("gone.cs", 1)).toBe(0);
  });
});
