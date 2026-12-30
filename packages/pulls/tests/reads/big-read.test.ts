import type { OpenedFile, ReadOnlyRequest } from "@moonvane/core/read-only";
import { describe, expect, it, vi } from "vitest";
import { isBig, type Parts, partsOf, readBig } from "../../src/reads/big-read.js";
import { type FirstReadAsk, firstReadContext } from "../../src/reads/first-read.js";
import { diffOf } from "./diffs.js";

const diffs = [
  diffOf("api.ts", ["+limit = 5"]),
  diffOf("form.ts", ["-old()", "+max = 6"]),
  diffOf("a.test.ts", ["+t()"]),
];
const files = diffs.map(({ path, status, added, removed }) => ({ path, status, added, removed }));
const rules = [
  { path: ".claude/rules/api.md", text: "Limits come from settings.", files: ["api.ts"] },
  { path: ".claude/rules/all.md", text: "Say why.", files: files.map((f) => f.path) },
];
const branches = { source: "limit", target: "main" };
const ask: FirstReadAsk = { title: "Limit cards", author: "Ana", ...branches, files, diffs, rules };
const chapter = (title: string, paths: string[]) => ({ title, story: `${title} story.`, note: "", paths, minutes: 3 });
const chapters = [chapter("Api", ["api.ts"]), chapter("Form", ["form.ts"]), chapter("Tests", ["a.test.ts"])];
const whole = { summary: "Limits cards.", minutes: 9, likelyBugs: 1, testsAdded: true, lead: "", steps: [] };

/** Claude standing in: it answers the split, each chapter and the end, and a chapter named in `fails` fails. */
function claude(fails: Set<string> = new Set()) {
  const asked: string[] = [];
  const prompts: string[] = [];
  const answer = (prompt: string): { said: unknown; opened: OpenedFile[] } => {
    const title = /Yours is "(\w+)"/.exec(prompt)?.[1];
    asked.push(title ?? (prompt.includes("Split it") ? "split" : "end"));
    if (title && fails.has(title)) throw new Error(`${title} ran out of turns`);
    const path = chapters.find((c) => c.title === title)?.paths[0] ?? "";
    if (title) {
      const comments = [
        { path, line: 1, text: `About ${title}` },
        { path: "elsewhere.ts", line: 1, text: "Another chapter's" },
      ];
      const said = { found: `${title} found.`, across: title === "Api" ? "The limit is 5." : "", comments };
      return { said, opened: [{ path, from: 1, to: 9, total: 9 }] };
    }
    if (prompt.includes("Split it"))
      return { said: { order: [{ path: "form.ts", why: "First." }], chapters }, opened: [] };
    return { said: { ...whole, comments: [{ path: "form.ts", line: 1, text: "Api says 5." }] }, opened: [] };
  };
  const run = async <T>(request: ReadOnlyRequest, parse: (output: unknown, opened: OpenedFile[]) => T): Promise<T> => {
    prompts.push(request.prompt);
    const { said, opened } = answer(request.prompt);
    return parse(said, opened);
  };
  return { asked, prompts, run };
}

const still = async () => undefined;
const base = { cwd: "/pr", still, from: null, keep: () => undefined };

