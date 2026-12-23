import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Forecasts } from "../../../src/main/sessions/forecast.js";
import type { SessionInfo, WouldConflict } from "../../../src/main/sessions/sessions.js";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], {
    encoding: "utf8",
  });

let root: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "moonvane-forecast-")));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

/** A repository with a few files committed, and a worktree of it per name, each on a branch of its own. */
function repo(...worktrees: string[]): string[] {
  const main = join(root, "main");
  mkdirSync(main);
  git(main, "init", "-q", "-b", "main");
  writeFileSync(join(main, "needs-you.ts"), "one\ntwo\nthree\n");
  writeFileSync(join(main, "sidebar.ts"), "one\ntwo\nthree\n");
  writeFileSync(join(main, "schema.ts"), "generated\n");
  writeFileSync(join(main, ".gitattributes"), "schema.ts linguist-generated\n");
  git(main, "add", "--all");
  git(main, "commit", "-q", "-m", "start");
  for (const name of worktrees) git(main, "worktree", "add", "-q", join(root, name), "-b", name);
  return [main, ...worktrees.map((name) => join(root, name))];
}

/** Sessions by id in their folders, and what their rows were last told. */
function setup(folders: Record<string, string>, more: Record<string, Partial<SessionInfo>> = {}) {
  let sessions = Object.entries(folders).map(
    ([id, cwd]): SessionInfo => ({ id, cwd, state: "running", startedAt: 0, ...more[id] }),
  );
  const rows = new Map<string, WouldConflict[]>();
  const failed = vi.fn();
  const forecasts = new Forecasts({
    sessions: () => sessions,
    note: (id, clashes) => void (clashes ? rows.set(id, clashes) : rows.delete(id)),
    failed,
  });
  forecasts.track(sessions);
  const said = (expected: Record<string, WouldConflict[]>) =>
    vi.waitFor(() => expect(Object.fromEntries(rows)).toEqual(expected));
  const archive = (id: string) => {
    sessions = sessions.filter((s) => s.id !== id);
    rows.delete(id);
    forecasts.track(sessions);
  };
  /** Main's list changes one session, as when it stops or is brought up elsewhere. */
  const change = (id: string, to: Partial<SessionInfo>) => {
    sessions = sessions.map((s) => (s.id === id ? { ...s, ...to } : s));
    forecasts.track(sessions);
  };
  const start = (id: string, cwd: string) => {
    sessions = [...sessions, { id, cwd, state: "running", startedAt: 0 }];
    forecasts.track(sessions);
  };
  return { forecasts, failed, said, archive, change, start };
}

