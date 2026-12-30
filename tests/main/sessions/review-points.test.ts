import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { Reviews } from "../../../src/main/sessions/review.js";
import { ReviewPoints } from "../../../src/main/sessions/review-points.js";

let dir: string;
let cwd: string;
let file: string;
const git = (...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args]);
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "moonvane-points-"));
  cwd = mkdtempSync(join(dir, "repo-"));
  file = join(dir, "review-points.json");
  git("init", "-q", "-b", "main");
  write("a.txt");
  git("add", "--all");
  git("commit", "-q", "-m", "start");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const write = (name: string) => writeFileSync(join(cwd, name), `${name}\n`);

/** MoonVane started anew: the session is the first on the list, by an id of this launch. */
async function launch(id: string) {
  const points = new ReviewPoints(file, (err) => {
    throw err;
  });
  await points.load();
  const reviews = new Reviews(undefined, {
    of: () => points.of("link"),
    keep: (_id, starts) => points.keep("link", starts, new Set(["link"])),
  });
  const shows = async (scope: "turn" | "looked" | "review" | "session") =>
    (await reviews.diff(id, scope)).map((f) => f.path);
  return { points, reviews, shows };
}

it("shows after a restart what the session changed before it, in each scope from where that started", async () => {
  const first = await launch("1");
  await first.reviews.track("1", cwd);
  write("b.txt");
  await first.shows("session");
  await first.reviews.reviewed("1");
  write("c.txt");
  await first.reviews.turnStarted("1");
  write("d.txt");
  await first.points.flushed();
  expect(statSync(file).mode & 0o777).toBe(0o600);

  const next = await launch("7");
  await next.reviews.track("7", cwd);
  expect(await next.shows("session")).toEqual(["b.txt", "c.txt", "d.txt"]);
  expect(await next.shows("review")).toEqual(["c.txt", "d.txt"]);
  expect(await next.shows("turn")).toEqual(["d.txt"]);
  expect(await next.reviews.sinceLooked("7")).toEqual({ added: 2, removed: 0 });
  await next.points.flushed();
});

it("shows it to one who asks before the last launch's points are read", async () => {
  const first = await launch("1");
  await first.reviews.track("1", cwd);
  write("b.txt");
  await first.reviews.turnStarted("1");
  write("c.txt");
  await first.points.flushed();
  const next = await launch("2");
  const tracked = next.reviews.track("2", cwd);
  expect(await next.shows("turn")).toEqual(["c.txt"]);
  await tracked;
  await next.points.flushed();
});

it("starts over from the folder as it is when git no longer has the point", async () => {
  const points = { link: { start: { tree: "1".repeat(40), at: 1 } } };
  writeFileSync(file, JSON.stringify(points));
  const { points: kept, reviews, shows } = await launch("1");
  write("b.txt");
  await reviews.track("1", cwd);
  write("c.txt");
  expect(await shows("session")).toEqual(["c.txt"]);
  await kept.flushed();
});

it("keeps nothing more once MoonVane quits, nor for a session that is gone, and refuses another file", async () => {
  const { points } = await launch("1");
  const start = { tree: "2".repeat(40), head: undefined, at: 1 };
  points.keep("gone", { start }, new Set(["gone"]));
  points.keep("a", { start }, new Set(["a"]));
  points.freezeForQuit();
  points.keep("b", { start }, new Set(["b"]));
  await points.flushed();
  expect(Object.keys(JSON.parse(readFileSync(file, "utf8")))).toEqual(["a"]);
  writeFileSync(file, '{"a":{"start":"x"}}');
  await expect(points.load()).rejects.toThrow("review-points.json");
});
