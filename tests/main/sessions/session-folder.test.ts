import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { STEERED_FLAG, type StoredSession, TURN_FLAG, type TurnEnd } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { lastResult, remoteKind, sessionFolder, worksIn } from "../../../src/main/sessions/session-folder.js";

let root: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "moonvane-folder-")));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const past = (sessionId: string, cwd: string, lastModified: number): StoredSession => ({
  sessionId,
  title: `Session ${sessionId}`,
  cwd,
  lastModified,
  gitBranch: null,
});
const said = (role: "user" | "assistant", content: string[], end?: TurnEnd): UIMessage => ({
  id: content.join(),
  role,
  parts: content.map((c) => ({ type: "text", content: c })),
  ...(end ? { metadata: { [TURN_FLAG]: { startedAt: 1, endedAt: 2, end } } } : {}),
});
const NO_GIT = { branch: null, uncommitted: 0, files: [] };
const none = { sessions: async () => [], conversation: vi.fn(async () => []) };
const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args]);

describe("sessionFolder", () => {
  it("counts the folder's earlier sessions without those left out, and reads the newest one's result", async () => {
    const link = join(root, "link");
    const real = join(root, "real");
    mkdirSync(real);
    symlinkSync(real, link);
    const read = {
      sessions: vi.fn(async () => [
        past("old", real, 1),
        past("open", real, 9),
        past("similar", root, 8),
        past("new", link, 5),
      ]),
      conversation: vi.fn(async () => [
        said("user", ["Round it"], "stopped"),
        said("assistant", ["On it."]),
        said("user", ["Go on"], "done"),
        said("assistant", ["Reading the cart.", "The total is rounded once.\n\nThree files changed."]),
      ]),
    };
    expect(await sessionFolder(link, ["open"], read)).toEqual({
      ...NO_GIT,
      earlier: 2,
      last: { sessionId: "new", title: "Session new", at: 5, result: "The total is rounded once.", end: "done" },
    });
    expect(read.sessions).toHaveBeenCalledWith(realpathSync(real));
    expect(read.conversation).toHaveBeenCalledWith("new");
  });

  it("names the branch and the first files not committed, from a link to a folder inside the repository too", async () => {
    git("init", "--quiet", "--initial-branch=trunk");
    const src = join(root, "src");
    mkdirSync(src);
    for (const name of ["a", "b", "c", "d"]) writeFileSync(join(src, `${name}.ts`), "");
    const outside = mkdtempSync(join(tmpdir(), "moonvane-link-"));
    onTestFinished(() => rmSync(outside, { recursive: true, force: true }));
    const link = join(outside, "src");
    symlinkSync(src, link);
    for (const cwd of [src, link]) {
      expect(await sessionFolder(cwd, [], none)).toEqual({
        branch: "trunk",
        uncommitted: 4,
        files: ["a.ts", "b.ts", "c.ts"],
        earlier: 0,
        last: null,
      });
    }
    expect(none.conversation).not.toHaveBeenCalled();
  });

  it("says why the part that couldn't be read wasn't, beside what the other found", async () => {
    git("init", "--quiet", "--initial-branch=trunk");
    const refuse = () => Promise.reject(new Error("No permission"));
    expect(await sessionFolder(root, [], { ...none, sessions: refuse })).toMatchObject({
      branch: "trunk",
      last: null,
      sessionsError: "No permission",
    });
    const sessions = async () => [past("p", root, 1)];
    expect(await sessionFolder(root, [], { sessions, conversation: refuse })).toMatchObject({
      earlier: 1,
      last: { sessionId: "p", result: null, end: null },
      sessionsError: "No permission",
    });
    rmSync(join(root, ".git"), { recursive: true });
    writeFileSync(join(root, ".git"), "gitdir: /nowhere");
    expect(await sessionFolder(root, [], { ...none, sessions })).toMatchObject({
      branch: null,
      gitError: expect.stringMatching(/git/),
      last: { sessionId: "p" },
    });
  });
});

describe("lastResult", () => {
  it("reads the words and the end from the last turn only, with what you sent into it", () => {
    const earlier = [said("user", ["Round it"], "done"), said("assistant", ["Rounded."])];
    expect(lastResult([...earlier, said("user", ["Go on"], "stopped")])).toEqual({ result: null, end: "stopped" });
    // A `! <cmd>` run asks Claude nothing, so it has no end.
    expect(lastResult([...earlier, said("user", ["! ls"])])).toEqual({ result: null, end: null });
    const steered = { ...said("user", ["And the VAT"]), metadata: { [STEERED_FLAG]: true } };
    expect(lastResult([...earlier, steered])).toEqual({ result: "Rounded.", end: "done" });
  });
});

describe("worksIn", () => {
  it.each([
    ["https://dev.azure.com/shop/Payments/_git/shop-web", "Azure DevOps"],
    ["git@ssh.dev.azure.com:v3/shop/Payments/shop-web", "Azure DevOps"],
    ["https://shop.visualstudio.com/Payments/_git/shop-web", "Azure DevOps"],
    ["shop@vs-ssh.visualstudio.com:v3/shop/Payments/shop-web", "Azure DevOps"],
    ["https://someone:secret@github.com/shop/shop-web.git", "GitHub"],
    ["git@github.com:shop/shop-web.git", "GitHub"],
    ["ssh://git@git.example.com:2222/shop/shop-web.git", "git.example.com"],
    ["https://notgithub.com/shop/shop-web.git", "notgithub.com"],
    ["/srv/git/shop-web.git", null],
    ["file:///srv/git/shop-web.git", null],
    ["C:/git/shop-web.git", null],
  ])("knows what kind of place %s is", (address, kind) => {
    expect(remoteKind(address)).toBe(kind);
  });

  it("reads the folder's branch and its origin, which it may not have", async () => {
    expect(await worksIn(root)).toEqual({ folder: root, branch: null, remote: null });
    git("init", "-q", "-b", "main");
    git("remote", "add", "upstream", "https://github.com/shop/shop-web.git");
    expect(await worksIn(root)).toEqual({ folder: root, branch: "main", remote: null });
    git("remote", "add", "origin", "https://dev.azure.com/shop/Payments/_git/shop-web");
    expect(await worksIn(root)).toEqual({ folder: root, branch: "main", remote: "Azure DevOps" });
  });

  it("says why when git can't be read", async () => {
    writeFileSync(join(root, ".git"), "gitdir: /nowhere");
    // What git calls it differs between versions.
    expect(await worksIn(root)).toEqual({
      ...{ folder: root, branch: null, remote: null },
      error: expect.stringMatching(/^git (branch|remote) failed in .+: fatal: .+/),
    });
  });
});
