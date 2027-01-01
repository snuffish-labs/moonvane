// Template drafts (plan LB11): templates that are still being made, one JSON file each in the profile's
// `template-drafts`. A draft has what you first asked for, the surface drawn so far, the data to try it with and where
// its talk with Claude is, and no name and no shelf; one that changes a template you have says which. The folder is no
// shelf: nothing that lists templates, for the window or for Claude, reads it. No Electron import.

import { randomUUID } from "node:crypto";
import { lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { isObject } from "@moonvane/core/json-file";
import { MESSAGE_CHARS, TEMPLATE_DRAFT_MOST } from "@moonvane/core/protocol";
import { saidOf, withSaid } from "@moonvane/core/surface-kit";
import { extractSurfaceSummary, parseAndValidateSurface } from "@moonvane/dsl";
import type { DraftDrawn, TemplateDraft } from "../../shared/templates.js";

/**
 * What main names a draft by, and its file by: nothing else is a path into the folder. A Claude Code session's id has
 * the same form.
 */
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/**
 * The most a draft holds, in characters: a draft is written as the talk goes, by whatever the window and its session
 * send.
 */
const MOST_ASKED = 16_000;
const { size: MOST_SOURCE, others: MOST_OTHERS, name: MOST_NAME } = TEMPLATE_DRAFT_MOST;

const LINK = "It is a link, and MoonVane reads only a file that is itself in the folder";

/** Where a draft's talk with Claude is: its folder, and the Claude Code session it goes on in, null before it has one. */
export type Talk = { cwd: string; session: string | null };

/**
 * The template a draft changes: the path of its file, and what that held when the draft was made, so that a save never
 * writes over what someone changed since.
 */
type Of = { path: string; was: string };

/**
 * A draft's file: what you asked for, empty for a change to a template before you said anything, the source of the
 * surface drawn so far, empty before the first one, the name of the data it shows and the other sets to try it with,
 * its talk, null for a draft nobody talked about yet, the template it changes, null for a new one, and whether the
 * source is as you wrote it yourself, and its session drew nothing since.
 */
type Kept = { asked: string; talk: Talk | null; of: Of | null } & DraftDrawn;

/**
 * Where the draft `id` is in `dir`. Throws for anything that isn't a draft's id, and for a draft that is gone. A link
 * someone put there by that name has a path too, so that it can be deleted; it is never read.
 */
export function draftPath(dir: string, id: string): string {
  const path = join(dir, `${id}.json`);
  if (!ID.test(id) || lstatSync(path, { throwIfNoEntry: false }) === undefined)
    throw new Error("There is no such draft");
  return path;
}

const NO_DRAFT = "Its file holds no draft";

function othersOf(sets: unknown): DraftDrawn["others"] {
  if (!Array.isArray(sets) || sets.length > MOST_OTHERS) throw new Error(NO_DRAFT);
  return sets.map((set: unknown) => {
    if (!isObject(set) || typeof set.name !== "string" || !isObject(set.data)) throw new Error(NO_DRAFT);
    return { name: set.name, data: set.data };
  });
}

function talkOf(talk: unknown): Talk | null {
  if (talk === null) return null;
  if (!isObject(talk) || typeof talk.cwd !== "string") throw new Error(NO_DRAFT);
  const { cwd, session } = talk;
  if (session !== null && (typeof session !== "string" || !ID.test(session))) throw new Error(NO_DRAFT);
  return { cwd, session };
}

function changedBy(of: unknown): Of | null {
  if (of === null) return null;
  if (!isObject(of) || typeof of.path !== "string" || typeof of.was !== "string") throw new Error(NO_DRAFT);
  return { path: of.path, was: of.was };
}

function keptIn(path: string): Kept {
  if (!lstatSync(path).isFile()) throw new Error(LINK);
  const data: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!isObject(data) || typeof data.asked !== "string" || typeof data.dsl !== "string") throw new Error(NO_DRAFT);
  // A draft from before it had a talk, or could change a template, has none of these.
  const { asked, dsl, shown = null, others = [], talk = null, of = null, mine = false } = data;
  if (typeof mine !== "boolean") throw new Error(NO_DRAFT);
  if (shown !== null && typeof shown !== "string") throw new Error(NO_DRAFT);
  return { asked, dsl, shown, others: othersOf(others), talk: talkOf(talk), of: changedBy(of), mine };
}

/** In one rename, so a crash leaves the draft as it was. */
function keep(path: string, kept: Kept): void {
  writeFileSync(`${path}.tmp`, `${JSON.stringify(kept, null, 2)}\n`);
  renameSync(`${path}.tmp`, path);
}

