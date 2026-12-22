// Handoffs between phases (plan M4, HO1a; decision 0017): what MoonVane checks itself, and the file in the repository's
// `docs/handoffs/`, ignored through `.git/info/exclude` so MoonVane never edits a file the user commits. No Electron
// import, and no dependency on `src/main/plans/plans.ts` or `src/main/sessions/sessions.ts`.

import { execFile } from "node:child_process";
import { appendFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import type { Pull } from "@moonvane/azure-devops/protocol";
import {
  askAnswerOf,
  type Handoff,
  type HandoffChecks,
  type HandoffOutline,
  handoffMarkdown,
  outlineOf,
  readHandoff,
} from "@moonvane/core/handoff";
import type { PermissionMode } from "@moonvane/core/protocol";
import { readOnlyReplyOf } from "@moonvane/core/read-only";
import type { SessionItem } from "../sessions/sessions.js";
import { lastTestRun, openPull } from "./phase-checks.js";

/** A handoff as it was saved, with the file's absolute path. */
export type WrittenHandoff = Handoff & { file: string };

/**
 * Where a session started from (plan M4, HO1d): the handoff's file, the phase that wrote it, about how many tokens it
 * is, the Claude Code session it came from, and when the new session started from it (ms since the epoch).
 */
export type HandoffLink = { file: string; phase: number; tokens: number; from: string; at: number };

/** What follows a phase's end (plan HO4b), as the page hears it on `phase:next`. */
export type PhaseNext =
  | { from: string; step: "ask" }
  | { from: string; step: "started"; id: string; message: string }
  | { from: string; step: "failed"; error: string; file: string | null };

/** Where handoffs go in a repository, and the line that keeps git from seeing them. */
const FOLDER = join("docs", "handoffs");
const EXCLUDE = "/docs/handoffs/";

/** Approximate token count for a handoff file (~4 characters a token, as the handoff sheet counts). */
export function estimateTokens(text: string): number {
  return Math.round(text.length / 4);
}

/** The read-only host's answer to a handoff request, checked where it enters main: the outline, or its error thrown. */
export function handoffReplyOf(value: unknown): HandoffOutline {
  return outlineOf(readOnlyReplyOf(value).structuredOutput);
}

/** The read-only host's answer to Ask phase N, checked where it enters main; its error thrown. */
export function answerOf(value: unknown): string {
  return askAnswerOf(readOnlyReplyOf(value).result);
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
export function contextTokens(transcript: string): number | null {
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

/**
 * MoonVane's checks of the session's folder and its transcript (the file's text), done here, not asked of Claude. `yours`
 * is the user's own pull requests in Azure DevOps, null while signed out.
 */
export async function handoffChecks(
  cwd: string,
  transcript: string,
  yours: readonly Pull[] | null,
): Promise<HandoffChecks> {
  const [branch, commit, status] = await Promise.all([
    git(cwd, ["symbolic-ref", "--short", "-q", "HEAD"]),
    git(cwd, ["rev-parse", "--short", "-q", "--verify", "HEAD"]),
    git(cwd, ["status", "--porcelain"]),
  ]);
  const uncommitted = (status ?? "").split("\n").filter(Boolean).length;
  const pull = branch ? await openPull(cwd, branch, yours) : null;
  return { branch, commit, uncommitted, tokens: contextTokens(transcript), tests: lastTestRun(transcript), pull };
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

/** The first message of a session started from a handoff: where the handoff is, and the files it says to read first. */
function handoffMessage(handoff: Handoff, file: string, cwd: string): string {
  const intro = `Go on from the handoff the last phase wrote: read ${relative(cwd, file)} first.`;
  const files = handoff.outline.readFirst.map((f) => `- ${f}`).join("\n");
  return files ? `${intro} Then read the files it names:\n\n${files}` : intro;
}

type SessionStarter = {
  start(
    cwd: string,
    mode: PermissionMode | null,
    resume: null,
    title: null,
    model: string | null,
    handoff: HandoffLink,
    item: SessionItem | null,
  ): Promise<string>;
};

/**
 * Start in the handoff sheet (HO1d): a fresh session in `cwd`, not a resumed one, so CLAUDE.md and the settings load
 * again; it keeps the link to the handoff and to the Claude Code session `from` that wrote it, and that one's work item. Resolves with its id
 * and the first message for the page to send, as home's Send does.
 */
export async function startFromHandoff(
  sessions: SessionStarter,
  file: string,
  { cwd, from, item = null }: { cwd: string; from: string; item?: SessionItem | null },
  mode: PermissionMode | null,
  model: string | null,
): Promise<{ id: string; message: string }> {
  const text = await readFile(file, "utf8");
  const handoff = readHandoff(text);
  const link = { file, phase: handoff.from, tokens: estimateTokens(text), from, at: Date.now() };
  const id = await sessions.start(cwd, mode, null, null, model, link, item);
  return { id, message: handoffMessage(handoff, file, cwd) };
}

/**
 * A handoff written before its phase ended (HO4c): its next steps start with the phase's checkboxes still open, as the
 * plan file has them, then Claude's own steps the plan doesn't list (a test it broke, an edit half done). `open` is
 * null outside a plan or once the phase ended.
 */
export function midPhase(outline: HandoffOutline, open: readonly string[] | null): HandoffOutline {
  if (!open || open.length === 0) return outline;
  return { ...outline, next: [...open, ...outline.next.filter((step) => !open.includes(step))] };
}
