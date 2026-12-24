import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CloudSession, Pushed } from "../../../src/main/cloud/cloud-sessions.js";
import { CLOUD_WATCH_MS, CloudWatch, readPushed } from "../../../src/main/cloud/cloud-watch.js";

let root: string;
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "moonvane-cloud-watch-")));
});
afterEach(() => {
  vi.useRealTimers();
  rmSync(root, { recursive: true, force: true });
});

const BRANCH = "claude/csv-export";
const identity = ["-c", "user.name=Test", "-c", "user.email=test@example.com"];
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, ...identity, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();

/** A commit in `cwd` made at `at`, in seconds, which changes one file. */
function commit(cwd: string, subject: string, at: number) {
  writeFileSync(join(cwd, "a.txt"), `${subject}\n`);
  git(cwd, "add", ".");
  const date = `@${at} +0000`;
  execFileSync("git", ["-C", cwd, ...identity, "commit", "-q", "-m", subject], {
    env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
  });
}

/**
 * A repository as GitHub has it, the folder on this computer that was cloned from it, and the clone claude.ai works
 * in, which pushes.
 */
function repositories() {
  const origin = join(root, "origin.git");
  const work = join(root, "work");
  const cloud = join(root, "cloud");
  git(root, "init", "-q", "-b", "main", work);
  commit(work, "First", 100);
  git(root, "clone", "-q", "--bare", work, origin);
  git(work, "remote", "add", "origin", origin);
  git(work, "fetch", "-q", "origin");
  git(root, "clone", "-q", origin, cloud);
  const session = { folder: work, branch: BRANCH, from: "main", pushed: null };
  return { origin, work, cloud, session };
}

describe("readPushed", () => {
  it("has nothing before the first push", async () => {
    expect(await readPushed(repositories().session)).toBeNull();
  });

  it("counts the commits GitHub's start branch lacks, and gives the newest one's first line and time", async () => {
    const { cloud, work, session } = repositories();
    // The start branch moved on GitHub since this folder fetched it, and the cloud started from there.
    commit(cloud, "Someone else's work", 200);
    git(cloud, "push", "-q", "origin", "main");
    git(cloud, "checkout", "-q", "-b", BRANCH);
    commit(cloud, "Add the CSV writer", 300);
    git(cloud, "push", "-q", "origin", BRANCH);
    const first = await readPushed(session);
    expect(first).toEqual({
      sha: git(cloud, "rev-parse", "HEAD"),
      commits: 1,
      subject: "Add the CSV writer",
      at: 300_000,
    });
    // The folder's own branch and files are as they were.
    expect(git(work, "log", "-1", "--format=%s")).toBe("First");

    commit(cloud, "Export the report list as CSV\n\nWith tests.", 400);
    git(cloud, "push", "-q", "origin", BRANCH);
    const second = await readPushed({ ...session, pushed: first });
    expect(second).toMatchObject({ commits: 2, subject: "Export the report list as CSV", at: 400_000 });
    // Nothing new is the same news.
    expect(await readPushed({ ...session, pushed: second })).toBe(second);
  });

  it("can't count where the folder didn't know the start branch", async () => {
    const { cloud, session } = repositories();
    git(cloud, "checkout", "-q", "-b", BRANCH);
    commit(cloud, "Add the CSV writer", 300);
    git(cloud, "push", "-q", "origin", BRANCH);
    expect(await readPushed({ ...session, from: null })).toMatchObject({
      commits: null,
      subject: "Add the CSV writer",
    });
  });

  it("keeps what the branch had once it is gone from GitHub", async () => {
    const { cloud, session } = repositories();
    git(cloud, "checkout", "-q", "-b", BRANCH);
    commit(cloud, "Add the CSV writer", 300);
    git(cloud, "push", "-q", "origin", BRANCH);
    const pushed = await readPushed(session);
    git(cloud, "push", "-q", "origin", "--delete", BRANCH);
    expect(await readPushed({ ...session, pushed })).toBe(pushed);
  });

  it("says why when GitHub can't be read", async () => {
    const { origin, work, session } = repositories();
    rmSync(origin, { recursive: true });
    await expect(readPushed(session)).rejects.toThrow(`git ls-remote failed in ${work}: `);
  });
});

describe("CloudWatch", () => {
  const session = (id: string): CloudSession => ({
    ...{ id, name: id, task: id, repository: "acme/shop-web", folder: "/work/shop-web" },
    ...{ branch: `claude/${id}`, from: "main", openedAt: 1, pushed: null },
  });
  const news: Pushed = { sha: "3f9c2a1", commits: 2, subject: "Add the CSV writer", at: 300_000 };

  function watching(rows: CloudSession[]) {
    const read = vi.fn(async (_: CloudSession): Promise<Pushed | null> => news);
    const saw = vi.fn(async () => undefined);
    const failed = vi.fn();
    const watch = new CloudWatch({ sessions: () => rows, read, saw, failed });
    return { watch, read, saw, failed };
  }

  it("reads GitHub for each row when asked, and again every minute for as long as there is a row", async () => {
    vi.useFakeTimers();
    const rows = [session("a"), session("b")];
    const { watch, read, saw } = watching(rows);
    await watch.look();
    expect(saw.mock.calls).toEqual([
      ["a", news],
      ["b", news],
    ]);
    await vi.advanceTimersByTimeAsync(CLOUD_WATCH_MS - 1);
    expect(read).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(read).toHaveBeenCalledTimes(4);
    // Asked in between, as when the window comes to the front: the minute starts over.
    await vi.advanceTimersByTimeAsync(CLOUD_WATCH_MS / 2);
    await watch.look();
    await vi.advanceTimersByTimeAsync(CLOUD_WATCH_MS - 1);
    expect(read).toHaveBeenCalledTimes(6);

    rows.length = 0;
    await vi.advanceTimersByTimeAsync(1);
    await vi.advanceTimersByTimeAsync(CLOUD_WATCH_MS * 3);
    expect(read).toHaveBeenCalledTimes(6);
  });

  it("puts a read that fails on its row, and reads the others", async () => {
    const { watch, read, saw, failed } = watching([session("a"), session("b")]);
    const offline = new Error("git ls-remote failed in /work/shop-web: Could not resolve host: github.com");
    read.mockRejectedValueOnce(offline);
    await watch.look();
    expect(failed).toHaveBeenCalledExactlyOnceWith("a", offline);
    expect(saw).toHaveBeenCalledExactlyOnceWith("b", news);
  });

  it("reads once more after the read under way, however often it was asked meanwhile", async () => {
    const { watch, read } = watching([session("a")]);
    let answer: (pushed: Pushed | null) => void = () => undefined;
    read.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const first = watch.look();
    void watch.look();
    void watch.look();
    answer(null);
    await first;
    expect(read).toHaveBeenCalledTimes(2);
  });
});