const TOO_MUCH_ASKED = `That is more than a draft keeps: ${MOST_ASKED} characters`;

/** What you ask for, as it is kept: a talk begins with it, so it isn't blank. */
function askedFor(asked: string, missing: string): string {
  if (asked.trim() === "") throw new Error(missing);
  if (asked.length > MOST_ASKED) throw new Error(TOO_MUCH_ASKED);
  return asked;
}

function begin(dir: string, kept: Pick<Kept, "asked" | "dsl" | "of">): string {
  if (kept.dsl.length > MOST_SOURCE) throw new Error(`That is more than a draft keeps: ${MOST_SOURCE} characters`);
  mkdirSync(dir, { recursive: true });
  const id = randomUUID();
  const fresh: Kept = { shown: null, others: [], talk: null, mine: false, ...kept };
  writeFileSync(join(dir, `${id}.json`), `${JSON.stringify(fresh, null, 2)}\n`, { flag: "wx" });
  return id;
}

/** Starts a draft from what you asked for, and returns its id. Nothing asked yet makes a blank one. */
export function startDraft(dir: string, asked: string): string {
  if (asked.length > MOST_ASKED) throw new Error(TOO_MUCH_ASKED);
  return begin(dir, { asked: asked.trim() === "" ? "" : asked, dsl: "", of: null });
}

/** One that holds nothing of yours: its session is open, and neither of you said or drew anything in it yet. */
const isBlank = ({ asked, dsl, of }: Kept): boolean => asked === "" && dsl.trim() === "" && of === null;

/** What you said first in the session of a draft that began blank is what you ask for there. */
export function askFirst(dir: string, id: string, text: string): void {
  const kept = readDraft(dir, id);
  if (kept.asked !== "" || kept.of !== null) return;
  // A message can be a picture alone, and with that something was said.
  keep(draftPath(dir, id), { ...kept, asked: text.trim() === "" ? "From a picture" : text.slice(0, MOST_ASKED) });
}

/** Removes the draft `id` if it is blank: with its session gone nothing would show it again. */
export function dropBlank(dir: string, id: string): void {
  const kept = draftOrNull(dir, id);
  if (kept && isBlank(kept)) dropDraft(dir, id);
}

/** One that changes a template, in which nothing was changed or asked yet. */
const isUntouched = ({ asked, dsl, of }: Kept): boolean => asked === "" && dsl === of?.was;

/**
 * The draft that changes the template at `path`, which holds `text`: the one there is, else a new one. One in which
 * nothing was changed or asked yet takes the template as it is now.
 */
export function draftOfTemplate(dir: string, path: string, text: string): string {
  const id = draftWhere(dir, (kept) => kept.of?.path === path);
  const fresh = { dsl: text, of: { path, was: text } };
  if (id === null) return begin(dir, { asked: "", ...fresh });
  const kept = readDraft(dir, id);
  if (isUntouched(kept) && kept.dsl !== text) keep(draftPath(dir, id), { ...kept, ...fresh });
  return id;
}

/** All that the draft `id` keeps: what the window shows of it, and what its talk starts from or goes on with. */
export const readDraft = (dir: string, id: string): Kept => keptIn(draftPath(dir, id));

/**
 * Keeps a part of the draft `id` in place of what it had of that: `dsl`, what is drawn, whether or not it is a surface
 * that can be shown yet, and `mine`, whether you wrote that yourself; `shown` and `others`, the data to try it with;
 * `talk`, where its talk with Claude is.
 */
export function writeDraft(dir: string, id: string, part: Partial<Omit<Kept, "asked" | "of">>): void {
  const { dsl = "", shown = null, others = [], talk = null } = part;
  // As it is read: a talk that isn't one would leave a file that holds no draft.
  if (typeof talk?.session === "string" && !ID.test(talk.session))
    throw new Error("A draft's talk is in a Claude Code session, named by its id");
  if (dsl.length > MOST_SOURCE) throw new Error(`That is more than a draft keeps: ${MOST_SOURCE} characters`);
  if (JSON.stringify(others).length > MOST_SOURCE)
    throw new Error(`That is more data than a draft keeps: ${MOST_SOURCE} characters`);
  if (others.length > MOST_OTHERS)
    throw new Error(`A draft is tried with ${MOST_OTHERS} sets of data at most beside the one it shows`);
  const names = [...(shown === null ? [] : [shown]), ...others.map((set) => set.name)];
  if (names.some((name) => name.trim() === "" || name.length > MOST_NAME))
    throw new Error(`Each set of data has a name, of ${MOST_NAME} characters at most`);
  const path = draftPath(dir, id);
  const before = keptIn(path);
  const after = { ...before, ...part };
  // What a session says again, as it does when MoonVane comes back to it, doesn't make the draft the one changed last.
  if (JSON.stringify(after) !== JSON.stringify(before)) keep(path, after);
}