describe("which sessions' work would conflict", () => {
  it("marks both sessions when their folders change the same lines, committed or not, and clears when one gives way", async () => {
    const [main, a, b] = repo("a", "b") as [string, string, string];
    const { forecasts, said, failed } = setup({ "1": a, "2": b, "3": main });
    writeFileSync(join(a, "needs-you.ts"), "one\nA\nthree\n");
    forecasts.turnEnded("1");
    await new Promise((r) => setTimeout(r, 100));
    await said({});
    // Not committed in one, committed in the other, and a new file both made.
    writeFileSync(join(b, "needs-you.ts"), "one\nB\nthree\n");
    git(b, "commit", "-q", "-am", "b");
    writeFileSync(join(a, "new.ts"), "a\n");
    writeFileSync(join(b, "new.ts"), "b\n");
    forecasts.turnEnded("2");
    await said({
      "1": [{ session: "2", files: ["needs-you.ts", "new.ts"] }],
      "2": [{ session: "1", files: ["needs-you.ts", "new.ts"] }],
    });
    writeFileSync(join(a, "needs-you.ts"), "one\nB\nthree\n");
    rmSync(join(a, "new.ts"));
    forecasts.turnEnded("1");
    await said({});
    expect(failed).not.toHaveBeenCalled();
  });

  it("leaves edits to different files and to different lines of one file alone", async () => {
    const [, a, b] = repo("a", "b") as [string, string, string];
    const { forecasts, said, failed } = setup({ "1": a, "2": b });
    writeFileSync(join(a, "needs-you.ts"), "ONE\ntwo\nthree\n");
    writeFileSync(join(b, "needs-you.ts"), "one\ntwo\nTHREE\n");
    writeFileSync(join(b, "sidebar.ts"), "b\n");
    forecasts.turnEnded("1");
    await new Promise((r) => setTimeout(r, 200));
    await said({});
    expect(failed).not.toHaveBeenCalled();
  });

  it("doesn't count a generated file, compare sessions that share a folder, or a session that only reads", async () => {
    const [main, a, b] = repo("a", "b") as [string, string, string];
    const { forecasts, said } = setup({ "1": a, "2": a, "3": main, "4": b }, { "4": { readOnly: true } });
    writeFileSync(join(a, "schema.ts"), "a\n");
    writeFileSync(join(main, "schema.ts"), "main\n");
    writeFileSync(join(a, "sidebar.ts"), "a\n");
    writeFileSync(join(b, "sidebar.ts"), "b\n");
    forecasts.turnEnded("1");
    await new Promise((r) => setTimeout(r, 200));
    await said({});
    // Both sessions of the shared folder conflict with the session in the other one.
    writeFileSync(join(main, "sidebar.ts"), "main\n");
    forecasts.turnEnded("3");
    await said({
      "1": [{ session: "3", files: ["sidebar.ts"] }],
      "2": [{ session: "3", files: ["sidebar.ts"] }],
      "3": [
        { session: "1", files: ["sidebar.ts"] },
        { session: "2", files: ["sidebar.ts"] },
      ],
    });
  });

  it("takes an archived session off the other's row, and keeps repositories apart", async () => {
    const [main, a] = repo("a") as [string, string];
    const other = join(root, "other");
    mkdirSync(other);
    git(other, "init", "-q", "-b", "main");
    writeFileSync(join(other, "sidebar.ts"), "other\n");
    git(other, "add", "--all");
    git(other, "commit", "-q", "-m", "start");
    const { forecasts, said, archive } = setup({ "1": a, "2": main, "3": other });
    writeFileSync(join(a, "sidebar.ts"), "a\n");
    writeFileSync(join(main, "sidebar.ts"), "main\n");
    forecasts.turnEnded("1");
    forecasts.turnEnded("3");
    await said({ "1": [{ session: "2", files: ["sidebar.ts"] }], "2": [{ session: "1", files: ["sidebar.ts"] }] });
    archive("2");
    await said({});
  });

  it("compares at the first list, as after a launch, and again when a session joins or stops being compared", async () => {
    const [main, a] = repo("a") as [string, string];
    writeFileSync(join(a, "sidebar.ts"), "a\n");
    writeFileSync(join(main, "sidebar.ts"), "main\n");
    const { said, change, start } = setup({ "1": a, "2": main });
    const both = { "1": [{ session: "2", files: ["sidebar.ts"] }], "2": [{ session: "1", files: ["sidebar.ts"] }] };
    await said(both);
    start("3", main);
    await said({
      "1": [...both["1"], { session: "3", files: ["sidebar.ts"] }],
      "2": both["2"],
      "3": both["2"],
    });
    // Your own pull request's session, stopped: its folder is no longer compared, and its own line goes too.
    change("2", { own: { organization: "o", repositoryId: "r", repository: "r", source: "b", id: 1, title: "t" } });
    change("2", { state: "stopped" });
    await said({ "1": [{ session: "3", files: ["sidebar.ts"] }], "3": [{ session: "1", files: ["sidebar.ts"] }] });
  });

  it("goes on past a branch with no history in common, and writes nothing new for folders that didn't change", async () => {
    const [main, a, pages] = repo("a", "pages") as [string, string, string];
    git(pages, "checkout", "-q", "--orphan", "gh-pages");
    git(pages, "rm", "-rfq", ".");
    writeFileSync(join(pages, "sidebar.ts"), "pages\n");
    writeFileSync(join(a, "sidebar.ts"), "a\n");
    writeFileSync(join(main, "sidebar.ts"), "main\n");
    git(pages, "add", "--all");
    git(pages, "commit", "-q", "-m", "pages");
    const { forecasts, said, failed } = setup({ "1": a, "2": main, "3": pages });
    await said({ "1": [{ session: "2", files: ["sidebar.ts"] }], "2": [{ session: "1", files: ["sidebar.ts"] }] });
    expect(failed).not.toHaveBeenCalled();
    const objects = () => git(main, "count-objects");
    const before = objects();
    forecasts.turnEnded("1");
    forecasts.turnEnded("2");
    await new Promise((r) => setTimeout(r, 400));
    expect(objects()).toBe(before);
  });

  it("keeps no tree for a repository with one checkout, and takes the lines off when git fails", async () => {
    const [main, a] = repo("a") as [string, string];
    writeFileSync(join(main, "new.ts"), "main\n");
    const alone = setup({ "1": main, "2": main });
    const before = git(main, "count-objects");
    alone.forecasts.turnEnded("1");
    await new Promise((r) => setTimeout(r, 200));
    expect(git(main, "count-objects")).toBe(before);

    writeFileSync(join(a, "new.ts"), "a\n");
    const { forecasts, said, failed } = setup({ "1": a, "2": main });
    await said({ "1": [{ session: "2", files: ["new.ts"] }], "2": [{ session: "1", files: ["new.ts"] }] });
    rmSync(a, { recursive: true });
    forecasts.turnEnded("2");
    await said({});
    expect(failed).toHaveBeenCalledExactlyOnceWith(main, expect.any(Error));
  });

  it("says once why it can't forecast with a git too old for it, and marks no row", async () => {
    const [main, a] = repo("a") as [string, string];
    const real = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
    const bin = join(root, "bin");
    mkdirSync(bin);
    // As git before 2.38 answers: it knows no --write-tree.
    const old = `#!/bin/sh\nfor arg in "$@"; do [ "$arg" = merge-tree ] && { echo "usage: git merge-tree <base-tree> <branch1> <branch2>" >&2; exit 129; }; done\nexec ${real} "$@"\n`;
    writeFileSync(join(bin, "git"), old);
    chmodSync(join(bin, "git"), 0o755);
    vi.stubEnv("PATH", `${bin}${delimiter}${process.env.PATH}`);
    const { forecasts, said, failed } = setup({ "1": a, "2": main });
    writeFileSync(join(a, "sidebar.ts"), "a\n");
    writeFileSync(join(main, "sidebar.ts"), "main\n");
    forecasts.turnEnded("1");
    await vi.waitFor(() => expect(failed).toHaveBeenCalledTimes(1));
    forecasts.turnEnded("2");
    await new Promise((r) => setTimeout(r, 200));
    expect(failed).toHaveBeenCalledExactlyOnceWith(main, expect.any(Error));
    expect(String(failed.mock.calls[0]?.[1])).toMatch(
      /git merge-tree failed .*usage: git merge-tree.*\. A merge forecast needs git 2\.38 or newer$/,
    );
    await said({});
  });
});
