import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LOOKED_MS, Looked } from "../../../src/main/sessions/looked.js";
import { Reviews } from "../../../src/main/sessions/review.js";
import type { SessionInfo, SinceLooked } from "../../../src/main/sessions/sessions.js";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...args], {
    encoding: "utf8",
  });

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "moonvane-looked-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function repo(name: string): string {
  const cwd = mkdtempSync(join(root, name));
  git(cwd, "init", "-q", "-b", "main");
  writeFileSync(join(cwd, "a.txt"), "a\n");
  git(cwd, "add", "--all");
  git(cwd, "commit", "-q", "-m", "start");
  return cwd;
}

/** Sessions by id in their folders, the real Reviews under them, and a clock the test moves. */
async function setup(folders: Record<string, string>, more: Partial<SessionInfo> = {}) {
  const sessions = Object.entries(folders).map(
    ([id, cwd]): SessionInfo => ({ id, cwd, state: "running", startedAt: 0, ...more }),
  );
  const reviews = new Reviews();
  for (const s of sessions) await reviews.track(s.id, s.cwd);
  const rows = new Map<string, SinceLooked>();
  const failed = vi.fn();
  const kept: string[] = [];
  const noted: string[] = [];
  const counts: string[] = [];
  const saw: [id: string, at: number][] = [];
  let now = 0;
  const looked = new Looked({
    sessions: () => sessions,
    onScreenWith: (id) => [id],
    keep: (id) => reviews.lookedAway(id).then(() => void kept.push(id)),
    count: (id) => {
      counts.push(id);
      return reviews.sinceLooked(id);
    },
    note: (id, since) => {
      noted.push(id);
      if (since) rows.set(id, since);
      else rows.delete(id);
    },
    saw: (id, at) => void saw.push([id, at]),
    failed,
    now: () => now,
  });
  looked.track(sessions);
  const wait = (ms: number) => void (now += ms);
  /** What the rows say once the reads asked for so far are done. */
  const said = async (expected: Record<string, Omit<SinceLooked, "at">>) =>
    vi.waitFor(() =>
      expect(Object.fromEntries([...rows].map(([id, { at: _, ...count }]) => [id, count]))).toEqual(expected),
    );
  /** When each row's count began. */
  const began = () => Object.fromEntries([...rows].map(([id, since]) => [id, since.at]));
  /** Resolves once the folders of `ids` have been kept, in that order, since the start. */
  const keeps = (...ids: string[]) => vi.waitFor(() => expect(kept).toEqual(ids));
  return { looked, sessions, failed, wait, said, began, keeps, saw, noted, counts };
}

