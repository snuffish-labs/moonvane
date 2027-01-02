// Handoffs between phases (plan M4, HO1a; decision 0017): what MoonVane checks itself, and the file in the repository's
// `docs/handoffs/`, ignored through `.git/info/exclude` so MoonVane never edits a file the user commits. No Electron
// import, and no dependency on `src/main/plans/plans.ts` or `src/main/sessions/sessions.ts`.

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFile, lstat, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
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
import type { PermissionMode, ProviderId } from "@moonvane/core/protocol";
import { readOnlyReplyOf } from "@moonvane/core/read-only";
import { slug } from "../../shared/slug.js";
import type { SessionItem } from "../sessions/sessions.js";
import { lastTestRun, openPull } from "./phase-checks.js";

/** A handoff as it was saved, with the file's absolute path. */
export type WrittenHandoff = Handoff & { file: string };

/**
 * Where a session started from (plan M4, HO1d): the handoff's file, the phase that wrote it (null outside a plan,
 * PL13), about how many tokens it is, the Claude Code session it came from, when the new session started from it (ms
 * since the epoch), and the `link` of the session it stands under in the sidebar, which `/clear` leaves as it is.
 */
export type HandoffLink = {
  file: string;
  phase: number | null;
  tokens: number;
  from: string;
  at: number;
  of?: string;
};

/** What follows a phase's end (plan HO4b), as the page hears it on `phase:next`. */
export type PhaseNext =
  | { from: string; step: "ask" }
  | { from: string; step: "started"; id: string; message: string; plan?: string; phase?: number }
  /** Another open session, by name, took the next phase while the handoff was written, so none was started. */
  | { from: string; step: "taken"; phase: number; session: string }
  | { from: string; step: "failed"; error: string; file: string | null };

/** In the first message of a session that starts from a handoff you didn't edit. */
const GOES_ON_FROM = "Go on from the handoff the";
/** Whether `text` is that message: MoonVane's words, sent as yours. */
export const isFromHandoff = (text: string): boolean =>
  new RegExp(`^(Phase \\d+ of .+\\. )?${GOES_ON_FROM} `).test(text);

/** Where handoffs go in a repository, and the line that keeps git from seeing them. */
const FOLDER = join("docs", "handoffs");
const EXCLUDE = "/docs/handoffs/";
/** Cap in-memory pre-phase file snapshots so restoring an already-dirty file never buffers huge binaries. */
const MAX_SNAPSHOT_BYTES = 2 * 1024 * 1024;

type BaselineEntry = { status: string; kind: "file" | "missing" | "other"; hash: string | null; bytes: Buffer | null };
/** Snapshot of uncommitted paths when a phase started, so Stop/Revert restores only that phase's own edits (PL15). */
export type PhaseBaseline = { root: string; entries: Map<string, BaselineEntry>; ignore?: string };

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
export function git(cwd: string, args: string[]): Promise<string | null> {
  return new Promise((resolvePromise, reject) => {
    execFile("git", ["-C", cwd, ...args], { encoding: "utf8" }, (err, out, stderr) => {
      if (!err) resolvePromise(out.trim());
      else if (err.code === 1 && !stderr.trim()) resolvePromise(null);
      else reject(new Error(`git ${args[0]} failed in ${cwd}: ${stderr.trim() || err.message}`));
    });
  });
}

/** Runs git returning raw stdout (preserving leading spaces and NUL separators for `status --porcelain -z`). */
function gitRaw(cwd: string, args: string[]): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    execFile("git", ["-C", cwd, ...args], { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 }, (err, out, stderr) => {
      if (!err) resolvePromise(out);
      else reject(new Error(`git ${args[0]} failed in ${cwd}: ${stderr.trim() || err.message}`));
    });
  });
}

type PorcelainEntry = { path: string; status: string; origPath?: string };

/** Parses `git status --porcelain -z -uall` into `{ path, status, origPath? }` without losing leading status spaces. */
function parsePorcelainZ(raw: string): PorcelainEntry[] {
  const parts = raw.split("\0");
  const out: PorcelainEntry[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    const entry = parts[i];
    if (!entry || entry.length < 4) continue;
    const status = entry.slice(0, 2);
    const path = entry.slice(3);
    let origPath: string | undefined;
    // Renames and copies emit the original path as the next NUL-delimited token.
    if (status[0] === "R" || status[0] === "C" || status[1] === "R" || status[1] === "C") {
      origPath = parts[i + 1] || undefined;
      i += 1;
    }
    out.push({ path, status, ...(origPath ? { origPath } : {}) });
  }
  return out;
}

