import { describe, expect, it } from "vitest";
import { changesOf, seenOf } from "../../src/reads/changes.js";
import { diffOf } from "./diffs.js";

const long = (n: number) => Array.from({ length: n }, (_, i) => `+line ${i} of a long file`);

describe("the changes Claude is given", () => {
  it("have what was removed, a deleted file too, and each line's number as the file is now", () => {
    const { text, told } = changesOf([
      diffOf("pay.ts", [" charge()", "-if (!paid) return", "+retry()"]),
      diffOf("old.ts", ["-gone()"], { status: "deleted" }),
    ]);
    expect(text).toContain("1\t charge()\n\t-if (!paid) return\n2\t+retry()");
    expect(text).toContain("=== old.ts (deleted, +0 −1)\n@@\n\t-gone()");
    expect([...told]).toEqual([
      ["pay.ts", "all"],
      ["old.ts", "all"],
    ]);
  });

  it("cut a file that is too long, say so, and leave the short ones whole", () => {
    const { text, told } = changesOf([diffOf("long.ts", long(100)), diffOf("short.ts", ["+one"])], 1_000);
    expect(told.get("long.ts")).toBe("some");
    expect(told.get("short.ts")).toBe("all");
    expect(text.length).toBeLessThan(1_200);
    expect(text).toMatch(/\(\d+ more lines of changes aren't shown here\)/);
  });

  it("only name generated files and those that aren't text", () => {
    const { text, told } = changesOf([
      diffOf("package-lock.json", ["+secretly-long"]),
      diffOf("logo.png", [], { binary: true }),
    ]);
    expect(text).not.toContain("secretly-long");
    expect([...told.values()]).toEqual(["none", "none"]);
  });
});

describe("what Claude saw of a file", () => {
  const told = new Map([["a.ts", "some" as const]]);
  const fileOf = (...lines: [number, number][]) =>
    seenOf(
      told,
      lines.map(([from, to]) => ({ path: "a.ts", from, to, total: 90 })),
    )["a.ts"];

  it("is the whole file once the parts it opened leave no gap, and else a part", () => {
    expect(fileOf([41, 90], [1, 40])).toEqual({ changes: "some", file: "whole" });
    expect(fileOf([1, 40], [42, 90])).toEqual({ changes: "some", file: "part" });
    expect(fileOf([1, 40])).toEqual({ changes: "some", file: "part" });
    expect(fileOf()).toEqual({ changes: "some", file: "none" });
  });

  it("leaves out files that aren't changed", () => {
    expect(seenOf(told, [{ path: "b.ts", from: 1, to: 9, total: 9 }])).toEqual({
      "a.ts": { changes: "some", file: "none" },
    });
  });
});