describe("a big pull request", () => {
  it("is one with many files to read, or with more changes than one ask holds", () => {
    const some = (n: number, line = "+x") => Array.from({ length: n }, (_, i) => diffOf(`f${i}.ts`, [line]));
    expect(isBig(some(20))).toBe(false);
    expect(isBig(some(21))).toBe(true);
    expect(isBig([...some(20), diffOf("yarn.lock", ["+x"])])).toBe(false);
    expect(isBig(some(6, `+${"x".repeat(11_000)}`))).toBe(true);
    expect(isBig(some(1, `+${"x".repeat(90_000)}`))).toBe(false);
  });

  it("is split, each chapter is read with its own changes, and the end looks across them", async () => {
    const { asked, prompts, run } = claude();
    const read = await readBig(ask, { ...base, run });
    expect(asked).toEqual(["split", "Api", "Form", "Tests", "end"]);
    expect(prompts[2]).toContain("\t-old()");
    expect(prompts[2]).not.toContain("limit = 5");
    expect(prompts[4]).toContain("Hold against the others: The limit is 5.");
    // The split needs no rules, a chapter gets those for its files, and the end looks across them all.
    expect(prompts.map((p) => p.includes("Limits come from settings."))).toEqual([false, true, false, false, true]);
    expect(prompts.map((p) => p.includes("Say why."))).toEqual([false, true, true, true, true]);
    expect(read).toMatchObject({ summary: "Limits cards.", chapters, signals: { likelyBugs: 1 } });
    expect(read.order.map((o) => o.path)).toEqual(["form.ts", "api.ts", "a.test.ts"]);
    expect(read.comments.map((c) => c.text)).toEqual(["About Api", "About Form", "About Tests", "Api says 5."]);
    expect(read.seen?.["form.ts"]).toEqual({ changes: "all", file: "whole" });
    expect(read.missed).toBeUndefined();
  });

  it("keeps the other chapters when one fails, says which, and reads only that one and the end again", async () => {
    let parts: Parts | null = null;
    const keep = (now: Parts) => {
      parts = now;
    };
    const first = await readBig(ask, { ...base, keep, run: claude(new Set(["Form"])).run });
    expect(first.missed).toEqual([{ chapter: 1, why: "Form ran out of turns" }]);
    expect(first.comments.map((c) => c.path)).toEqual(["api.ts", "a.test.ts", "form.ts"]);
    expect(first.seen?.["form.ts"]).toEqual({ changes: "none", file: "none" });
    const told = firstReadContext({ id: 7, title: "Limit", source: "limit", target: "main" }, first);
    expect(told).toMatch(/you didn't read in full.*\n- form\.ts$/);
    expect(told).not.toContain("you don't need to read it all again");

    const from = partsOf(JSON.parse(JSON.stringify(parts)));
    const { asked, run } = claude();
    const second = await readBig(ask, { ...base, from, run });
    expect(asked).toEqual(["Form", "end"]);
    expect(second.missed).toBeUndefined();
    expect(second.chapters).toEqual(chapters);
    expect(second.comments).toHaveLength(4);
  });

  it("reads at most 8 chapters, the ones past that as one", async () => {
    const many = Array.from({ length: 12 }, (_, i) => diffOf(`f${i}.ts`, ["+x"]));
    const split = many.map((d, i) => ({ ...chapter(`Part ${i}`, [d.path]), note: i > 9 ? `Check ${i}.` : "" }));
    let asked = 0;
    const run = async <T>(_: ReadOnlyRequest, parse: (output: unknown, opened: OpenedFile[]) => T): Promise<T> => {
      asked++;
      return parse({ ...whole, order: [], chapters: split, found: "", across: "", comments: [] }, []);
    };
    const wide = {
      ...ask,
      diffs: many,
      files: many.map(({ path }) => ({ path, status: "added", added: 1, removed: 0 })),
    };
    const { chapters: read } = await readBig(wide as FirstReadAsk, { ...base, run });
    expect(asked).toBe(10);
    expect(read?.at(-1)).toEqual({
      ...{ title: "The rest", story: "Part 7, Part 8, Part 9, Part 10, Part 11.", note: "Check 10. Check 11." },
      ...{ paths: ["f7.ts", "f8.ts", "f9.ts", "f10.ts", "f11.ts"], minutes: 15 },
    });
  });

  it("is split anew when it changes other files than its chapters hold, as with another target branch", async () => {
    let parts: Parts | null = null;
    const keep = (now: Parts) => {
      parts = now;
    };
    await readBig(ask, { ...base, keep, run: claude(new Set(["Form"])).run });
    const left = (all: typeof files) => all.filter((f) => f.path !== "api.ts");
    const { asked, run } = claude(new Set(["Tests"]));
    const read = await readBig(
      { ...ask, files: left(files), diffs: diffs.filter((d) => d.path !== "api.ts") },
      { ...base, from: parts, run },
    );
    expect(asked).toEqual(["split", "Form", "Tests", "end"]);
    expect(read.chapters?.[read.missed?.[0]?.chapter ?? -1]?.title).toBe("Tests");
  });

  it("tells where it is with each chapter, three at a time", async () => {
    const at: string[] = [];
    const four = [...chapters.slice(0, 2), chapter("Tests", ["a.test.ts"]), chapter("Docs", ["b.md"])];
    const wide = [...diffs, diffOf("b.md", ["+x"])];
    const order = wide.map((d) => ({ path: d.path, why: "" }));
    const more = {
      ...ask,
      diffs: wide,
      files: wide.map(({ path }) => ({ path, status: "modified", added: 1, removed: 0 })),
    };
    const from: Parts = { order, chapters: four, reads: [{ found: "", across: "", comments: [], seen: {} }] };
    const keep = (_: Parts, now: string[]) => void at.push(now.join());
    const { run } = claude(new Set(["Form"]));
    await readBig(more as FirstReadAsk, { ...base, from, keep, run });
    expect(at[0]).toBe("read,in line,in line,in line");
    expect(at).toContain("read,reading,reading,reading");
    expect(at.at(-1)).toBe("read,missed,read,read");
  });

  it("fails when every chapter does", async () => {
    const { asked, run } = claude(new Set(["Api", "Form", "Tests"]));
    await expect(readBig(ask, { ...base, run })).rejects.toThrow("Api ran out of turns");
    expect(asked).not.toContain("end");
  });

  it("asks nothing more once it may not go on", async () => {
    const { asked, run } = claude();
    const stop = vi.fn(still).mockResolvedValueOnce(undefined).mockRejectedValue(new Error("Settings says no"));
    await expect(readBig(ask, { ...base, run, still: stop })).rejects.toThrow("Settings says no");
    expect(asked).toEqual(["split"]);
  });
});