async function hashFile(
  full: string,
  keepBytes: boolean,
): Promise<{ kind: BaselineEntry["kind"]; hash: string | null; bytes: Buffer | null }> {
  let info: Awaited<ReturnType<typeof lstat>>;
  try {
    info = await lstat(full);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return { kind: "missing", hash: null, bytes: null };
    throw err;
  }
  if (!info.isFile()) return { kind: "other", hash: null, bytes: null };
  const buf = await readFile(full);
  const hash = createHash("sha256").update(buf).digest("hex");
  return { kind: "file", hash, bytes: keepBytes && buf.length <= MAX_SNAPSHOT_BYTES ? buf : null };
}

function insideRepo(root: string, rel: string): string {
  const full = resolve(root, rel);
  const back = relative(root, full);
  if (back.startsWith("..") || isAbsolute(back)) throw new Error(`Refusing path outside repository: ${rel}`);
  return full;
}

/** Captures the repository's uncommitted files before a phase starts; null outside a git repository. */
export async function snapshotWorkingTree(cwd: string, ignoreFile?: string): Promise<PhaseBaseline | null> {
  const top = await git(cwd, ["rev-parse", "--show-toplevel"]).catch(() => null);
  if (!top) return null;
  const root = resolve(top);
  const raw = await gitRaw(root, ["status", "--porcelain", "-z", "-uall"]);
  const entries = new Map<string, BaselineEntry>();
  for (const { path, status } of parsePorcelainZ(raw)) {
    const { kind, hash, bytes } = await hashFile(insideRepo(root, path), true);
    entries.set(path, { status, kind, hash, bytes });
  }
  let ignore: string | undefined;
  if (ignoreFile) {
    const rel = relative(root, resolve(cwd, ignoreFile)).replaceAll("\\", "/");
    if (rel && !rel.startsWith("..") && !isAbsolute(rel)) ignore = rel;
  }
  return { root, entries, ...(ignore ? { ignore } : {}) };
}

type ModifiedFile = { path: string; status: string; origPath?: string; baseline: BaselineEntry | undefined };

async function missingBaselineEntries(baseline: PhaseBaseline, seen: ReadonlySet<string>): Promise<ModifiedFile[]> {
  const missing: ModifiedFile[] = [];
  for (const [path, prev] of baseline.entries) {
    if (seen.has(path) || path === baseline.ignore) continue;
    const { kind, hash } = await hashFile(insideRepo(baseline.root, path), false);
    if (kind !== prev.kind || hash !== prev.hash) missing.push({ path, status: "  ", baseline: prev });
  }
  return missing;
}

/** Lists only files created, edited, or deleted since `baseline` was captured, sorted by path. */
export async function modifiedSinceBaseline(baseline: PhaseBaseline): Promise<ModifiedFile[]> {
  const raw = await gitRaw(baseline.root, ["status", "--porcelain", "-z", "-uall"]);
  const modified: ModifiedFile[] = [];
  const seen = new Set<string>();
  for (const { path, status, origPath } of parsePorcelainZ(raw)) {
    seen.add(path);
    if (path === baseline.ignore) continue;
    const prev = baseline.entries.get(path);
    const extra = origPath ? { origPath } : {};
    if (!prev) {
      modified.push({ path, status, ...extra, baseline: undefined });
      continue;
    }
    const { kind, hash } = await hashFile(insideRepo(baseline.root, path), false);
    if (kind !== prev.kind || hash !== prev.hash || status !== prev.status) {
      modified.push({ path, status, ...extra, baseline: prev });
    }
  }
  // Pre-existing dirty or untracked files deleted or reverted during the phase leave git status and need restoring.
  modified.push(...(await missingBaselineEntries(baseline, seen)));
  return modified.sort((a, b) => a.path.localeCompare(b.path));
}

async function isInHead(root: string, path: string): Promise<boolean> {
  const head = await git(root, ["rev-parse", "--verify", "-q", "HEAD"]);
  if (!head) return false;
  const listed = await gitRaw(root, ["ls-tree", "--name-only", "HEAD", "--", path]);
  return listed.trim().length > 0;
}

async function unstagePath(root: string, path: string): Promise<void> {
  if (await isInHead(root, path)) await gitRaw(root, ["reset", "-q", "HEAD", "--", path]);
  else await gitRaw(root, ["rm", "--cached", "-f", "-q", "--", path]);
}

