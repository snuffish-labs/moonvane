// A conversation that goes on in another folder, also on another computer (plan SV9): what Claude Code and MoonVane keep
// of it, taken from where it was and put where a resume in the new folder finds it.

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { isObject } from "../json-file.js";
import { type Noted, type SaidBy, saidByOf } from "../protocol.js";
import { keepChecklist, readChecklist } from "../session/checklist-store.js";
import { defaultSurfaceHistoryDir } from "../surfaces/history-store.js";
import { findTranscript, PROJECTS_ROOT } from "./cwd.js";
import { SESSION_ID } from "./history.js";
import { keepSaid, readSaid } from "./said.js";

export type Carried = {
  id: string;
  /** The folder it ran in. */
  from: string;
  transcript: string;
  /** What Claude Code keeps in a folder beside it, such as its subagents' conversations: each in base64. */
  beside: { path: string; base64: string }[];
  /** Who wrote each message that isn't yours. */
  said: [message: string, by: SaidBy][];
  checklist: Noted[];
  /** Its surfaces, as their log has them. */
  surfaces: string;
};

/** Where its transcript is here, in each folder it ran in. */
const transcriptsOf = (id: string) =>
  existsSync(PROJECTS_ROOT)
    ? readdirSync(PROJECTS_ROOT)
        .map((project) => join(PROJECTS_ROOT, project, `${id}.jsonl`))
        .filter((file) => existsSync(file))
    : [];

const surfacesOf = (id: string) => join(defaultSurfaceHistoryDir(), `${id}.jsonl`);

/** What is kept of conversation `id`, which ran in `from`. */
export function carry(id: string, from: string): Carried {
  const file = findTranscript(id);
  const transcript = readFileSync(file, "utf8");
  const folder = file.slice(0, -".jsonl".length);
  const beside = existsSync(folder)
    ? readdirSync(folder, { recursive: true, encoding: "utf8" }).filter((path) => statSync(join(folder, path)).isFile())
    : [];
  return {
    // As Claude Code writes it, which goes by where a link leads.
    ...{ id, from: realpathSync(from), transcript },
    beside: beside.map((path) => ({ path, base64: readFileSync(join(folder, path), "base64") })),
    said: [...readSaid()].filter(([message]) => transcript.includes(message)),
    checklist: readChecklist(id),
    surfaces: existsSync(surfacesOf(id)) ? readFileSync(surfacesOf(id), "utf8") : "",
  };
}

/** A file in that folder, by names that can't lead out of it. */
const isInside = (path: unknown): path is string =>
  typeof path === "string" && !/[\\\0]/.test(path) && path.split("/").every((name) => !["", ".", ".."].includes(name));

/** What another computer says is one, checked; null for anything else. */
export function carriedOf(value: unknown): Carried | null {
  const { id, from, transcript, beside, said, checklist, surfaces } = isObject(value) ? value : {};
  const texts = [id, from, transcript, surfaces].every((one) => typeof one === "string");
  if (!texts || !SESSION_ID.test(String(id)) || ![beside, said, checklist].every(Array.isArray)) return null;
  const files = (beside as unknown[]).every(
    (one) => isObject(one) && isInside(one.path) && typeof one.base64 === "string",
  );
  const signed = (said as unknown[]).every(
    (one) => Array.isArray(one) && typeof one[0] === "string" && saidByOf(one[1]),
  );
  return files && signed ? (value as Carried) : null;
}

/** Where Claude Code keeps the conversations of sessions in `folder`. */
function projectOf(folder: string): string {
  const name = realpathSync(folder)
    .normalize("NFC")
    .replace(/[^a-zA-Z0-9]/g, "-");
  // It shortens a longer one in a way of its own.
  if (name.length > 200) throw new Error(`The path of ${folder} is too long for a conversation to come along.`);
  return join(PROJECTS_ROOT, name);
}

/** Where what was in a folder beside it is, for a session that goes on in `folder`; null when nothing was. */
export const keptBeside = ({ id, beside }: Carried, folder: string): string | null =>
  beside.length > 0 ? join(projectOf(folder), id) : null;

/** An entry of a conversation that ran in `from`, as it is for `to`; none for what only the computer it was on can use. */
function entryFor(line: string, from: string, to: string): string[] {
  if (line.trim() === "") return [];
  let entry: unknown;
  try {
    entry = JSON.parse(line);
  } catch {
    // Cut off by a crash. Claude Code passes over it too.
    return [];
  }
  if (!isObject(entry)) return [];
  // They name files it kept of that folder, to rewind to. Here a rewind would find none, or delete what it thinks is new.
  if (entry.type === "file-history-snapshot") return [];
  const { cwd } = entry;
  const isIn = typeof cwd === "string" && (cwd === from || cwd.startsWith(`${from}/`));
  return [isIn ? JSON.stringify({ ...entry, cwd: `${to}${cwd.slice(from.length)}` }) : line];
}

const entriesFor = (text: string, from: string, to: string) =>
  text
    .split("\n")
    .flatMap((line) => entryFor(line, from, to))
    .map((line) => `${line}\n`)
    .join("");

/**
 * Puts `carried` where a session in `folder` goes on with it. Gives what takes it away again, for when the session stays
 * where it is after all. A copy from a time before, such as when MoonVane was ended in the middle, is set aside under
 * another name: with two, nobody could say which is the conversation.
 */
export function settle(carried: Carried, folder: string): () => void {
  const { id, from, beside, said, checklist, surfaces } = carried;
  const project = projectOf(folder);
  const to = realpathSync(folder);
  const file = join(project, `${id}.jsonl`);
  const before = transcriptsOf(id).map((one) => ({ from: one, to: `${one}.before-${Date.now()}` }));
  for (const old of before) renameSync(old.from, old.to);
  const undo = () => {
    for (const one of [file, join(project, id), surfacesOf(id)]) rmSync(one, { recursive: true, force: true });
    for (const old of before) renameSync(old.to, old.from);
  };
  const write = (path: string, data: string | Buffer) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, data, { mode: 0o600 });
  };
  try {
    for (const { path, base64 } of beside) {
      const data = Buffer.from(base64, "base64");
      write(join(project, id, path), path.endsWith(".jsonl") ? entriesFor(data.toString(), from, to) : data);
    }
    write(file, entriesFor(carried.transcript, from, to));
    if (surfaces) write(surfacesOf(id), surfaces);
    if (checklist.length > 0) keepChecklist(id, checklist);
    for (const [message, by] of said) keepSaid(message, by);
  } catch (err) {
    undo();
    throw err;
  }
  return undo;
}