/** All that the draft `id` keeps; null for one that is gone or whose file can't be read. */
function draftOrNull(dir: string, id: string): Kept | null {
  try {
    return readDraft(dir, id);
  } catch {
    // Its session starts all the same: the list says what is wrong with the draft.
    return null;
  }
}

/** Gives a draft's source as its session can read it, for one that changes the template at a path or none. */
type Sent = (dsl: string, of: string | null) => string;

/** The source you wrote yourself in the draft `id` since its session last drew it, as `sent` gives it; null for none. */
export function yourSource(dir: string, id: string, sent: Sent): string | null {
  const kept = draftOrNull(dir, id);
  return kept?.mine ? sent(kept.dsl, kept.of?.path ?? null) : null;
}

/**
 * The id of the surface the draft `id` holds, which its session goes on drawing. Null with nothing drawn that reads
 * as a surface, and for a draft that is gone or whose file can't be read: the first surface drawn then begins it.
 */
function draftSurface(dir: string, id: string): string | null {
  const { surface } = parseAndValidateSurface(draftOrNull(dir, id)?.dsl ?? "");
  return surface ? extractSurfaceSummary(surface).id : null;
}

/**
 * The session host's flag for a session that makes the draft `makes`: the surface it goes on drawing. In one word,
 * since Claude named the surface. None for any other session, and before anything is drawn.
 */
export function draftArgs(dir: string, makes: string | undefined): string[] {
  const surface = makes === undefined ? null : draftSurface(dir, makes);
  return surface === null ? [] : [`--draft-surface=${surface}`];
}

/** The id of the draft whose file holds what `is` looks for; null when none does. */
function draftWhere(dir: string, is: (kept: Kept) => boolean): string | null {
  const its = idsIn(dir).find((id) => {
    try {
      return is(keptIn(join(dir, `${id}.json`)));
    } catch {
      // A file that can't be read is no draft to go on with: the list says what is wrong with it.
      return false;
    }
  });
  return its ?? null;
}

/** The draft whose talk goes on in the Claude Code session `session`, by its id; null when that is no draft's talk. */
export const draftOfTalk = (dir: string, session: string): string | null =>
  draftWhere(dir, (kept) => kept.talk?.session === session);

/**
 * Keeps what the session of the draft `id` drew. Claude draws a surface alone, so the lines in which the draft says its
 * template's name and what it is for stay. What it says again is no drawing, as the draft has it or as the session got it
 * from `sent`: your own source is still yours then.
 */
export function keepDrawn(dir: string, id: string, dsl: string, sent: Sent): void {
  const { dsl: now, of } = readDraft(dir, id);
  const drew = withSaid(dsl, saidOf(now));
  if (![now, sent(now, of?.path ?? null)].some((had) => had === dsl || had === drew))
    writeDraft(dir, id, { dsl: drew, mine: false });
}

/** A template's file: where it is, and what it holds. */
type Held = { path: string; text: string };

/**
 * MoonVane itself renamed, described or moved the template at `was`, which is at `now` since: the draft that changes it
 * goes on with it there, with the name and the use it was given. Returns whether there was such a draft.
 */
export function followTemplate(dir: string, was: Held, now: Held): boolean {
  const id = draftWhere(dir, (kept) => kept.of?.path === was.path);
  if (id === null) return false;
  const path = draftPath(dir, id);
  const kept = keptIn(path);
  if (kept.of === null) return false;
  const [before, after, mine] = [saidOf(was.text), saidOf(now.text), saidOf(kept.dsl)];
  const said = {
    template: after.template === before.template ? mine.template : after.template,
    when: after.when === before.when ? mine.when : after.when,
  };
  // What someone else changed in the file before this stays a change that the draft doesn't know of.
  const held = kept.of.was === was.text ? now.text : kept.of.was;
  keep(path, { ...kept, dsl: withSaid(kept.dsl, said), of: { path: now.path, was: held } });
  return true;
}

/** What the session that makes the draft `id` is called. Throws for a draft that is gone. */
export const talkTitle = (dir: string, id: string): string =>
  readDraft(dir, id).of === null ? "New template" : "Edit template";