async function restoreBaselineEntry(root: string, item: ModifiedFile, prev: BaselineEntry): Promise<void> {
  const full = insideRepo(root, item.path);
  if (item.status[0] !== " " && item.status[0] !== "?") await unstagePath(root, item.path);
  if (prev.bytes !== null) {
    await mkdir(dirname(full), { recursive: true });
    // Remove first so a symlink or directory created during the phase cannot redirect writeFile outside the repository.
    await rm(full, { recursive: true, force: true });
    await writeFile(full, prev.bytes);
  } else if (prev.kind === "missing") {
    await rm(full, { recursive: true, force: true });
  }
}

async function revertNewEntry(baseline: PhaseBaseline, item: ModifiedFile): Promise<void> {
  const full = insideRepo(baseline.root, item.path);
  if (item.status === "??") {
    await rm(full, { recursive: true, force: true });
  } else if (await isInHead(baseline.root, item.path)) {
    await gitRaw(baseline.root, ["reset", "-q", "HEAD", "--", item.path]);
    await gitRaw(baseline.root, ["checkout", "--", item.path]);
  } else {
    await gitRaw(baseline.root, ["rm", "-f", "-q", "--", item.path]);
  }
  if (!item.origPath) return;
  insideRepo(baseline.root, item.origPath);
  await unstagePath(baseline.root, item.origPath);
  if (!baseline.entries.has(item.origPath) && (await isInHead(baseline.root, item.origPath))) {
    await gitRaw(baseline.root, ["checkout", "--", item.origPath]);
  }
}

function assertRevertable(changed: readonly ModifiedFile[]): void {
  for (const item of changed) {
    if (!item.baseline) continue;
    if (item.baseline.kind === "other") {
      throw new Error(`Cannot revert ${item.path}: it was a symlink or non-regular file before this phase.`);
    }
    if (item.baseline.kind === "file" && item.baseline.bytes === null) {
      throw new Error(`Cannot revert ${item.path}: its pre-phase copy exceeded 2 MB and was not snapshotted.`);
    }
  }
}

/** Restores only the files changed since `baseline`, leaving pre-phase uncommitted files as they were (PL15). */
export async function revertSinceBaseline(baseline: PhaseBaseline): Promise<string[]> {
  const changed = await modifiedSinceBaseline(baseline);
  assertRevertable(changed);
  for (const item of changed) {
    if (item.baseline) await restoreBaselineEntry(baseline.root, item, item.baseline);
    else await revertNewEntry(baseline, item);
  }
  return changed.map((c) => c.path);
}

/** Live uncommitted path count in `cwd` from `git status --porcelain`; null when git cannot read it. */
export async function uncommittedCount(cwd: string): Promise<number | null> {
  try {
    const status = await gitRaw(cwd, ["status", "--porcelain"]);
    return status.split("\n").filter(Boolean).length;
  } catch {
    return null;
  }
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

/** Adds `line`, a path from the root, to the repository's own ignore list, unless it is there. */
export async function exclude(root: string, line: string): Promise<void> {
  const file = await git(root, ["rev-parse", "--path-format=absolute", "--git-path", "info/exclude"]);
  if (!file) throw new Error(`git can't say where ${root} keeps its ignore list`);
  let text = "";
  try {
    text = await readFile(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    await mkdir(dirname(file), { recursive: true });
  }
  if (text.split("\n").some((l) => l.trim() === line)) return;
  await appendFile(file, `${text && !text.endsWith("\n") ? "\n" : ""}${line}\n`);
}

/** Saves `outline` over the one in the handoff `file`, keeping its title, phases and checks, and reads the file back. */
export async function editHandoff(file: string, outline: HandoffOutline): Promise<WrittenHandoff> {
  const handoff = readHandoff(await readFile(file, "utf8"));
  await writeFile(file, handoffMarkdown({ ...handoff, outline }));
  return { ...readHandoff(await readFile(file, "utf8")), file };
}

/** Writes `markdown` to `<from>-to-<to>.md` (or `<from>-to-<to>-2.md`, …) without overwriting an existing handoff. */
async function writeExclusive(folder: string, from: number, to: number, markdown: string): Promise<string> {
  for (let copy = 1; ; copy += 1) {
    const name = copy === 1 ? `${from}-to-${to}.md` : `${from}-to-${to}-${copy}.md`;
    const file = join(folder, name);
    try {
      await writeFile(file, markdown, { flag: "wx" });
      return file;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    }
  }
}

/** Writes a standalone (non-plan) handoff to `handoff-1.md`, `handoff-2.md`, … without overwriting an existing one. */
async function writeStandaloneExclusive(folder: string, markdown: string): Promise<string> {
  const existing = (await readdir(folder))
    .map((f) => /^handoff-(\d+)\.md$/.exec(f)?.[1])
    .filter((n) => n !== undefined)
    .map(Number);
  for (let n = Math.max(0, ...existing) + 1; ; n += 1) {
    const file = join(folder, `handoff-${n}.md`);
    try {
      await writeFile(file, markdown, { flag: "wx" });
      return file;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "EEXIST") throw err;
    }
  }
}

/** A word whose signs are its own: an underscore or a star at the edge of a name, as in `__init__.py` or `src/*.ts`. */
const OWN_SIGNS = /(?:^|\W)_|_(?:\W|$)|[/.]\*|\*[/.]/;
/** A word that markdown means to have signs: bold, italic, an address. */
const MARKED = /^[*_]+[^*_]+[*_]+$|^https?:/;

/** Claude's words with the names that markdown would take signs from as code, since the sheet draws them as markdown. */
export const namesAsCode = (text: string): string =>
  text
    .split(/(`+[^`]*`+|\]\([^)]*\))/)
    .map((part) =>
      /^[`\]]/.test(part)
        ? part
        : part.replace(/[^\s(),;:]+(?<![.!?])/g, (word) =>
            OWN_SIGNS.test(word) && !MARKED.test(word) ? `\`${word}\`` : word,
          ),
    )
    .join("");

