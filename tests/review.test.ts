import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Reviews } from "../src/review.js";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], {
    encoding: "utf8",
  });

function repo(): string {
  const cwd = mkdtempSync(join(tmpdir(), "kladler-review-"));
  git(cwd, "init", "-q", "-b", "main");
  writeFileSync(join(cwd, "a.txt"), "a\n");
  git(cwd, "add", "--all");
  git(cwd, "commit", "-q", "-m", "start");
  return cwd;
}

const paths = (files: { path: string }[]) => files.map((f) => f.path);

describe("Reviews", () => {
  it("shows the whole session from how the folder was when it started, not from the last commit", async () => {
    const cwd = repo();
    writeFileSync(join(cwd, "before.txt"), "the user's own work\n");
    const reviews = new Reviews();
    await reviews.track("1", cwd);
    writeFileSync(join(cwd, "claude.txt"), "Claude's work\n");
    // A restart under the same id must not move the start.
    await reviews.track("1", cwd);
    expect(paths(await reviews.diff("1", "session"))).toEqual(["claude.txt"]);
  });

  it("shows This turn from where the latest turn started", async () => {
    const cwd = repo();
    const reviews = new Reviews();
    await reviews.track("1", cwd);
    writeFileSync(join(cwd, "first-turn.txt"), "1\n");
    await reviews.turnStarted("1");
    writeFileSync(join(cwd, "second-turn.txt"), "2\n");
    expect(paths(await reviews.diff("1", "turn"))).toEqual(["second-turn.txt"]);
    expect(paths(await reviews.diff("1", "session"))).toEqual(["first-turn.txt", "second-turn.txt"]);
  });

  it("shows This turn from the session's start before its first turn", async () => {
    const cwd = repo();
    const reviews = new Reviews();
    await reviews.track("1", cwd);
    writeFileSync(join(cwd, "a.md"), "a\n");
    expect(paths(await reviews.diff("1", "turn"))).toEqual(["a.md"]);
  });

  it("shows Since my review from the last review, and from the start before one", async () => {
    const cwd = repo();
    const reviews = new Reviews();
    await reviews.track("1", cwd);
    writeFileSync(join(cwd, "reviewed.txt"), "1\n");
    expect(paths(await reviews.diff("1", "review"))).toEqual(["reviewed.txt"]);
    await reviews.reviewed("1");
    writeFileSync(join(cwd, "after.txt"), "2\n");
    expect(paths(await reviews.diff("1", "review"))).toEqual(["after.txt"]);
  });

  it("shows Branch vs main from where the branch left main", async () => {
    const cwd = repo();
    git(cwd, "switch", "-q", "-c", "feature");
    writeFileSync(join(cwd, "b.txt"), "b\n");
    git(cwd, "add", "b.txt");
    git(cwd, "commit", "-q", "-m", "b");
    const reviews = new Reviews();
    await reviews.track("1", cwd);
    writeFileSync(join(cwd, "c.txt"), "c\n");
    expect(paths(await reviews.diff("1", "branch"))).toEqual(["b.txt", "c.txt"]);
    expect(paths(await reviews.diff("1", "session"))).toEqual(["c.txt"]);
  });

  it("fails a diff, and only the diff, for a folder outside git", async () => {
    const reviews = new Reviews();
    await reviews.track("1", mkdtempSync(join(tmpdir(), "kladler-review-")));
    await expect(reviews.diff("1", "session")).rejects.toThrow(/not a git repository/);
  });

  it("reads a changed file's lines from the session's repository", async () => {
    const cwd = repo();
    const reviews = new Reviews();
    await reviews.track("1", cwd);
    writeFileSync(join(cwd, "a.txt"), "a\nb\n");
    const [file] = await reviews.diff("1", "session");
    expect(await reviews.lines("1", file?.blob ?? "")).toEqual(["a", "b"]);
    expect(() => reviews.lines("9", file?.blob ?? "")).toThrow("No session 9 to review");
  });

  it("errors on a session it doesn't track", async () => {
    await expect(new Reviews().diff("9", "session")).rejects.toThrow("No session 9 to review");
  });
});
