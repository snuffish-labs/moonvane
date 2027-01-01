// What the words that look after a server say before they do anything: a restart that would cut something off, and work
// that is only there, read from real repositories.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ServerSession, SessionState } from "@moonvane/core/server-control";
import { afterEach, beforeEach, expect, it } from "vitest";
import { claudeForSignIn, refusesCut } from "../../src/server/look-after.js";
import { leftIn, placedIn } from "../../src/server/repositories.js";
import { statusOf } from "./view-example.js";

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "moonvane-left-"));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

const status = (...states: SessionState[]) =>
  statusOf({
    sessions: states.map(
      (state, i): ServerSession => ({
        ...{
          id: `s${i + 1}`,
          name: "Add order export",
          folder: "/f",
          repository: null,
          place: { id: "/r", name: "r" },
          state,
          why: null,
          since: 0,
        },
        ...{ stops: false, onlyHere: null },
      }),
    ),
  });

it("starts the service again only when no session loses its question or its turn", () => {
  expect(() => refusesCut(status("working", "needs-you"), false)).toThrow(
    '"Add order export" waits for your answer, and would lose its question. Answer it first, or stop it with `moonvane --remote-control stop s2`.',
  );
  expect(() => refusesCut(status("working", "idle"), true)).toThrow("1 session would be cut off.");
  // An update lets those that work finish, or stops them itself and has them go on.
  expect(() => refusesCut(status("working", "idle"), false)).not.toThrow();
  expect(() => refusesCut(status("idle", "done", "ended"), true)).not.toThrow();
});

it("finds what is only on the server on disk, in each folder and on branches that are in none", async () => {
  const git = (at: string, ...args: string[]) => execFileSync("git", ["-C", at, ...args], { stdio: "pipe" });
  const commit = (at: string, file: string) => {
    writeFileSync(join(at, file), file);
    git(at, "add", file);
    git(at, "-c", "user.name=Sam", "-c", "user.email=sam@example.com", "commit", "-q", "-m", file);
  };
  const remote = join(folder, "remote.git");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", remote]);
  const repo = join(folder, "repos", "acme", "api");
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  git(repo, "remote", "add", "origin", remote);
  commit(repo, "one");
  git(repo, "push", "-q", "-u", "origin", "main");
  expect(await leftIn(join(folder, "repos"))).toEqual([]);

  const tree = join(folder, "tree");
  git(repo, "worktree", "add", "-q", "-b", "export", tree);
  commit(tree, "two");
  writeFileSync(join(tree, "new.ts"), "");
  git(repo, "checkout", "-q", "-b", "aside");
  commit(repo, "three");
  commit(repo, "four");
  git(repo, "checkout", "-q", "main");
  expect(await leftIn(join(folder, "repos"))).toEqual([
    `${tree}: 1 commit isn't pushed, 1 file isn't committed`,
    `${repo}, branch aside: 2 commits aren't pushed`,
  ]);

  // Deleted by hand, and one that git can't read.
  rmSync(tree, { recursive: true });
  const broken = join(folder, "repos", "acme", "broken");
  execFileSync("git", ["init", "-q", broken]);
  writeFileSync(join(broken, ".git", "HEAD"), "");
  expect(await leftIn(join(folder, "repos"))).toEqual([
    `${repo}, branch aside: 2 commits aren't pushed`,
    `${repo}, branch export: 1 commit isn't pushed`,
    `${broken}: can't read its git`,
  ]);
});

it("finds the repositories beside a folder it may not read, and says that one when all is to be removed", async () => {
  const repos = join(folder, "repos");
  execFileSync("git", ["init", "-q", join(repos, "acme", "api")]);
  const closed = join(repos, "lost+found");
  mkdirSync(closed, { mode: 0 });
  expect(placedIn(repos).map(({ name }) => name)).toEqual(["acme/api"]);
  // Root reads every folder.
  if (process.getuid?.() !== 0) expect((await leftIn(repos))[0]).toContain(`${closed}: can't be read`);
});

it("signs in with the installed Claude binary rather than one inside an unpack folder", () => {
  const fromHome = "/home/sam/moonvane-server/bin/../node_modules/@anthropic-ai/claude-agent-sdk-linux-x64/claude";
  expect(claudeForSignIn(folder, { MOONVANE_CLAUDE: fromHome })).toBe(fromHome);
  expect(claudeForSignIn(folder, {})).toBe("claude");

  const installed = join(folder, `node_modules/@anthropic-ai/claude-agent-sdk-linux-${process.arch}/claude`);
  mkdirSync(join(installed, ".."), { recursive: true });
  writeFileSync(installed, "");
  expect(claudeForSignIn(folder, { MOONVANE_CLAUDE: fromHome })).toBe(installed);
});
