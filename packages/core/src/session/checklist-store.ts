// A session's checklist as it is kept between runs. Apart from `checklist.ts`, so that main can read it without
// the Agent SDK.

import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { SESSION_ID } from "../conversation/history.js";
import { isObject } from "../json-file.js";
import type { ChecklistItem, Choice, Noted } from "../protocol.js";

const STATUSES: readonly unknown[] = ["waiting", "doing", "done"] satisfies ChecklistItem["status"][];

const isItem = (v: unknown): v is ChecklistItem =>
  isObject(v) && typeof v.text === "string" && STATUSES.includes(v.status);
const isChoice = (v: unknown): v is Choice =>
  isObject(v) && [v.choice, v.over, v.why].every((said) => typeof said === "string");
const isNoted = (v: unknown): v is Noted =>
  isObject(v) &&
  typeof v.message === "string" &&
  (v.items === undefined || (Array.isArray(v.items) && v.items.every(isItem))) &&
  Array.isArray(v.choices) &&
  v.choices.every(isChoice);

const settled = (list: readonly ChecklistItem[]): ChecklistItem[] =>
  list.map((item) => (item.status === "doing" ? { ...item, status: "waiting" } : item));

/** Nothing is under way once Claude isn't at work, whatever it last said. */
export const atRest = (noted: readonly Noted[]): Noted[] =>
  noted.map((n) => (n.items ? { ...n, items: settled(n.items) } : n));

const fileOf = (sessionId: string) => {
  if (!SESSION_ID.test(sessionId)) throw new Error(`"${sessionId}" is not a session id`);
  return join(homedir(), ".moonvane", "checklists", `${sessionId}.json`);
};

/** Throws when it can't be written. Readable by this user only, as it says what they work on. */
export function keepChecklist(sessionId: string, noted: readonly Noted[]): void {
  const file = fileOf(sessionId);
  mkdirSync(join(file, ".."), { recursive: true });
  // Written beside it and renamed over it, so a crash mid-write leaves the old one.
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(noted), { mode: 0o600 });
  // One left from a crash keeps the mode it had.
  chmodSync(tmp, 0o600);
  renameSync(tmp, file);
}

/** What was kept for the session; empty when nothing was. Throws when that can't be read. */
export function readChecklist(sessionId: string): Noted[] {
  const file = fileOf(sessionId);
  let json: string;
  try {
    json = readFileSync(file, "utf8");
  } catch (err) {
    if (err instanceof Error && "code" in err && err.code === "ENOENT") return [];
    throw err;
  }
  const kept: unknown = JSON.parse(json);
  if (!Array.isArray(kept) || !kept.every(isNoted)) throw new Error(`${file} isn't a checklist`);
  return atRest(kept);
}
