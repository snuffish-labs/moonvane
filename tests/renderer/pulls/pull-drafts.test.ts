// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { type PullDraft, readDrafts, readSettles, writeDrafts } from "../../../src/renderer/pulls/drafts.js";

const PULL = "shop/r1/7";
const draft: PullDraft = { path: "cart.ts", line: 3, removed: false, text: "Why?", head: "c1" };

beforeEach(() => localStorage.clear());

describe("the drafts kept in the page's storage", () => {
  it("leaves out what isn't a draft or a thread's state, and keeps the rest", () => {
    const { line: _line, ...lineless } = draft;
    const drafts = [null, 7, "x", lineless, { ...draft, end: 2 }, { ...draft, thread: "4" }, draft];
    localStorage.setItem("kladler.pullDrafts", JSON.stringify({ [PULL]: drafts, "shop/r1/8": "x" }));
    expect(readDrafts(PULL)).toEqual([draft]);
    expect(readDrafts("shop/r1/8")).toEqual([]);

    const settle = { thread: 4, status: "fixed" };
    const settles = [null, 7, { thread: "4", status: "fixed" }, { thread: 4, status: "closed" }, settle];
    localStorage.setItem("kladler.pullSettles", JSON.stringify({ [PULL]: settles }));
    expect(readSettles(PULL)).toEqual([settle]);
  });

  it.each(["null", "7"])(
    "says the drafts can't be read when the storage holds %s, and doesn't write over it",
    (held) => {
      localStorage.setItem("kladler.pullDrafts", held);
      expect(() => readDrafts(PULL)).toThrow("The saved drafts aren't a list by pull request");
      expect(() => writeDrafts(PULL, [draft])).toThrow("The saved drafts aren't a list by pull request");
      expect(localStorage.getItem("kladler.pullDrafts")).toBe(held);
    },
  );
});
