// Handoffs between phases (plan M4, HO1a; decision 0017): what Klådler checks itself, and the file in the repository's
// `docs/handoffs/`, ignored through `.git/info/exclude` so Klådler never edits a file the user commits. No Electron
// import: main passes in how to ask the fork, and answers the page's handoff channels with `Handoffs`.

import { execFile } from "node:child_process";
import { appendFile, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";
import type { Pull } from "@kladler/azure-devops/protocol";
import { findTranscript, sessionCwd } from "@kladler/core/cwd";
import {
  type AskRequest,
  type Handoff,
  type HandoffChecks,
  type HandoffOutline,
  type HandoffRequest,
  handoffMarkdown,
  outlineOf,
  readHandoff,
} from "@kladler/core/handoff";
import { SESSION_ID } from "@kladler/core/history";
import type { PermissionMode } from "@kladler/core/protocol";
import type { Log } from "./log.js";
import { lastTestRun, openPull } from "./phase-checks.js";
import type { PlanRuns } from "./plans.js";
import type { Sessions } from "./sessions.js";
import type { PhaseEnd } from "./settings.js";
import { modelOf, modeOf } from "./shell.js";

/** A handoff as it was saved, with the file's absolute path. */
export type WrittenHandoff = Handoff & { file: string };

/**
 * Where a session started from (plan M4, HO1d): the handoff's file, the phase that wrote it, about how many tokens it
 * is, the Claude Code session it came from, and when the new session started from it (ms since the epoch).
 */
export type HandoffLink = { file: string; phase: number; tokens: number; from: string; at: number };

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

/** The fork's answer to Ask phase N, checked where it enters main; its error thrown. */
export function answerOf(value: unknown): string {
  const v = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  if (v.type === "failed" && typeof v.error === "string") throw new Error(v.error);
  if (v.type !== "answered" || typeof v.answer !== "string") throw new Error("The earlier phase didn't answer");
  return v.answer;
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
 * Klådler's checks of the session's folder and its transcript (the file's text), done here, not asked of Claude. `yours`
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
export function handoffMessage(handoff: Handoff, file: string, cwd: string): string {
  const intro = `Go on from the handoff the last phase wrote: read ${relative(cwd, file)} first.`;
  const files = handoff.outline.readFirst.map((f) => `- ${f}`).join("\n");
  return files ? `${intro} Then read the files it names:\n\n${files}` : intro;
}

/**
 * Start in the handoff sheet (HO1d): a fresh session in `cwd`, not a resumed one, so CLAUDE.md and the settings load
 * again; it keeps the link to the handoff and to the Claude Code session `from` that wrote it. Resolves with its id
 * and the first message for the page to send, as the New session sheet's start does.
 */
export async function startFromHandoff(
  sessions: Pick<Sessions, "start">,
  file: string,
  { cwd, from }: { cwd: string; from: string },
  mode: PermissionMode | null,
  model: string | null,
): Promise<{ id: string; message: string }> {
  const text = await readFile(file, "utf8");
  const handoff = readHandoff(text);
  // About four characters a token, as the handoff sheet counts.
  const link = { file, phase: handoff.from, tokens: Math.round(text.length / 4), from, at: Date.now() };
  const id = await sessions.start(cwd, mode, null, null, model, link);
  return { id, message: handoffMessage(handoff, file, cwd) };
}

/** What `Handoffs` needs from the rest of main. */
type HandoffDeps = {
  sessions: Pick<Sessions, "list" | "claudeSession" | "start">;
  plans: Pick<PlanRuns, "after" | "handedOff" | "handoffSource" | "isHandoff" | "link" | "openSteps">;
  /** Asks a read-only fork of a session in its own process; `parse` checks its one answer. */
  ask<T>(request: HandoffRequest | AskRequest, parse: (value: unknown) => T): Promise<T>;
  /** The user's own pull requests in Azure DevOps; null while signed out. */
  yourPulls(): readonly Pull[] | null;
  log: Log;
};

/**
 * The page's handoff channels (`handoff:write`, `save`, `start`, `read`, `ask`), each checking what the page sent. It
 * keeps the handoff files main wrote since launch, with the folder and Claude Code session each came from: the only
 * files the page may save edits over or start from.
 */
export class Handoffs {
  private files = new Map<string, { cwd: string; from: string }>();

  constructor(private deps: HandoffDeps) {}

  /** Writes a handoff from one of the window's sessions: Claude's outline, Klådler's checks, the file in the repo. */
  async write(id: unknown): Promise<WrittenHandoff> {
    if (typeof id !== "string") throw new Error("Klådler got a handoff request it can't read.");
    try {
      return await this.writeFrom(id);
    } catch (err) {
      this.deps.log.error(`writing a handoff from session ${id}`, err);
      throw err;
    }
  }

  private async writeFrom(id: string): Promise<WrittenHandoff> {
    const { sessions, plans, ask } = this.deps;
    const info = sessions.list().find((s) => s.id === id);
    if (!info) throw new Error(`No session ${id}`);
    const sessionId = sessions.claudeSession(id);
    if (!sessionId) throw new Error("This session has no conversation to hand off yet");
    const outline = midPhase(await ask({ cwd: info.cwd, sessionId }, handoffReplyOf), await plans.openSteps(id));
    const transcript = await readFile(findTranscript(sessionId), "utf8");
    const checks = await handoffChecks(info.cwd, transcript, this.deps.yourPulls());
    const written = await saveHandoff(info.cwd, info.title ?? info.task ?? basename(info.cwd), outline, checks);
    this.files.set(written.file, { cwd: info.cwd, from: sessionId });
    await plans.handedOff(id, sessionId, written.file, checks.tokens);
    return written;
  }

  /** The handoff sheet's edits over a handoff main wrote. */
  async save(file: unknown, outline: unknown): Promise<WrittenHandoff> {
    // The page names the file, so it can only be one main wrote: never any other path on disk.
    if (typeof file !== "string" || !this.files.has(file)) throw new Error("Klådler saves only handoffs it wrote.");
    return editHandoff(file, outlineOf(outline));
  }

  /**
   * Start from a handoff main wrote: when the session that wrote it ran a phase of a plan, the new one runs the plan's
   * next. From one a plan's phase wrote before (History's Start again), the new session starts from it outside the run,
   * so the phases already recorded keep their sessions and handoffs.
   */
  async start(file: unknown, mode: unknown, model: unknown): Promise<{ id: string; message: string }> {
    const refused = new Error("Klådler starts only from handoffs it wrote.");
    if (typeof file !== "string") throw refused;
    const source = this.files.get(file);
    if (!source) {
      const planned = this.deps.plans.handoffSource(file);
      if (!planned) throw refused;
      return startFromHandoff(this.deps.sessions, file, planned, modeOf(mode), modelOf(model));
    }
    const { plans, log } = this.deps;
    // Read before the start: a plan file that can't be read leaves the new session outside the run, not unstarted.
    const next = await plans.after(source.from).catch((err: unknown) => {
      log.error("finding the plan phase after a handoff", err);
      return null;
    });
    const started = await startFromHandoff(this.deps.sessions, file, source, modeOf(mode), modelOf(model));
    if (!next) return started;
    await plans.link(started.id, next.file, next.cwd, next.phase);
    return { id: started.id, message: `${started.message}\n\n${next.message}` };
  }

  /** Reads a handoff back, for the banner's Open: only one main wrote, a plan ran, or a session started from. */
  async read(file: unknown): Promise<WrittenHandoff> {
    // The page names the file, so never any other path.
    const known =
      typeof file === "string" &&
      (this.files.has(file) ||
        this.deps.plans.isHandoff(file) ||
        this.deps.sessions.list().some((s) => s.handoff?.file === file));
    if (typeof file !== "string" || !known) throw new Error("Klådler reads only handoffs it wrote or started from.");
    return { ...readHandoff(await readFile(file, "utf8")), file };
  }

  /** Ask phase N (HO3c): asks the Claude Code session `from` a question in a read-only fork of it. */
  async ask(from: unknown, question: unknown): Promise<string> {
    if (typeof from !== "string" || !SESSION_ID.test(from))
      throw new Error("Ask phase N needs a Claude Code session id.");
    if (typeof question !== "string" || !question.trim()) throw new Error("Ask phase N needs a question.");
    // The folder comes from the session's own transcript, never from the page.
    try {
      return await this.deps.ask({ cwd: sessionCwd(from), sessionId: from, question: question.trim() }, answerOf);
    } catch (err) {
      this.deps.log.error(`asking session ${from}`, err);
      throw err;
    }
  }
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

/** What follows a phase's end (plan HO4b), as the page hears it on `phase:next`. */
export type PhaseNext =
  | { from: string; step: "ask" }
  | { from: string; step: "started"; id: string; message: string }
  | { from: string; step: "failed"; error: string; file: string | null };

/**
 * After phase `phase` of window session `from` ended, as Settings' At the end of a phase says: nothing but the card
 * (off), the handoff sheet (ask), or the handoff written and the next phase started from it (auto). Once per session
 * and phase, kept in `seen`: a phase can end twice, when Claude says so and when the plan file ticks it. The plan's
 * last phase has no next to start, so it keeps only the card. A failure is sent to the page with the handoff file when
 * it was written, so the page can start from it rather than write another.
 */
export async function afterPhase(
  ended: { from: string; phase: number; phaseEnd: PhaseEnd; last: boolean },
  seen: Set<string>,
  handoffs: Pick<Handoffs, "write" | "start">,
  send: (next: PhaseNext) => void,
): Promise<void> {
  const { from, phase, phaseEnd, last } = ended;
  const key = `${from}#${phase}`;
  if (phaseEnd === "off" || seen.has(key)) return;
  seen.add(key);
  if (phaseEnd === "ask") {
    send({ from, step: "ask" });
    return;
  }
  if (last) return;
  let file: string | null = null;
  try {
    file = (await handoffs.write(from)).file;
    const started = await handoffs.start(file, null, null);
    send({ from, step: "started", ...started });
  } catch (err) {
    send({ from, step: "failed", error: err instanceof Error ? err.message : String(err), file });
  }
}
