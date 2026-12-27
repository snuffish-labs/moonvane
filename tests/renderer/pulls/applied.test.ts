import type { PullIteration, PullThread } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { describe, expect, it } from "vitest";
import { isApplied, maybeApplied } from "../../../src/renderer/pulls/applied.js";
import { suggestionBlock } from "../../../src/renderer/review/comments.js";

type Row = FileDiff["hunks"][number]["lines"][number];
const add = (now: number, text: string): Row => ({ kind: "add", new: now, text });
const cut = (old: number, text: string): Row => ({ kind: "del", old, text });
const same = (now: number, text: string): Row => ({ kind: "context", old: now, new: now, text });

/** A diff that changes `src/pay.ts` as `lines` say. */
const diffOf = (...lines: Row[]): FileDiff[] => [
  {
    ...{ path: "src/pay.ts", status: "modified", added: 1, removed: 1, binary: false },
    hunks: [{ oldStart: 1, oldLines: 1, newStart: lines[0]?.new ?? 1, newLines: lines.length, section: "", lines }],
  } as FileDiff,
];

const push = (id: number, hour: number, paths = ["src/pay.ts"]) =>
  ({ id, created: `2026-12-16T${hour}:00:00Z`, paths }) as PullIteration;
const PUSHES = [push(1, 10), push(2, 12), push(3, 14)];

const said = (id: number, hour: number, ...lines: string[]) => ({
  ...{ id, author: "Mira K.", published: `2026-12-16T${hour}:30:00Z` },
  text: `Do this:\n${suggestionBlock(lines)}`,
});
const thread = (over: Partial<PullThread> = {}): PullThread => ({
  ...{ id: 4, status: "fixed", path: "src/pay.ts", line: 3, removed: false, iteration: 1 },
  comments: [said(1, 10, "retry(id)")],
  ...over,
});

describe("the suggested changes that can have been applied", () => {
  const froms = (over: Partial<PullThread>, pushes = PUSHES) => maybeApplied([thread(over)], pushes).map((s) => s.from);

  it("are those written before the last push to their file, a reply by when it was sent", () => {
    expect(froms({})).toEqual([1]);
    expect(froms({ comments: [said(1, 10, "a"), said(2, 13, "b")] })).toEqual([1, 2]);
    expect(froms({ comments: [said(1, 15, "a")] })).toEqual([]);
    expect(froms({}, [push(1, 10), push(2, 12, ["README.md"])])).toEqual([]);
  });

  it("leaves out one whose lines are gone, on removed lines, or without lines to look for", () => {
    expect(froms({ line: null })).toEqual([]);
    expect(froms({ removed: true })).toEqual([]);
    expect(froms({ comments: [said(1, 10)] })).toEqual([]);
  });
});

describe("whether a suggested change was applied", () => {
  const applied = (over: Partial<PullThread>, since: FileDiff[], whole: FileDiff[] = []) => {
    const [suggested] = maybeApplied([thread(over)], PUSHES);
    if (!suggested) throw new Error("It can have been applied");
    return isApplied(suggested, since, whole);
  };

  it("is once a push put its lines where the comment is", () => {
    expect(applied({}, diffOf(add(3, "retry(id)")))).toBe(true);
    expect(applied({}, diffOf(add(3, "retry(order)")))).toBe(false);
    expect(applied({}, diffOf(add(9, "retry(id)")))).toBe(false);
  });

  it("isn't when the lines read the same but no push changed them", () => {
    expect(applied({}, diffOf(same(3, "retry(id)"), same(4, "}"), same(5, ""), add(6, "log()")))).toBe(false);
  });

  it("goes by all of its lines, from the thread's first, also those the push left as they were", () => {
    const lines = ["if (ok) {", "  retry(id)", "}"];
    const over = { from: 3, line: 4, comments: [said(1, 10, ...lines)] };
    expect(applied(over, diffOf(same(3, "if (ok) {"), add(4, "  retry(id)"), same(5, "}")))).toBe(true);
    expect(applied(over, diffOf(same(3, "if (ok) {"), add(4, "  retry(id)")))).toBe(false);
    expect(applied(over, diffOf(same(3, "if (ok) {"), add(4, "  retry(id)")), diffOf(add(5, "}")))).toBe(true);
  });

  it("isn't while lines it leaves out still stand, or others came in their place", () => {
    const over = { from: 3, line: 5, comments: [said(1, 10, "a()")] };
    const [a, b, c] = [same(3, "a()"), cut(4, "b()"), cut(5, "c()")];
    const now = (old: number, line: number, text: string): Row => ({ kind: "context", old, new: line, text });
    expect(applied(over, diffOf(a, b, c, now(6, 4, "}")))).toBe(true);
    expect(applied(over, diffOf(a, b, now(5, 4, "c()"), now(6, 5, "}")))).toBe(false);
    expect(applied(over, diffOf(a, b, c, add(4, "b(1)"), now(6, 5, "}")))).toBe(false);
    expect(applied(over, diffOf(cut(3, "x()"), b, c, add(3, "a()"), now(6, 4, "}")))).toBe(true);
  });
});