describe("what changed since you looked", () => {
  it("counts a session's changes at each turn's end, from when it was first seen", async () => {
    const cwd = repo("work");
    const { looked, said } = await setup({ "1": cwd });
    writeFileSync(join(cwd, "a.txt"), "b\n");
    looked.turnEnded("1");
    await said({ "1": { added: 1, removed: 1, turns: 1 } });
    writeFileSync(join(cwd, "new.txt"), "1\n2\n");
    looked.turnEnded("1");
    await said({ "1": { added: 3, removed: 1, turns: 2 } });
  });

  it("says when a count began: the session was first seen, or you looked away", async () => {
    const cwd = repo("work");
    const { looked, wait, said, began, keeps } = await setup({ "1": cwd });
    wait(5000);
    writeFileSync(join(cwd, "a.txt"), "b\n");
    looked.turnEnded("1");
    await said({ "1": { added: 1, removed: 1, turns: 1 } });
    expect(began()).toEqual({ "1": 0 });
    looked.look("1");
    wait(LOOKED_MS);
    looked.look(null);
    await keeps("1");
    wait(1000);
    writeFileSync(join(cwd, "new.txt"), "1\n");
    looked.turnEnded("1");
    await said({ "1": { added: 1, removed: 0, turns: 1 } });
    expect(began()).toEqual({ "1": 5000 + LOOKED_MS });
  });

  it("says nothing of a session that changed no line", async () => {
    const { looked, said, failed, noted } = await setup({ "1": repo("work") });
    looked.turnEnded("1");
    await vi.waitFor(() => expect(noted).toEqual(["1"]));
    await said({});
    expect(failed).not.toHaveBeenCalled();
  });

  it("counts from where you stopped looking: another session shown, or the window out of focus", async () => {
    const [a, b] = [repo("a"), repo("b")];
    const { looked, wait, said, keeps } = await setup({ "1": a, "2": b });
    writeFileSync(join(a, "a.txt"), "b\n");
    looked.turnEnded("1");
    await said({ "1": { added: 1, removed: 1, turns: 1 } });
    // Looking doesn't take the count away: it is what Review shows next.
    looked.look("1");
    wait(LOOKED_MS);
    await said({ "1": { added: 1, removed: 1, turns: 1 } });
    looked.look("2");
    await said({});
    await keeps("1");
    writeFileSync(join(a, "new.txt"), "1\n");
    looked.turnEnded("1");
    await said({ "1": { added: 1, removed: 0, turns: 1 } });
    wait(LOOKED_MS);
    looked.look(null);
    await keeps("1", "2");
    writeFileSync(join(b, "a.txt"), "a\nb\n");
    looked.turnEnded("2");
    await said({ "1": { added: 1, removed: 0, turns: 1 }, "2": { added: 1, removed: 0, turns: 1 } });
  });

  it("keeps the count as it was while you watch a session, and starts from nothing when you leave", async () => {
    const cwd = repo("work");
    const { looked, wait, said, keeps } = await setup({ "1": cwd, "2": cwd, "3": repo("other") });
    writeFileSync(join(cwd, "a.txt"), "b\n");
    looked.turnEnded("1");
    const first = { added: 1, removed: 1, turns: 1 };
    await said({ "1": first, "2": { ...first, turns: 0 } });
    looked.look("1");
    wait(LOOKED_MS);
    writeFileSync(join(cwd, "new.txt"), "1\n2\n");
    looked.turnEnded("1");
    // The session beside it in the folder isn't watched, so it counts on.
    await said({ "1": first, "2": { added: 3, removed: 1, turns: 0 } });
    looked.look("3");
    await keeps("1");
    writeFileSync(join(cwd, "new.txt"), "1\n");
    looked.turnEnded("1");
    await said({ "1": { added: 0, removed: 1, turns: 1 }, "2": { added: 2, removed: 1, turns: 0 } });
  });

  it("says when you looked at a session, once you leave it or MoonVane quits, and not for one passed by", async () => {
    const { looked, wait, saw } = await setup({ "1": repo("a"), "2": repo("b") });
    looked.look("1");
    wait(LOOKED_MS);
    looked.look("2");
    expect(saw).toEqual([["1", LOOKED_MS]]);
    wait(LOOKED_MS - 1);
    looked.quit();
    expect(saw).toHaveLength(1);
    wait(1);
    looked.quit();
    expect(saw).toEqual([
      ["1", LOOKED_MS],
      ["2", 2 * LOOKED_MS],
    ]);
  });

  it("doesn't count a session passed on the way to another as looked at", async () => {
    const cwd = repo("work");
    const { looked, wait, said } = await setup({ "1": cwd, "2": repo("other") });
    writeFileSync(join(cwd, "a.txt"), "b\n");
    looked.turnEnded("1");
    await said({ "1": { added: 1, removed: 1, turns: 1 } });
    looked.look("1");
    wait(LOOKED_MS - 1);
    looked.look("2");
    looked.turnEnded("1");
    await said({ "1": { added: 1, removed: 1, turns: 2 } });
  });

  it("counts a shared folder for every session in it, each from its own look, with its own turns", async () => {
    const cwd = repo("work");
    const { looked, wait, said } = await setup({ "1": cwd, "2": cwd });
    writeFileSync(join(cwd, "a.txt"), "b\n");
    looked.turnEnded("1");
    await said({ "1": { added: 1, removed: 1, turns: 1 }, "2": { added: 1, removed: 1, turns: 0 } });
    looked.look("2");
    wait(LOOKED_MS);
    looked.look(null);
    await said({ "1": { added: 1, removed: 1, turns: 1 } });
  });

  it("leaves out a read-only session and a folder outside git, and forgets an archived one", async () => {
    const plain = mkdtempSync(join(root, "plain"));
    const { looked, failed, counts } = await setup({ "1": plain });
    writeFileSync(join(plain, "notes.txt"), "1\n");
    looked.turnEnded("1");
    const cwd = repo("work");
    const readOnly = await setup({ "1": cwd }, { readOnly: true });
    writeFileSync(join(cwd, "a.txt"), "b\n");
    readOnly.looked.turnEnded("1");
    const gone = await setup({ "1": cwd });
    gone.looked.track([]);
    gone.looked.turnEnded("1");
    // A count would have begun by now: it is asked for in the same turn of the event loop.
    await new Promise((r) => setTimeout(r, 0));
    expect([counts, readOnly.counts, gone.counts]).toEqual([[], [], []]);
    expect(failed).not.toHaveBeenCalled();
  });

  it("says once that a folder can't be counted, and goes on with the next read", async () => {
    const cwd = repo("work");
    const { looked, failed, said } = await setup({ "1": cwd });
    rmSync(join(cwd, ".git", "HEAD"));
    looked.turnEnded("1");
    looked.turnEnded("1");
    await vi.waitFor(() => expect(failed).toHaveBeenCalledTimes(1));
    expect(failed).toHaveBeenCalledWith("1", expect.any(Error));
    writeFileSync(join(cwd, ".git", "HEAD"), "ref: refs/heads/main\n");
    writeFileSync(join(cwd, "a.txt"), "b\n");
    looked.turnEnded("1");
    await said({ "1": { added: 1, removed: 1, turns: 3 } });
  });
});
