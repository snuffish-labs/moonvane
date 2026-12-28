import type { FirstRead, InboxPull, Remark } from "@moonvane/azure-devops/protocol";
import { describe, expect, it } from "vitest";
import { closerLook, foundOf, inTime, riskOf, toRead } from "../../../src/renderer/pulls/found.js";

const step = (remark: Remark | null) => ({ title: "", text: "", path: "a.ts", from: 1, to: 1, notes: [], remark });
const read = (likelyBugs: number, remarks: Remark[], over: Partial<FirstRead> = {}) => ({
  state: "read" as const,
  read: {
    summary: "",
    order: [],
    comments: [],
    signals: { minutes: 20, likelyBugs, testsAdded: true },
    chapters: null,
    walk: { lead: "", steps: [step(null), ...remarks.map(step)] },
    ...over,
  },
});
const bug: Remark = { kind: "bug", text: "A paid order is charged twice." };
const ask: Remark = { kind: "ask", text: "What does a failed page show?" };
const words = (state: InboxPull["firstRead"]) => foundOf(state)?.text ?? null;

describe("what Claude found, on a row", () => {
  it("says likely bugs before questions, and nothing when there is neither", () => {
    expect(foundOf(read(2, [ask, bug]))).toEqual({ text: "2 likely bugs", kind: "bug" });
    expect(words(read(1, []))).toBe("1 likely bug");
    expect(foundOf(read(0, [ask]))).toEqual({ text: "1 to ask", kind: "ask" });
    // A bug it remarks on counts, also when its own count says there is none.
    expect(foundOf(read(0, [bug]))).toEqual({ text: "1 likely bug", kind: "bug" });
    expect(foundOf(read(0, []))).toEqual({ text: "nothing", kind: null });
  });

  it("doesn't say nothing for an older read that never looked for questions or bugs", () => {
    expect(words(read(0, [], { walk: null }))).toBe("no likely bug");
    expect(words(read(0, [], { walk: null, signals: null }))).toBe("read");
  });

  it("doesn't say nothing when Claude couldn't read a chapter", () => {
    const missed = [{ chapter: 2, why: "Late" }];
    expect(foundOf(read(0, [], { missed }))).toEqual({
      ...{ text: "read in part", kind: null, title: "Claude found nothing, but couldn't read a chapter" },
    });
    expect(riskOf(read(0, [], { missed }))).toBe("No likely bug in what Claude read");
    expect(words(read(1, [], { missed }))).toBe("1 likely bug");
  });

  it("says in words how far a read is, and why one failed", () => {
    expect([words({ state: "reading" }), words({ state: "queued" }), words(null)]).toEqual([
      "reading",
      "in line",
      null,
    ]);
    expect(foundOf({ state: "failed", error: "Claude is not signed in" })).toEqual({
      text: "couldn't read",
      kind: null,
      title: "Claude couldn't read this push: Claude is not signed in",
    });
  });

  it("looks closer at a bug before a question", () => {
    expect(closerLook(read(1, [ask, bug]))).toEqual(bug);
    expect(closerLook(read(0, [ask]))).toEqual(ask);
    expect(closerLook(read(0, []))).toBeNull();
  });
});

describe("how long reviews take", () => {
  it("adds up what Claude has read, in hours from an hour and a half", () => {
    const pull = (firstRead: InboxPull["firstRead"]) => ({ firstRead }) as InboxPull;
    expect(toRead([pull(read(0, [])), pull(read(0, []))])).toBe("about 40 min to read");
    expect(toRead([pull(null)])).toBeNull();
    // More minutes are on their way.
    expect(toRead([pull(read(0, [])), pull({ state: "queued" })])).toBeNull();
    expect(toRead([pull(read(0, [])), pull({ state: "reading" })])).toBeNull();
    // None come for one that failed, or that Claude may not read.
    const failed = pull({ state: "failed", error: "It took too long" });
    expect(toRead([pull(read(0, [])), failed, pull(null)])).toBe("about 20 min to read");
    expect([inTime(89), inTime(120), inTime(125)]).toEqual(["89 min", "2 h", "2 h 5 min"]);
  });
});
