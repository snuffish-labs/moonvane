// A copy of a folder's git index in which git has noted which files are unchanged. Git reads a file again whenever it was
// written in the same second as the index, which after a checkout can be every file, until a git that may lock the index
// notes what it found. MoonVane's own reads never lock the user's, so without a copy each of them would read all again.

import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { copyIndex } from "./diff.js";
import { git } from "./git.js";

/** A copy, of the index as `by` tells it. The file goes once a newer one took its place and nobody reads it. */
type Kept = { by: string; file: string; ready: Promise<unknown>; readers: number };

const kept = new Map<string, Kept>();
let folder: string | undefined;
let made = 0;

/** A new file in a folder of this process, which goes when the process ends. */
function newFile(): string {
  if (folder === undefined || !existsSync(folder)) {
    const mine = mkdtempSync(join(tmpdir(), "moonvane-index-"));
    process.once("exit", () => rmSync(mine, { recursive: true, force: true }));
    folder = mine;
  }
  made += 1;
  return join(folder, String(made));
}

/** The index of the checkout `cwd` is in, from git's own files; undefined where there is none, as before the first `add`. */
function indexOf(cwd: string): string | undefined {
  if (!existsSync(cwd)) return undefined;
  // Git goes up from where a link leads, which can be another repository than the one the link is in.
  for (let at = realpathSync(cwd); ; at = dirname(at)) {
    const dotGit = join(at, ".git");
    if (existsSync(dotGit)) {
      const named = statSync(dotGit).isFile() && /^gitdir: (.+)$/m.exec(readFileSync(dotGit, "utf8"))?.[1];
      const index = join(named ? resolve(at, named.trim()) : dotGit, "index");
      return existsSync(index) ? index : undefined;
    }
    if (dirname(at) === at) return undefined;
  }
}

async function refresh(cwd: string, index: string, file: string): Promise<void> {
  await copyIndex(index, file);
  // Without the hook a repository can have for a changed index, since the user's didn't change. Quiet about files that
  // changed or conflict: those are what the reader asks for, not a failure.
  await git(cwd, ["-c", "core.hooksPath=/dev/null", "update-index", "-q", "--unmerged", "--refresh"], {
    GIT_INDEX_FILE: file,
  });
}

/**
 * What `read` finds with the environment it gets for its git: one that takes no lock, so it is never in the way of a
 * git command Claude runs, and that has git go by the copy.
 */
export async function withKeptIndex<T>(cwd: string, read: (env: NodeJS.ProcessEnv) => Promise<T>): Promise<T> {
  const env = { GIT_OPTIONAL_LOCKS: "0" };
  const index = indexOf(cwd);
  const now = index && statSync(index, { bigint: true, throwIfNoEntry: false });
  // A copy refreshed in the second the files were written in would be no better than the index itself.
  if (!index || !now || BigInt(Date.now()) / 1000n <= now.mtimeMs / 1000n) return read(env);
  const by = [index, now.mtimeNs, now.size, now.ino].join(" ");
  const was = kept.get(cwd);
  // The system may clean its temporary files meanwhile, and git takes an index that is gone for an empty one.
  const isThere = was?.by === by && (was.readers > 0 || existsSync(was.file));
  const mine = isThere ? was : keep(cwd, index, by);
  mine.readers += 1;
  try {
    await mine.ready;
    return await read({ ...env, GIT_INDEX_FILE: mine.file });
  } catch (err) {
    // One that couldn't be made is made again at the next read.
    if (kept.get(cwd) === mine) kept.delete(cwd);
    throw err;
  } finally {
    mine.readers -= 1;
    await dropUnread(cwd, mine);
    if (was) await dropUnread(cwd, was);
  }
}

function keep(cwd: string, index: string, by: string): Kept {
  const file = newFile();
  const its = { by, file, ready: refresh(cwd, index, file), readers: 0 };
  kept.set(cwd, its);
  return its;
}

async function dropUnread(cwd: string, one: Kept): Promise<void> {
  if (one.readers === 0 && kept.get(cwd) !== one) await rm(one.file, { force: true });
}
