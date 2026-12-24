// What keeps a worktree when its session is archived: work that would go with the folder, and programs that run in it
// (decision 0085). It only reads. No Electron import, so tests use real folders and processes.

import { execFile } from "node:child_process";
import { lstatSync, readdirSync, readFileSync, readlinkSync, statSync } from "node:fs";
import { join, sep } from "node:path";
import { git } from "@moonvane/core/diff";
import { branchIn, workLeftIn } from "../sessions/work-left.js";

/** How long an ended session's own programs get to exit. */
const EXIT_MS = 3_000;
const LOOK_MS = 200;
/** Room for every process of a busy computer. */
const MAX_OUTPUT = 16 * 1024 * 1024;

/** Ignored files that tools write again by themselves; any other could be the only copy of something typed by hand. */
const WRITTEN_AGAIN = /(?:\.log|\.tsbuildinfo|\.eslintcache|\.DS_Store)$/;

const counted = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

/** Whether `path` is `dir` or in it. Both as on disk. */
export const isIn = (dir: string, path: string): boolean => path === dir || path.startsWith(dir + sep);

/** The branch in the worktree `dir` of `repository`, or, in words, what would be lost or left without it. */
export async function keptBy(dir: string, repository: string): Promise<{ branch: string } | { stays: string }> {
  const branch = await branchIn(dir);
  // The branch is what keeps the commits, and what brings the folder back.
  if (!branch) return { stays: "it is on no branch, so its commits could be lost" };
  const left = await workLeftIn(dir);
  const work = [
    left.files > 0 && `${counted(left.files, "file")} not committed`,
    left.commits > 0 && `${counted(left.commits, "commit")} not pushed`,
  ].filter(Boolean);
  if (work.length > 0) return { stays: work.join(", ") };
  const [first, ...others] = await onlyHere(dir, repository);
  if (first === undefined) return { branch: branch.name };
  const more = others.length > 0 ? ` and ${others.length} more` : "";
  return { stays: `git ignores ${first}${more}, and the repository's folder has no such copy` };
}

/**
 * The files git ignores in `dir` that `repository` doesn't have just so in its own folder, such as a `.env` somebody
 * filled in. Not what is in a folder that is ignored as a whole, as `node_modules` and `dist` are: those get built again.
 */
async function onlyHere(dir: string, repository: string): Promise<string[]> {
  const listed = await git(
    dir,
    ["status", "--porcelain", "-z", "--ignored=matching", "--untracked-files=all", "--no-renames"],
    { GIT_OPTIONAL_LOCKS: "0" },
  );
  return listed
    .split("\0")
    .filter((entry) => entry.startsWith("!! ") && !entry.endsWith("/"))
    .map((entry) => entry.slice(3))
    .filter((path) => {
      const file = lstatSync(join(dir, path));
      // A link holds nothing itself, such as a `node_modules` that points to the repository's.
      return file.isFile() && !WRITTEN_AGAIN.test(path) && !sameFile(join(dir, path), join(repository, path));
    });
}

function sameFile(a: string, b: string): boolean {
  const other = statSync(b, { throwIfNoEntry: false });
  return !!other?.isFile() && other.size === statSync(a).size && readFileSync(a).equals(readFileSync(b));
}

/** The programs that still run in `dir` once those that were ending have had time to, such as `node (4123)`. */
export async function runningIn(dir: string): Promise<string[]> {
  for (const until = Date.now() + EXIT_MS; ; ) {
    const running = (await processes()).filter(({ cwd }) => isIn(dir, cwd));
    if (running.length === 0 || Date.now() >= until) return running.map(({ name, pid }) => `${name} (${pid})`);
    await new Promise((done) => setTimeout(done, LOOK_MS));
  }
}

type Process = { pid: number; name: string; cwd: string };

/** This user's processes and the folder each is in. Linux has them as files; a Mac comes with `lsof`. */
async function processes(): Promise<Process[]> {
  if (process.platform !== "linux") return inLsof(await lsof());
  return readdirSync("/proc").flatMap((pid) => {
    if (!/^\d+$/.test(pid)) return [];
    try {
      const name = readFileSync(`/proc/${pid}/comm`, "utf8").trim();
      return [{ pid: Number(pid), name, cwd: readlinkSync(`/proc/${pid}/cwd`) }];
    } catch (err) {
      // One that has ended meanwhile, or that is another user's.
      if (["ENOENT", "ESRCH", "EACCES", "EPERM"].includes((err as NodeJS.ErrnoException).code ?? "")) return [];
      throw err;
    }
  });
}

function lsof(): Promise<string> {
  return new Promise((done, fail) => {
    const opts = { encoding: "utf8", maxBuffer: MAX_OUTPUT, timeout: 10_000 } as const;
    execFile("lsof", ["-w", "-d", "cwd", "-F", "pcn"], opts, (err, out) => {
      // It exits with 1 when there is one process it may not read.
      if (err && err.code !== 1) fail(new Error(`lsof couldn't list what runs there: ${err.message}`));
      else done(out);
    });
  });
}

/** `lsof -F pcn` prints a line per field: `p` and `c` start a process, `n` is its folder. */
function inLsof(out: string): Process[] {
  const found: Process[] = [];
  let pid = 0;
  let name = "";
  for (const line of out.split("\n")) {
    if (line.startsWith("p")) pid = Number(line.slice(1));
    else if (line.startsWith("c")) name = line.slice(1);
    else if (line.startsWith("n")) found.push({ pid, name, cwd: line.slice(1) });
  }
  return found;
}
