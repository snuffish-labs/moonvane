// A session's checklist: what Claude set out to do, how far it is, and the choices it made for the user. Claude keeps it
// with two tools of MoonVane's own, and MoonVane keeps it by session id, since a compact takes calls out of Claude Code's
// transcript and a fork or a rewind starts Claude Code's own task list over.

import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createSdkMcpServer, type McpSdkServerConfigWithInstance, tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { SESSION_ID } from "../history.js";
import type { ChecklistItem, Choice, Noted } from "../protocol.js";
import { extractToolUseId } from "../surfaces/feature.js";
import type { PendingAsker } from "./pending-work.js";

export const CHECKLIST_SERVER = "moonvane-checklist";

export const CHECKLIST_PROMPT = `## The checklist
MoonVane shows the user the list you keep with \`checklist\`, so they can come back and see what the work consists of and where it is. When a request takes three or more separate steps, call it before you start on the first, and again each time one is started, done, added or dropped, always with the whole list. Call it together with the tools of the step you go on with, so that it costs no time, and don't save the updates for the end. Write each as a short line the user would recognize, not a tool call. Make no list for a question or a small change. Another list you keep elsewhere doesn't take its place.

## Choices you make for the user
When you settle something the user didn't, and they could reasonably have wanted it another way, call \`note_choice\` as you make it, with what you chose, what you chose it over and why. MoonVane shows it, so they can object. Don't note what the user, the project's rules or the existing code already settled, or details of how the code is written.`;

const text = z.string().regex(/\S/);
const items = z.array(
  z.object({
    text: text.describe("What it is, in one short line the user would recognize"),
    status: z.enum(["waiting", "doing", "done"]),
  }),
);
const choice = {
  choice: text.describe("What you chose, in one short sentence"),
  over: text.describe("What you chose it over, as it would go on after “Instead of”: “one row per item”"),
  why: text.describe("Why, in one short sentence that goes on after a colon"),
};
const kept = z.array(
  z.object({ message: z.string(), items: items.exactOptional(), choices: z.array(z.object(choice)) }),
);

const settled = (list: readonly ChecklistItem[]): ChecklistItem[] =>
  list.map((item) => (item.status === "doing" ? { ...item, status: "waiting" } : item));

/** Nothing is under way once Claude isn't at work, whatever it last said. */
const atRest = (noted: readonly Noted[]): Noted[] =>
  noted.map((n) => (n.items ? { ...n, items: settled(n.items) } : n));

/** One session's checklist, under the message Claude had read last when it said each thing. */
export class Checklist {
  private noted: readonly Noted[] = [];
  /** The last message Claude read. No message has the id "": a call before the first one stands under none. */
  private at = "";

  /** `onChange` gets the whole of it whenever Claude, or a turn's end, changed it. */
  constructor(private onChange: (noted: readonly Noted[]) => void) {}

  current(): readonly Noted[] {
    return this.noted;
  }

  /** Claude reads the user's message `id` now: what it says from here on comes after it. */
  read(id: string): void {
    this.at = id;
  }

  /** The whole list as Claude has it now, in place of the one before. */
  list(list: ChecklistItem[]): void {
    this.note((under) => ({ ...under, items: list }));
  }

  chose(made: Choice): void {
    this.note((under) => ({ ...under, choices: [...under.choices, made] }));
  }

  private note(change: (under: Noted) => Noted): void {
    const last = this.noted.at(-1);
    const own = last?.message === this.at ? last : { message: this.at, choices: [] };
    this.noted = [...this.noted.filter((n) => n !== own), change(own)];
    this.onChange(this.noted);
  }

  /** The conversation starts over, as after `/clear`: what was said before isn't about it. */
  startOver(): void {
    if (this.noted.length === 0) return;
    this.noted = [];
    this.onChange(this.noted);
  }

  /** The turn ended, however it did. */
  turnEnded(): void {
    if (!this.noted.some((n) => n.items?.some((i) => i.status === "doing"))) return;
    this.noted = atRest(this.noted);
    this.onChange(this.noted);
  }

  /** What stays of it when the chat is cut just before a message: `cut` has the ids of that one and those after it. */
  before(cut: ReadonlySet<string>): readonly Noted[] {
    const from = this.noted.findIndex((n) => cut.has(n.message));
    return from < 0 ? this.noted : this.noted.slice(0, from);
  }

  /** Goes on with what was kept: of the session that is resumed or copied, or from before a rewind. */
  goOnWith(noted: readonly Noted[]): void {
    this.noted = atRest(noted);
    this.at = noted.at(-1)?.message ?? "";
  }
}

const answer = (said: string, isError = false) => ({
  content: [{ type: "text" as const, text: said }],
  ...(isError && { isError }),
});

type AskerFor = (toolUseId: string | undefined) => PendingAsker;

/** The tools Claude keeps it with. A subagent has the session's tools too, and its part isn't the session's work. */
export function checklistTools(checklist: Pick<Checklist, "list" | "chose">, askerFor: AskerFor) {
  const fromSubagent = (extra: unknown) => askerFor(extractToolUseId(extra)).kind === "subagent";
  const refused = answer("Only the session's main agent keeps the checklist. Say it in your answer instead.", true);
  const list = tool(
    "checklist",
    "Show the user what the work consists of and how far it is: the whole list, each time it changes.",
    { items: items.describe("Every item, in order, also those that are done") },
    async (input, extra) => {
      if (fromSubagent(extra)) return refused;
      checklist.list(input.items);
      return answer("Shown.");
    },
  );
  const noteChoice = tool("note_choice", "Show the user a choice you made for them.", choice, async (input, extra) => {
    if (fromSubagent(extra)) return refused;
    checklist.chose(input);
    return answer("Shown.");
  });
  return [list, noteChoice] as const;
}

export const checklistServer = (...of: Parameters<typeof checklistTools>): McpSdkServerConfigWithInstance =>
  createSdkMcpServer({
    name: CHECKLIST_SERVER,
    version: "1.0.0",
    tools: [...checklistTools(...of)],
    // Behind tool search Claude never looks them up, so there would be no list.
    alwaysLoad: true,
  });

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
  let json: string;
  try {
    json = readFileSync(fileOf(sessionId), "utf8");
  } catch (err) {
    if (err instanceof Error && "code" in err && err.code === "ENOENT") return [];
    throw err;
  }
  return atRest(kept.parse(JSON.parse(json)));
}
