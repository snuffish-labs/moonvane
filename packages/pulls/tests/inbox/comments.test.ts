import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  addedComments,
  allSeen,
  newComments,
  readSeenComments,
  toWorkThrough,
  writeSeenComments,
} from "../../src/inbox/comments.js";
import type { Pull, PullThread, ThreadComment } from "../../src/protocol.js";

const pull = {
  organization: "contoso",
  repositoryId: "r1",
  id: 1507,
  title: "Retry status",
  author: { id: "me", name: "Sam K" },
} as Pull;

const thread = (id: number, comments: [number, string, string, string][]): PullThread => ({
  id,
  status: "active",
  path: "src/AdminTable.tsx",
  line: 48,
  removed: false,
  iteration: 1,
  comments: comments.map(([cid, author, text, published]) => ({
    id: cid,
    author,
    authorId: author === pull.author.name ? pull.author.id : author,
    text,
    published,
  })),
});

/** A reviewer's thread, by another account with the author's own display name. */
const namesake = (id: number): PullThread => ({
  ...thread(id, []),
  comments: [{ id: 1, author: "Sam K", authorId: "other", text: "Why?", published: "2026-12-17T10:00:00Z" }],
});

describe("new reviewer comments on your own pull request (plan M6, YP8)", () => {
  const threads = [
    thread(1, [
      [1, "Jonas B", "Clipped at 1280px.", "2026-12-17T10:00:00Z"],
      [2, "Sam K", "Which browser?", "2026-12-17T10:05:00Z"],
    ]),
  ];

  it("counts what is there as seen the first time, so old comments don't land in Needs you", () => {
    expect(newComments(pull, threads, undefined)).toEqual({ fresh: [], seen: ["1.1"] });
  });

  it("says when a comment is on a line that the pull request took out", () => {
    const at = (removed: boolean) => ({ ...thread(1, [[1, "Jonas B", "Why?", "2026-12-17T10:00:00Z"]]), removed });
    expect(newComments(pull, [at(true)], []).fresh[0]?.removed).toBe(true);
    expect(newComments(pull, [at(false)], []).fresh[0]).not.toHaveProperty("removed");
  });

  it("lists reviewers' comments not seen yet, oldest first, and leaves out your own", () => {
    const later = [
      thread(1, [
        [1, "Jonas B", "Clipped at 1280px.", "2026-12-17T10:00:00Z"],
        [2, "Sam K", "Which browser?", "2026-12-17T10:05:00Z"],
        [3, "Jonas B", "Chrome.", "2026-12-17T11:00:00Z"],
      ]),
      thread(2, [[1, "Anna L", "Hide it for support?", "2026-12-17T10:30:00Z"]]),
    ];
    const { fresh, seen } = newComments(pull, later, ["1.1"]);
    expect(seen).toEqual(["1.1"]);
    expect(fresh.map((c) => [c.thread, c.author, c.text])).toEqual([
      [2, "Anna L", "Hide it for support?"],
      [1, "Jonas B", "Chrome."],
    ]);
    expect(fresh[0]).toMatchObject({ organization: "contoso", repositoryId: "r1", pull: 1507, title: "Retry status" });
    expect(newComments(pull, later, allSeen(pull, later)).fresh).toEqual([]);
  });

  it("leaves out what a program wrote, but not what a person answers it", () => {
    const answered = thread(5, [[2, "Jonas B", "Why did it drop?", "2026-12-17T10:10:00Z"]]);
    const coverage: ThreadComment = {
      ...{ id: 1, author: "Pipelines", authorId: "svc", bot: true },
      ...{ text: "Coverage check succeeded.", published: "2026-12-17T10:00:00Z" },
    };
    const both = { ...answered, comments: [coverage, ...answered.comments] };
    expect(newComments(pull, [both], []).fresh.map((c) => c.text)).toEqual(["Why did it drop?"]);
  });

  it("counts the open threads a reviewer started as the ones to work through (#586)", () => {
    const all = [
      ...threads,
      { ...thread(2, [[1, "Anna L", "Done?", "2026-12-17T10:30:00Z"]]), status: "fixed" as const },
      { ...thread(3, [[1, "Anna L", "Typo.", "2026-12-17T10:40:00Z"]]), status: "pending" as const },
      thread(4, [[1, "Sam K", "Note to reviewers.", "2026-12-17T10:50:00Z"]]),
    ];
    expect(toWorkThrough(pull, all)).toBe(2);
    expect(toWorkThrough(pull, [])).toBe(0);
  });

  it("counts and lists a reviewer's comments when you share a display name (#1860)", () => {
    expect(toWorkThrough(pull, [namesake(1)])).toBe(1);
    expect(newComments(pull, [namesake(1)], []).fresh).toMatchObject([{ thread: 1, author: "Sam K", text: "Why?" }]);
    expect(allSeen(pull, [namesake(1)])).toEqual(["1.1"]);
  });

  it("keeps what you've seen in a file, and quarantines truncated or wrong-shape JSON", async () => {
    const dir = mkdtempSync(join(tmpdir(), "kd-seen-"));
    const file = join(dir, "pull-comments.json");
    expect(await readSeenComments(file)).toEqual({});
    await writeSeenComments(file, { "contoso/r1/1507": ["1.1", "2.1"] });
    expect(await readSeenComments(file)).toEqual({ "contoso/r1/1507": ["1.1", "2.1"] });

    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      for (const bad of ['{"contoso/r1/1507":', "[]", JSON.stringify({ "contoso/r1/1507": "1.1" })]) {
        writeFileSync(file, bad);
        expect(await readSeenComments(file)).toEqual({});
        expect(existsSync(file)).toBe(false);
        expect(readFileSync(`${file}.corrupt`, "utf8")).toBe(bad);
      }
      expect(warn).toHaveBeenCalledTimes(3);
    } finally {
      warn.mockRestore();
    }
  });
});

describe("which new comments alert you (plan M6, YP10)", () => {
  it("is the ones a sync found that weren't there before, by pull request, thread and comment", () => {
    const later = [
      thread(1, [
        [1, "Jonas B", "Clipped at 1280px.", "2026-12-17T10:00:00Z"],
        [3, "Jonas B", "Chrome.", "2026-12-17T11:00:00Z"],
      ]),
      thread(2, [[1, "Anna L", "Hide it for support?", "2026-12-17T10:30:00Z"]]),
    ];
    const before = newComments(pull, later.slice(1), []).fresh;
    const after = newComments(pull, later, []).fresh;
    expect(addedComments(before, after).map((c) => [c.thread, c.comment])).toEqual([
      [1, 1],
      [1, 3],
    ]);
    expect(addedComments(after, after)).toEqual([]);
  });
});
