import { describe, expect, it } from "vitest";
import { changesOf, mostSeen, type Seen, seenOf } from "../../src/reads/changes.js";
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
    expect([...told.values()].map((t) => t.changes)).toEqual(["all", "all"]);
  });

  it("cut a file that is too long, say so, and leave the short ones whole", () => {
    const { text, told } = changesOf([diffOf("long.ts", long(100)), diffOf("short.ts", ["+one"])], 1_000);
    expect(told.get("long.ts")?.changes).toBe("some");
    expect(told.get("short.ts")?.changes).toBe("all");
    expect(text.length).toBeLessThan(1_200);
    expect(text).toMatch(/\(\d+ more lines of changes aren't shown here\)/);
  });

  it("stay within the limit for thousands of files, and say how many don't fit", () => {
    const many = Array.from({ length: 3_000 }, (_, i) => diffOf(`src/some/folder/file-${i}.ts`, ["+a", "+b"]));
    const { text, told } = changesOf(many, 10_000);
    expect(text.length).toBeLessThan(10_500);
    const given = [...told.values()].filter((t) => t.changes === "all").length;
    expect(given).toBeGreaterThan(100);
    expect(text).toContain(`(The changes of ${3_000 - given} more files don't fit here.)`);
  });

  it("have both changes of a file that became a link", () => {
    const was = diffOf("link", ["-one", "-two"], { status: "deleted" });
    const { text } = changesOf([was, diffOf("link", ["+target.ts"], { status: "added" })]);
    expect(text).toContain("=== link (deleted, +0 −2)\n@@\n\t-one\n\t-two");
    expect(text).toContain("=== link (added, +1 −0)\n@@\n1\t+target.ts");
  });

  it("leave out generated files and those that aren't text, which nobody has to read", () => {
    const { text, told } = changesOf([
      diffOf("package-lock.json", ["+secretly-long"]),
      diffOf("logo.png", [], { binary: true }),
    ]);
    expect(text).not.toContain("secretly-long");
    expect([...told]).toEqual([]);
  });
});

describe("what Claude saw of a file", () => {
  const some = { changes: "some" as Seen["changes"], left: 5, removedLeftOut: true };
  const told = new Map([["a.ts", some]]);
  const fileOf = (...lines: [number, number][]) =>
    seenOf(
      told,
      lines.map(([from, to]) => ({ path: "a.ts", from, to, total: 90 })),
    )["a.ts"];

  it("is the whole file once the parts it opened leave no gap, and else a part", () => {
    expect(fileOf([41, 90], [1, 40])).toEqual({ changes: "some", file: "whole", left: 5 });
    expect(fileOf([1, 40], [42, 90])).toEqual({ changes: "some", file: "part", left: 5 });
    expect(fileOf([1, 40])).toEqual({ changes: "some", file: "part", left: 5 });
    expect(fileOf()).toEqual({ changes: "some", file: "none", left: 5 });
  });

  it("is all its changes once it opened the whole file, unless a removed line was left out", () => {
    const opened = [{ path: "a.ts", from: 1, to: 9, total: 9 }];
    const added = new Map([["a.ts", { ...some, removedLeftOut: false }]]);
    expect(seenOf(added, opened)["a.ts"]?.changes).toBe("all");
    expect(seenOf(told, opened)["a.ts"]?.changes).toBe("some");
    const { told: cut } = changesOf([diffOf("a.ts", [...long(100), "-check()"])], 1_000);
    expect(seenOf(cut, opened)["a.ts"]?.changes).toBe("some");
  });

  it("leaves out files that aren't changed", () => {
    expect(seenOf(told, [{ path: "b.ts", from: 1, to: 9, total: 9 }])).toEqual({
      "a.ts": { changes: "some", file: "none", left: 5 },
    });
  });

  it("says how many changed lines didn't fit, the fewest of several reads, and none once it saw them all", () => {
    const { text, told: cut } = changesOf([diffOf("a.ts", [" kept()", ...long(100), "-gone()"])], 1_000);
    const given = text.match(/of a long file/g)?.length ?? 0;
    const { "a.ts": seen } = seenOf(cut, []);
    expect(seen).toEqual({ changes: "some", file: "none", left: 101 - given });
    const less = { changes: "some", file: "part", left: 2 } as const;
    expect(mostSeen([{ "a.ts": less }, seenOf(cut, [])])["a.ts"]).toEqual(less);
    const all = { changes: "all", file: "none" } as const;
    expect(mostSeen([{ "a.ts": less }, { "a.ts": all }])["a.ts"]).toEqual({ changes: "all", file: "part" });
  });
});