/** A draft's source in a message, fenced past any backticks of its own. */
function inMessage(source: string): string[] {
  const longest = Math.max(2, ...(source.match(/`+/g) ?? []).map((run) => run.length));
  const fence = "`".repeat(longest + 1);
  return [`${fence}kdl`, source.trimEnd(), fence];
}

/**
 * Begins the talk of the draft `id`: with `words`, in place of what you asked for before, or with null with that.
 * Returns your first message, which has what is drawn already for Claude to go on from, and says so when it changes a
 * template you have. Null for a draft in which nothing was asked: its session waits for what you say there, with the
 * source you may have written yourself on its stage. The source is as `sent` gives it.
 */
export function beginTalk(dir: string, id: string, words: string | null, sent: Sent): string | null {
  const path = draftPath(dir, id);
  const kept = keptIn(path);
  if (words === null && kept.asked === "" && kept.of === null) return null;
  const asked = askedFor(words ?? kept.asked, "Say first what Claude should change");
  const { of, dsl } = kept;
  const message =
    dsl.trim() === ""
      ? asked
      : [
          of === null
            ? "This is the draft of the template so far."
            : `This is a template I have already, “${saidOf(dsl).template ?? basename(of.path)}”, as a draft to change. Saving it puts it in that template's place, so keep what it is for, and don't ask me for a name.`,
          "First open it as it is with `surface_open`, under the `id` it has, with wait=false, and with what its `# $data:` line holds as `data`. That surface is the draft. Then change it as I ask below.",
          "",
          ...inMessage(sent(dsl, of?.path ?? null)),
          "",
          asked,
        ].join("\n");
  if (message.length > MESSAGE_CHARS)
    throw new Error("This draft is too large for one message, so Claude can't change it. Change its source yourself.");
  if (asked !== kept.asked) keep(path, { ...kept, asked });
  return message;
}

/** Removes the draft `id` for good: for one that was saved as a template. */
export const dropDraft = (dir: string, id: string): void => rmSync(draftPath(dir, id));

/**
 * What the window lists of the surface drawn so far, but for what is wrong with it. Read as text and never run. A change
 * to a template has its template's name, as its shelf lists that.
 */
function drawnIn({ dsl, of }: Kept): Pick<TemplateDraft, "title" | "drawn"> {
  const drawn = dsl.trim() !== "";
  const { surface } = parseAndValidateSurface(dsl);
  const title = drawn && surface ? extractSurfaceSummary(surface).title : null;
  return { title: of ? (saidOf(dsl).template ?? title ?? basename(of.path)) : title, drawn };
}

/** Which template a draft changes, by its file's path or null for a new one, its macros, and what is wrong with its source. */
type Looked = (path: string | null, dsl: string) => Pick<TemplateDraft, "of" | "problem" | "macros">;

/** What the window lists of a draft, but for what its file couldn't be given. */
type InFile = Omit<TemplateDraft, "unkept">;

/** What the window lists of the draft `id`; null for one that went away since the folder was read. */
function draftIn(dir: string, id: string, look: Looked): InFile | null {
  const path = join(dir, `${id}.json`);
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (stat === undefined) return null;
  const changed = stat.mtimeMs;
  try {
    const kept = keptIn(path);
    const { asked, dsl, of, talk } = kept;
    return {
      ...{ id, asked, folder: talk?.cwd ?? null, changed, untouched: isUntouched(kept) },
      ...drawnIn(kept),
      ...look(of?.path ?? null, dsl),
    };
  } catch (err) {
    // It lists all the same, so that you can delete it.
    const message = err instanceof Error ? err.message : String(err);
    const problem = { message, line: null, col: null };
    const nothing = { asked: "", folder: null, title: null, drawn: false, of: null, untouched: false, macros: null };
    return { id, changed, ...nothing, problem };
  }
}

/** The ids of the drafts in `dir`, by their files' names. */
function idsIn(dir: string): string[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch (err) {
    // No draft was started yet.
    if (err instanceof Error && "code" in err && err.code === "ENOENT") return [];
    throw err;
  }
  return names.flatMap((name) => {
    const id = name.replace(/\.json$/, "");
    return name !== id && ID.test(id) ? [id] : [];
  });
}

/** Whether the Library has drafts in `dir` to show, or why they can't be read, which it says itself. */
export function hasDrafts(dir: string): boolean {
  try {
    return idsIn(dir).length > 0;
  } catch {
    return true;
  }
}

/** Your drafts in `dir`, the one changed last first. A draft whose file can't be read lists with why. */
export function listDrafts(dir: string, look: Looked): InFile[] {
  return idsIn(dir)
    .flatMap((id) => draftIn(dir, id, look) ?? [])
    .sort((a, b) => b.changed - a.changed);
}
