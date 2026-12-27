import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { vi } from "vitest";

export const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=Jonas Berg", "-c", "user.email=j@example.com", ...args], {
    encoding: "utf8",
  }).trim();

/**
 * A repository standing in for github.com/harbor/web, where git is sent for that address, with pull request 7 at `refs/pull/7/head`, as from a fork: no branch has
 * it.
 */
export function origin() {
  const dir = mkdtempSync(join(tmpdir(), "gh-origin-"));
  git(dir, "init", "--quiet", "-b", "main");
  const config = join(dir, ".git", "sent-here");
  writeFileSync(config, `[url "file://${dir}"]\n\tinsteadOf = https://github.com/harbor/web.git\n`);
  vi.stubEnv("GIT_CONFIG_GLOBAL", config);
  const write = (file: string, text: string) => writeFileSync(join(dir, file), text);
  const commit = (message: string) => {
    git(dir, "add", ".");
    git(dir, "commit", "--quiet", "-m", message);
    return git(dir, "rev-parse", "HEAD");
  };
  write("pay.ts", "one\n");
  write("ship.ts", "one\n");
  const base = commit("first");
  /** A push to the pull request: `files` committed on `from`, and its head moved there. */
  const push = (from: string, message: string, files: Record<string, string>) => {
    git(dir, "checkout", "--quiet", "--detach", from);
    for (const [file, text] of Object.entries(files)) write(file, text);
    const head = commit(message);
    git(dir, "update-ref", "refs/pull/7/head", head);
    return head;
  };
  /** A fork of it, which has the pull request's branch at `head`; its folder. */
  const fork = (head: string) => {
    const copy = mkdtempSync(join(tmpdir(), "gh-fork-"));
    execFileSync("git", ["clone", "--quiet", "--bare", dir, copy]);
    git(copy, "fetch", "--quiet", dir, "+refs/pull/7/head:refs/heads/pay");
    git(copy, "update-ref", "refs/heads/pay", head);
    writeFileSync(config, `[url "file://${copy}"]\n\tinsteadOf = https://github.com/sam-l/web.git\n`, { flag: "a" });
    return copy;
  };
  /** The main branch moved on. */
  const land = (files: Record<string, string>) => {
    git(dir, "checkout", "--quiet", "main");
    for (const [file, text] of Object.entries(files)) write(file, text);
    return commit("landed");
  };
  return { dir, base, push, land, fork };
}
