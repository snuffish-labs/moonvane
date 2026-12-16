// Handoffs between phases (plan M4, HO1a; decision 0017): what Klådler checks itself, and the file in the repository's
// `docs/handoffs/`, ignored through `.git/info/exclude` so Klådler never edits a file the user commits. No Electron
// import: main asks the fork for the outline and passes it in.

import { execFile } from "node:child_process";
import { appendFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  type Handoff,
  type HandoffChecks,
  type HandoffOutline,
  handoffMarkdown,
  outlineOf,
  readHandoff,
} from "@kladler/core";

/** A handoff as it was saved, with the file's absolute path. */
export type WrittenHandoff = Handoff & { file: string };

/** Where handoffs go in a repository, and the line that keeps git from seeing them. */
const FOLDER = join("docs", "handoffs");
const EXCLUDE = "/docs/handoffs/";

/** The handoff process's answer, checked where it enters main: the outline, or its error thrown. */
export function handoffReplyOf(value: unknown): HandoffOutline {
  const v = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  if (v.type === "failed" && typeof v.error === "string") throw new Error(v.error);
  if (v.type !== "written") throw new Error("Claude's handoff answered with something that is not one");
  return outlineOf(v.outline);
}

/** Runs git in `cwd`: its output, or null when it exits 1 (git's "there is none"); any other failure throws. */
function git(cwd: string, args: string[]): Promise<string | null> {
  return new Promise((resolve, reject) => {
    execFile("git", ["-C", cwd, ...args], { encoding: "utf8" }, (err, out, stderr) => {
      if (!err) resolve(out.trim());
      else if (err.code === 1 && !stderr.trim()) resolve(null);
      else reject(new Error(`git ${args[0]} failed in ${cwd}: ${stderr.trim() || err.message}`));
    });
  });
}

/** How full the session's context was at its last answer, from its transcript; null when it has none yet. */
function contextTokens(transcript: string): number | null {
  let tokens: number | null = null;
  for (const l of transcript.split("\n")) {
    if (!l.includes('"usage"')) continue;
    let rec: { type?: unknown; isSidechain?: unknown; message?: { usage?: unknown } };
    try {
      rec = JSON.parse(l);
    } catch {
      // The line Claude Code is writing right now.
      continue;
    }
    const u = rec.message?.usage as Record<string, unknown> | undefined;
    // A subagent's turns are in the transcript too, but not in the session's context.
    if (rec.type !== "assistant" || rec.isSidechain === true || typeof u !== "object" || u === null) continue;
    const n = (k: string) => (typeof u[k] === "number" ? (u[k] as number) : 0);
    tokens = n("input_tokens") + n("cache_creation_input_tokens") + n("cache_read_input_tokens") + n("output_tokens");
  }
  return tokens;
}

/** Klådler's checks of the session's folder and its transcript (the file's text), done here, not asked of Claude. */
export async function handoffChecks(cwd: string, transcript: string): Promise<HandoffChecks> {
  const [branch, commit, status] = await Promise.all([
    git(cwd, ["symbolic-ref", "--short", "-q", "HEAD"]),
    git(cwd, ["rev-parse", "--short", "-q", "--verify", "HEAD"]),
    git(cwd, ["status", "--porcelain"]),
  ]);
  const uncommitted = (status ?? "").split("\n").filter(Boolean).length;
  return { branch, commit, uncommitted, tokens: contextTokens(transcript) };
}

/** A folder name from a title: `Checkout rewrite` is `checkout-rewrite`. */
function slug(title: string): string {
  const s = title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  return s || "session";
}

/** Adds the handoff folder to the repository's own ignore list, unless it is there. */
async function exclude(root: string): Promise<void> {
  const file = await git(root, ["rev-parse", "--path-format=absolute", "--git-path", "info/exclude"]);
  if (!file) throw new Error(`git can't say where ${root} keeps its ignore list`);
  let text = "";
  try {
    text = await readFile(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    await mkdir(dirname(file), { recursive: true });
  }
  if (text.split("\n").some((l) => l.trim() === EXCLUDE)) return;
  await appendFile(file, `${text && !text.endsWith("\n") ? "\n" : ""}${EXCLUDE}\n`);
}

/** Saves `outline` over the one in the handoff `file`, keeping its title, phases and checks, and reads the file back. */
export async function editHandoff(file: string, outline: HandoffOutline): Promise<WrittenHandoff> {
  const handoff = readHandoff(await readFile(file, "utf8"));
  await writeFile(file, handoffMarkdown({ ...handoff, outline }));
  return { ...readHandoff(await readFile(file, "utf8")), file };
}

/**
 * Saves a handoff in `docs/handoffs/<title as a slug>/<from>-to-<to>.md` at the root of `cwd`'s repository, the next
 * after any already there, and reads the file back. Rejects for a folder outside git: there is nowhere to keep it.
 */
export async function saveHandoff(
  cwd: string,
  title: string,
  outline: HandoffOutline,
  checks: HandoffChecks,
): Promise<WrittenHandoff> {
  const root = await git(cwd, ["rev-parse", "--show-toplevel"]).catch((err: Error) => {
    throw new Error(`Handoffs are kept in a git repository: ${err.message}`);
  });
  if (!root) throw new Error(`git can't say which repository ${cwd} is in`);
  const folder = join(root, FOLDER, slug(title));
  await mkdir(folder, { recursive: true });
  const ends = (await readdir(folder)).map((f) => /^\d+-to-(\d+)\.md$/.exec(f)?.[1]).filter((n) => n !== undefined);
  const from = Math.max(1, ...ends.map(Number));
  const file = join(folder, `${from}-to-${from + 1}.md`);
  await exclude(root);
  await writeFile(file, handoffMarkdown({ title, from, to: from + 1, outline, checks }), { flag: "wx" });
  return { ...readHandoff(await readFile(file, "utf8")), file };
}