const withNamesAsCode = (o: HandoffOutline): HandoffOutline => ({
  goal: namesAsCode(o.goal),
  done: namesAsCode(o.done),
  decisions: o.decisions.map(namesAsCode),
  didntWork: o.didntWork.map(namesAsCode),
  next: o.next.map(namesAsCode),
  readFirst: o.readFirst.map(namesAsCode),
  questions: o.questions.map(namesAsCode),
});

/**
 * Saves a handoff in `docs/handoffs/<title as a slug>/` at the root of `cwd`'s repository: `<from>-to-<to>.md` for a
 * plan phase when `phases` is given, or `handoff-N.md` without phase numbers outside a plan (PL13). Rejects for a
 * folder outside git: there is nowhere to keep it.
 */
export async function saveHandoff(
  cwd: string,
  title: string,
  written: HandoffOutline,
  checks: HandoffChecks,
  phases?: { from: number; to: number },
): Promise<WrittenHandoff> {
  const root = await git(cwd, ["rev-parse", "--show-toplevel"]).catch((err: Error) => {
    throw new Error(`Handoffs are kept in a git repository: ${err.message}`);
  });
  if (!root) throw new Error(`git can't say which repository ${cwd} is in`);
  const folder = join(root, FOLDER, slug(title, "session"));
  await mkdir(folder, { recursive: true });
  await exclude(root, EXCLUDE);
  const outline = withNamesAsCode(written);
  const file = phases
    ? await writeExclusive(
        folder,
        phases.from,
        phases.to,
        handoffMarkdown({ title, from: phases.from, to: phases.to, outline, checks }),
      )
    : await writeStandaloneExclusive(folder, handoffMarkdown({ title, from: null, to: null, outline, checks }));
  return { ...readHandoff(await readFile(file, "utf8")), file };
}

/** Changes the user made to Claude's handoff outline before starting the next session. */
export type UserHandoffEdits = {
  added: { section: string; text: string }[];
  removed: { section: string; text: string }[];
};

const LIST_SECTIONS: readonly [
  keyof Pick<HandoffOutline, "decisions" | "didntWork" | "next" | "readFirst" | "questions">,
  string,
][] = [
  ["decisions", "Decisions and why"],
  ["didntWork", "What didn't work"],
  ["next", "Next steps"],
  ["readFirst", "Read first"],
  ["questions", "Open questions"],
];

/** Matches `outlineOf`'s normalization so saving an unchanged outline never looks like a user edit. */
const normalizeText = (text: string) => text.replace(/\s+/g, " ").trim();

/** Diffs two normalized string lists: items added, items removed, and whether content or order changed. */
function diffList(
  before: readonly string[],
  after: readonly string[],
): { added: string[]; removed: string[]; changed: boolean } {
  const prev = before.map(normalizeText).filter(Boolean);
  const next = after.map(normalizeText).filter(Boolean);
  const counts = new Map<string, number>();
  for (const item of prev) counts.set(item, (counts.get(item) ?? 0) + 1);
  const added: string[] = [];
  for (const item of next) {
    const left = counts.get(item) ?? 0;
    if (left > 0) counts.set(item, left - 1);
    else added.push(item);
  }
  const removed: string[] = [];
  for (const [item, left] of counts) {
    for (let i = 0; i < left; i += 1) removed.push(item);
  }
  const reordered = prev.length === next.length && prev.some((item, i) => item !== next[i]);
  return { added, removed, changed: added.length > 0 || removed.length > 0 || reordered };
}

