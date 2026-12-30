import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pointNow } from "@moonvane/core/diff";
import { expect, it } from "vitest";
import { TurnFiles } from "../../../src/main/sessions/turn-files.js";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args]);

/** A session's folder, and turns in it that write what they are given. */
function session() {
  const cwd = mkdtempSync(join(tmpdir(), "turn-files-"));
  const write = (files: Record<string, string>) => {
    for (const [name, text] of Object.entries(files)) writeFileSync(join(cwd, name), text);
  };
  git(cwd, "init", "-q", "-b", "main");
  write({ "a.txt": "a\n", "b.txt": "b\n" });
  git(cwd, "add", "--all");
  git(cwd, "commit", "-q", "-m", "start");
  const turns = new TurnFiles();
  const now = () => pointNow(cwd);
  const turn = async (of: string, files: Record<string, string>) => {
    const from = now();
    turns.started(of, from);
    await from;
    write(files);
    const to = now();
    turns.ended(to);
    await to;
  };
  const since = async (of: string) => {
    const found = await turns.since(cwd, of, await now());
    return found?.files.map((f) => (found.outside.has(f.path) ? `${f.path} outside` : f.path));
  };
  const back = async (of: string, ...paths: string[]) => turns.putBack(cwd, of, paths, await now(), now);
  const read = (name: string) => readFileSync(join(cwd, name), "utf8");
  return { cwd, turns, write, turn, since, back, read };
}

it("lists what changed since a message, and which of it changed while Claude did nothing", async () => {
  const { turn, write, since } = session();
  await turn("one", { "a.txt": "A\n", "new.txt": "new\n" });
  write({ "a.txt": "A\nmine\n" });
  await turn("two", { "b.txt": "B\n" });
  expect(await since("one")).toEqual(["a.txt outside", "b.txt", "new.txt"]);
  expect(await since("two")).toEqual(["b.txt"]);
  write({ "b.txt": "B\nmine\n" });
  expect(await since("two")).toEqual(["b.txt outside"]);
  expect(await since("never sent")).toBeUndefined();
});

it("counts a turn that Claude goes on with later as its own work, and what you did between as yours", async () => {
  const { turn, write, since } = session();
  await turn("one", { "a.txt": "A\n" });
  write({ "mine.txt": "mine\n" });
  await turn("one", { "b.txt": "B\n" });
  expect(await since("one")).toEqual(["a.txt", "b.txt", "mine.txt outside"]);
});

it("puts back the files asked for, and doesn't take that for your change later", async () => {
  const { cwd, turn, turns, back, since, read } = session();
  await turn("one", { "a.txt": "A\n" });
  await turn("two", { "a.txt": "AA\n", "b.txt": "B\n", "new.txt": "new\n" });
  await back("two", "a.txt", "new.txt");
  expect([read("a.txt"), read("b.txt"), existsSync(join(cwd, "new.txt"))]).toEqual(["A\n", "B\n", false]);
  // Rewound to "two", the conversation goes on in a copy with other ids.
  turns.copied([["one", "one in the copy"]]);
  await turn("three", { "a.txt": "AAA\n" });
  expect(await since("one in the copy")).toEqual(["a.txt", "b.txt"]);
  // A removed turn that is put back brings the first conversation back, and its ids.
  expect(await since("one")).toEqual(["a.txt", "b.txt"]);
  await back("one in the copy", "a.txt", "b.txt");
  expect([read("a.txt"), read("b.txt")]).toEqual(["a\n", "b\n"]);
});

it("counts what you change right after it put files back as yours, however long it takes to read them", async () => {
  const { cwd, turns, turn, write, since } = session();
  await turn("one", { "a.txt": "A\n" });
  const slowly = async () => {
    await new Promise((done) => setTimeout(done, 100));
    return pointNow(cwd);
  };
  await turns.putBack(cwd, "one", ["a.txt"], await pointNow(cwd), slowly);
  write({ "a.txt": "mine\n" });
  expect(await since("one")).toEqual(["a.txt outside"]);
});

it("knows a file that was renamed by its old name too", async () => {
  const { cwd, turn, turns, since } = session();
  await turn("one", { "a.txt": "a longer text, so git sees the same file\n" });
  await turn("two", {});
  renameSync(join(cwd, "a.txt"), join(cwd, "c.txt"));
  expect(await since("two")).toEqual(["c.txt outside"]);
  expect((await turns.since(cwd, "two", await pointNow(cwd)))?.files[0]?.oldPath).toBe("a.txt");
});

it("says why, in a folder outside git", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "no-git-"));
  const turns = new TurnFiles();
  turns.started("one", Promise.resolve({ error: new Error("not a git repository") }));
  await expect(turns.since(cwd, "one", { tree: "", head: undefined, at: 0 })).rejects.toThrow("not a git repository");
});