/** Compares Claude's original outline with the current one; null when identical, else what the user added or removed. */
export function userEditsOf(original: HandoffOutline, current: HandoffOutline, inPlan = true): UserHandoffEdits | null {
  const added: { section: string; text: string }[] = [];
  const removed: { section: string; text: string }[] = [];
  let changed = false;

  const textSections = inPlan
    ? ([
        ["goal", "Goal of the plan"],
        ["done", "Done in this phase"],
      ] as const)
    : ([
        ["goal", "Goal"],
        ["done", "Done"],
      ] as const);
  for (const [key, section] of textSections) {
    const before = normalizeText(original[key]);
    const after = normalizeText(current[key]);
    if (after === before) continue;
    changed = true;
    (after ? added : removed).push({ section, text: current[key].trim() || before });
  }

  for (const [key, section] of LIST_SECTIONS) {
    const diff = diffList(original[key], current[key]);
    changed ||= diff.changed;
    added.push(...diff.added.map((text) => ({ section, text })));
    removed.push(...diff.removed.map((text) => ({ section, text })));
  }

  return changed ? { added, removed } : null;
}

const formatEntries = (entries: readonly { section: string; text: string }[]) =>
  entries.map(({ section, text }) => `- ${section}: ${text.replaceAll("\n", "\n  ")}`).join("\n");

/** The first message of a session started from a handoff: where the handoff is, user edits if any, and the files to read first. */
function handoffMessage(handoff: Handoff, file: string, cwd: string, edits: UserHandoffEdits | null): string {
  const rel = relative(cwd, file);
  const files = handoff.outline.readFirst.map((f) => `- ${f}`).join("\n");
  const inPlan = handoff.from !== null;
  // First, since Claude Code and hooks name a session after how its first message begins.
  const phase = handoff.to === null ? "" : `Phase ${handoff.to} of ${handoff.title}. `;
  if (!edits) {
    const intro = inPlan
      ? `${phase}${GOES_ON_FROM} last phase wrote: read ${rel} first.`
      : `${GOES_ON_FROM} earlier session wrote: read ${rel} first, and follow any constraints or wait instructions in it before changing files.`;
    return files ? `${intro} Then read the files it names:\n\n${files}` : intro;
  }
  const override = inPlan
    ? "Wherever the user's edits differ from the plan or the rest of the handoff, follow the user's words — they override both."
    : "Wherever the user's edits differ from the rest of the handoff, follow the user's words — they override it.";
  const parts = [
    `${phase}Go on from the handoff at ${rel}, which the user edited before starting this session. Read ${rel} first. ${override}`,
  ];
  if (edits.added.length > 0) parts.push(`The user added or changed:\n\n${formatEntries(edits.added)}`);
  if (edits.removed.length > 0) parts.push(`The user removed:\n\n${formatEntries(edits.removed)}`);
  if (files) parts.push(`Then read the files it names:\n\n${files}`);
  return parts.join("\n\n");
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
    coordinator: null,
    folders: string[],
    provider?: ProviderId,
  ): Promise<string>;
};

/**
 * Start in the handoff sheet (HO1d): a fresh session in `cwd`, not a resumed one, so CLAUDE.md and the settings load
 * again; it keeps the link to the handoff and to the Claude Code session `from` that wrote it, and that one's work item and other folders. Resolves with its id
 * and the first message for the page to send, as home's Send does.
 */
export async function startFromHandoff(
  sessions: SessionStarter,
  file: string,
  {
    cwd,
    from,
    item = null,
    folders = [],
    original,
    of,
    provider,
  }: {
    cwd: string;
    from: string;
    item?: SessionItem | null;
    folders?: string[];
    original?: HandoffOutline;
    of?: string | undefined;
    provider?: ProviderId | undefined;
  },
  mode: PermissionMode | null,
  model: string | null,
): Promise<{ id: string; message: string }> {
  const text = await readFile(file, "utf8");
  const handoff = readHandoff(text);
  const link: HandoffLink = {
    ...{ file, phase: handoff.from, tokens: estimateTokens(text), from, at: Date.now() },
    ...(of !== undefined && { of }),
  };
  const id = await sessions.start(cwd, mode, null, null, model, link, item, null, folders, provider);
  const edits = original ? userEditsOf(original, handoff.outline, handoff.from !== null) : null;
  return { id, message: handoffMessage(handoff, file, cwd, edits) };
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
