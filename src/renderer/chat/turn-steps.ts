// What a turn of Claude's did, for the receipt on top of its answer and the list of steps behind it. Pure.

import { REPORT_TOOL, type Report, reportOf, tellsOutcome } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import {
  extractPartialDslArg,
  extractStreamingHeader,
  extractStreamingPatchTarget,
  isSurfaceOpenToolName,
  isSurfacePatchToolName,
} from "../session/surface-store.js";
import { answersOf, ownAnswerIn } from "./Answered.js";
import { allLines, type Lines, type Outcome } from "./outcome.js";
import {
  AGENT_TOOLS,
  isLook,
  isMessage,
  isOwnQuestion,
  isPassOn,
  isProposal,
  isUnderWord,
  shortName,
  type ToolCall,
  type ToolResults,
  type ToolStatus,
  toolDetail,
  toolInput,
  toolOutputs,
  toolResults,
} from "./turn.js";

/** One thing Claude did, in the order it happened. */
export type Step =
  | { kind: "call"; key: string; call: ToolCall }
  | { kind: "thinking"; key: string; text: string }
  | { kind: "remark"; key: string; text: string };

/** The turn as it went: its steps, and Claude's other texts where it wrote them. */
export type Item = Step | { kind: "text"; key: string; text: string };

/** Whether an item is one of the turn's steps, and not a text between them. */
export const isStep = (item: Item): item is Step => item.kind !== "text";

/**
 * What stands in the open under the receipt: Claude's text, `last` for its newest, your answers, the session's notes,
 * and what it reported to its coordinator.
 */
export type Shown =
  | { kind: "text"; key: string; text: string; last: boolean }
  /** With `at` it is your answer to a coordinator's own question, and when you gave it. */
  | { kind: "answers"; key: string; answers: string[]; at?: number }
  | { kind: "started"; key: string; sessions: number; at: number | null; failed: boolean }
  | { kind: "report"; key: string; report: Report }
  | { kind: "note"; key: string; message: UIMessage };

/** A longer text than this has something to say of its own, even on the way to a call. */
const MAX_REMARK = 200;

type Part = UIMessage["parts"][number];
const written = (part: Part | undefined) => (part?.type === "text" ? part.content.trim() : "");

/**
 * Whether a text is a passing remark ("I'll read the shell first"): one short line with a call right after it, other
 * than Claude's word on how the work went, which no reader sees as a step. A text that ends its message closed a run Claude Code later went on from, and one before a question or a proposal leads up
 * to it.
 */
function isRemark(parts: readonly Part[], at: number): boolean {
  const text = written(parts[at]);
  const next = parts
    .slice(at + 1)
    .filter((p) => p.type !== "tool-result" && !(p.type === "tool-call" && tellsOutcome(p.name)))
    .find((p) => p.type !== "text" || written(p));
  const asksYou = (name: string) => name === "AskUserQuestion" || isOwnQuestion(name) || isProposal(name);
  const onItsWay = next?.type === "tool-call" && !asksYou(next.name);
  return onItsWay && text.length <= MAX_REMARK && !text.includes("\n");
}

/** The key of the turn's newest text. */
function newestText(messages: readonly UIMessage[], error: string | undefined): string | null {
  for (const m of messages.toReversed()) {
    const at = m.role === "assistant" ? m.parts.findLastIndex((p) => written(p) && written(p) !== error) : -1;
    if (at >= 0) return `${m.id}:${at}`;
  }
  return null;
}

/**
 * A question, and a proposal or a question of its own nobody refused, show in the open instead. A coordinator looks at its sessions before each
 * answer, which is about them and nothing else, so only a look that failed is a step. MoonVane shows
 * itself what `work_done` and a report say, which question a coordinator left to you, and where it is `listed`, what it
 * sent under your word.
 */
const isNoStep = ({ id, name }: ToolCall, results: ToolResults, listed: boolean) =>
  name === "AskUserQuestion" ||
  (([isProposal, isOwnQuestion, isLook, isPassOn, tellsOutcome].some((shown) => shown(name)) ||
    (listed && isUnderWord(name))) &&
    results.get(id) !== "error");

/** The ids of what a coordinator decided without you in a turn: main gave each with its message's result. */
export function decisionsIn(messages: readonly UIMessage[]): string[] {
  const outputs = toolOutputs(messages);
  return messages.flatMap((m) =>
    m.parts.flatMap((p) => {
      if (p.type !== "tool-call" || !isMessage(p.name)) return [];
      // The result can be JSON in a JSON string, so its quotes can be escaped.
      return /"decision\\?":\\?"(\w+)/.exec(outputs.get(p.id) ?? "")?.[1] ?? [];
    }),
  );
}

function stepOf(
  parts: readonly Part[],
  at: number,
  key: string,
  newest: string | null,
  results: ToolResults,
  listed: boolean,
): Step | null {
  const part = parts[at];
  if (part?.type === "tool-call") return isNoStep(part, results, listed) ? null : { kind: "call", key, call: part };
  if (part?.type === "thinking" && part.content.trim()) return { kind: "thinking", key, text: part.content.trim() };
  if (key !== newest && written(part) && isRemark(parts, at)) return { kind: "remark", key, text: written(part) };
  return null;
}

/**
 * What main's result of a proposal says: when you started its sessions, null where that isn't there, and whether
 * one of them didn't start.
 */
function startOf(output: string): { at: number | null; failed: boolean } {
  // The result can be JSON in a JSON string, so its quotes can be escaped.
  const at = /startedAt\\?":(\d+)/.exec(output)?.[1];
  return { at: at === undefined ? null : Number(at), failed: /[{,]\\?"error\\?":/.test(output) };
}

/** The link of the one session you started in a turn, where it had to wait in the queue; undefined for any other turn. */
export function queuedIn(messages: readonly UIMessage[]): string | undefined {
  const [call, ...more] = messages.flatMap((m) =>
    m.parts.flatMap((p) => (p.type === "tool-call" && isProposal(p.name) ? [p] : [])),
  );
  if (!call || more.length > 0) return undefined;
  const { sessions } = toolInput(call);
  if (!Array.isArray(sessions) || sessions.length !== 1) return undefined;
  return /"id\\?":\\?"(\w+)\\?",\\?"queued\\?":/.exec(toolOutputs(messages).get(call.id) ?? "")?.[1];
}

/** What a call shows in the open: what you did to a question or a proposal, once you have, and a report once it went. */
function inOpen(call: ToolCall, key: string, outputs: ReadonlyMap<string, string>, results: ToolResults): Shown[] {
  if (isProposal(call.name)) {
    const { sessions } = toolInput(call);
    if (results.get(call.id) !== "done" || !Array.isArray(sessions)) return [];
    return [{ kind: "started", key, sessions: sessions.length, ...startOf(outputs.get(call.id) ?? "") }];
  }
  if (call.name === REPORT_TOOL) {
    const report = results.get(call.id) === "done" ? reportOf(toolInput(call)) : null;
    return report ? [{ kind: "report", key, report }] : [];
  }
  const output = outputs.get(call.id) ?? "";
  const own = isOwnQuestion(call.name) ? ownAnswerIn(output) : null;
  if (own) return [{ kind: "answers", key, answers: [own.answer], at: own.at }];
  const answers = answersOf(call, output);
  return answers.length > 0 ? [{ kind: "answers", key, answers }] : [];
}

/**
 * Splits a turn into its steps and what stands in the open. A passing remark is a step, where it happened; Claude's
 * newest text, and every other text, stays in the open. A question shows only what you answered, once you have, and a
 * coordinator's proposal how many sessions you started. A report ends the answer, wherever in it Claude made it.
 * `error`, what broke the turn, is in neither: Claude Code writes that as Claude's words too, and it has its own band.
 * With `listed` what a coordinator decided without you stands under the turn, and is no step.
 */
export function turnParts(
  messages: readonly UIMessage[],
  error?: string,
  listed = false,
): { steps: Step[]; shown: Shown[]; inOrder: Item[] } {
  const newest = newestText(messages, error);
  const outputs = toolOutputs(messages);
  const results = toolResults(messages);
  const steps: Step[] = [];
  const shown: Shown[] = [];
  const inOrder: Item[] = [];
  for (const m of messages) {
    if (m.role !== "assistant") {
      shown.push({ kind: "note", key: m.id, message: m });
      continue;
    }
    m.parts.forEach((part, at) => {
      const key = `${m.id}:${at}`;
      const step = stepOf(m.parts, at, key, newest, results, listed);
      if (step) {
        steps.push(step);
        inOrder.push(step);
      } else if (part.type === "text" && written(part) && written(part) !== error) {
        shown.push({ kind: "text", key, text: part.content, last: key === newest });
        inOrder.push({ kind: "text", key, text: written(part) });
      } else if (part.type === "tool-call") shown.push(...inOpen(part, key, outputs, results));
    });
  }
  const isReport = (s: Shown) => s.kind === "report";
  return { inOrder, steps, shown: [...shown.filter((s) => !isReport(s)), ...shown.filter(isReport)] };
}

export type GroupKind = "changed" | "ran" | "asked" | "read";

/** One line of a group: a file, a command, a subagent. */
export interface Row {
  key: string;
  calls: readonly ToolCall[];
  label: string;
  status: ToolStatus;
  /** The id of the surface it shows. */
  surface: string | null;
  /** What it came to: `212 passed`, `exit code 1`; "" where only its status is known. */
  word: string;
  lines: Lines | null;
  /** How many of its calls went well, and how many failed; a file can be edited several times. */
  done: number;
  failed: number;
}

export interface Group {
  kind: GroupKind;
  head: string;
  /** Beside the head: what else the group holds. */
  aside: string;
  /** Beside the head of Changed: all its lines, where every file's are known. */
  lines: Lines | null;
  rows: Row[];
  /** How many rows are left out. */
  more: number;
  /** In place of rows: the first names, and how many more. */
  names: string;
}

type ReadKind = "file" | "search" | "page";
type Sorted = { kind: GroupKind; read: ReadKind | null };

export const EDITS = new Set(["Edit", "MultiEdit", "Write", "NotebookEdit"]);
const READS = new Map<string, ReadKind>([
  ["Read", "file"],
  ["Grep", "search"],
  ["Glob", "search"],
  ["WebSearch", "search"],
  ["WebFetch", "page"],
]);
const MAX_ROWS = 6;
const MAX_NAMES = 3;

const isSurface = (name: string) => isSurfaceOpenToolName(name) || isSurfacePatchToolName(name);

function sorted(name: string): Sorted {
  const read = READS.get(name) ?? null;
  if (read) return { kind: "read", read };
  if (EDITS.has(name) || isSurface(name)) return { kind: "changed", read };
  return { kind: AGENT_TOOLS.has(name) ? "asked" : "ran", read };
}

/** The group of the receipt a call is in. */
export const groupOf = (call: ToolCall): GroupKind => sorted(call.name).kind;

/** The calls that asked a subagent, each of which has a row in its turn's receipt. */
export function subagentCalls(messages: readonly UIMessage[]): ReadonlySet<string> {
  const parts = messages.flatMap((m) => m.parts);
  return new Set(parts.flatMap((p) => (p.type === "tool-call" && AGENT_TOOLS.has(p.name) ? [p.id] : [])));
}

const count = (n: number, noun: string, many = `${noun}s`) => `${n} ${n === 1 ? noun : many}`;

/** How many files a turn's calls changed; an edit that failed changed none. */
export function filesChanged(calls: readonly ToolCall[], results: ToolResults): number {
  const edits = calls.filter((c) => EDITS.has(c.name) && results.get(c.id) === "done");
  return new Set(edits.flatMap((c) => inputPath(c) ?? [])).size;
}

/** The whole paths of the files Claude changed in these messages. */
export function changedPaths(messages: readonly UIMessage[]): ReadonlySet<string> {
  const results = toolResults(messages);
  const calls = messages.flatMap((m) => m.parts).filter((p) => p.type === "tool-call" && EDITS.has(p.name));
  return new Set((calls as ToolCall[]).flatMap((c) => (results.get(c.id) === "done" ? (inputPath(c) ?? []) : [])));
}

/** The surface a call opened or patched, its title where the call names one. */
export function surfaceOf(call: ToolCall): { id: string | null; title: string | null } {
  const dsl = extractPartialDslArg(call.arguments) ?? "";
  if (isSurfacePatchToolName(call.name)) return { id: extractStreamingPatchTarget(dsl), title: null };
  const { surfaceId, title } = extractStreamingHeader(dsl);
  return { id: surfaceId, title };
}

/** The file a call was on. */
export const inputPath = (call: ToolCall): string | null => {
  const input = toolInput(call);
  const path = input.file_path ?? input.notebook_path;
  return typeof path === "string" && path ? path : null;
};

const lastOf = (path: string, parts: number) => path.split(/[\\/]/).filter(Boolean).slice(-parts).join("/");

/** Each path's file name, with as many of its folders as tell it from the others. */
export function fileNames(paths: readonly string[]): (path: string) => string {
  const all = [...new Set(paths)];
  return (path) => {
    const depth = path.split(/[\\/]/).filter(Boolean).length;
    for (let parts = 1; parts < depth; parts++) {
      const name = lastOf(path, parts);
      if (!all.some((other) => other !== path && lastOf(other, parts) === name)) return name;
    }
    return path;
  };
}

/** A row with no file: a surface's newest title, a command as it is, another tool by its short name. */
function callLabel(calls: readonly [ToolCall, ...ToolCall[]]): string {
  const [first] = calls;
  if (isSurface(first.name)) return stepDetail(calls.findLast((c) => surfaceOf(c).title) ?? first);
  return sorted(first.name).kind === "ran" && first.name !== "Bash" ? shortName(first.name) : toolDetail(first);
}

/** What a call's row stands for: the file, the surface, else the call itself. */
function rowKey(call: ToolCall): string {
  const surface = isSurface(call.name) ? surfaceOf(call).id : null;
  return inputPath(call) ?? (surface ? `surface ${surface}` : call.id);
}

/** One row a file, surface or call, in the order they first came up; its status is its newest call's. */
function rowsOf(calls: readonly ToolCall[], outcome: (call: ToolCall) => Outcome): Row[] {
  const nameOf = fileNames(calls.flatMap((c) => inputPath(c) ?? []));
  const byKey = new Map<string, [ToolCall, ...ToolCall[]]>();
  for (const call of calls) {
    const same = byKey.get(rowKey(call));
    if (same) same.push(call);
    else byKey.set(rowKey(call), [call]);
  }
  return [...byKey].map(([key, own]) => {
    const [first] = own;
    const path = inputPath(first);
    const went = own.map(outcome);
    const newest = went.at(-1);
    return {
      key,
      calls: own,
      label: path ? nameOf(path) : callLabel(own),
      status: went.some((o) => o.status === "running") ? "running" : (newest?.status ?? "idle"),
      surface: isSurface(first.name) ? surfaceOf(first).id : null,
      word: newest?.word ?? "",
      lines: allLines(went.filter((o) => o.status === "done").map((o) => o.lines)),
      done: went.filter((o) => o.status === "done").length,
      failed: went.filter((o) => o.status === "error").length,
    };
  });
}

/** At most six rows, in order: those that failed or still run always, then the newest. */
export function atMostSix(rows: Row[]): { rows: Row[]; more: number } {
  if (rows.length <= MAX_ROWS) return { rows, more: 0 };
  const must = rows.filter((r) => r.failed > 0 || r.status === "running");
  const room = Math.max(0, MAX_ROWS - must.length);
  const rest = rows.filter((r) => !must.includes(r));
  const kept = new Set([...must, ...rest.slice(rest.length - room)]);
  return { rows: rows.filter((r) => kept.has(r)), more: rows.length - kept.size };
}

const wentWell = (rows: readonly Row[]) => rows.filter((r) => r.done > 0).length;
const areRunning = (rows: readonly Row[]) => rows.filter((r) => r.status === "running").length;

function changed(calls: readonly ToolCall[], outcome: (call: ToolCall) => Outcome): Group {
  const files = rowsOf(
    calls.filter((c) => !isSurface(c.name)),
    outcome,
  );
  const surfaces = rowsOf(
    calls.filter((c) => isSurface(c.name)),
    outcome,
  );
  // An edit that failed, or still runs, hasn't changed its file.
  const what = (of: (rows: readonly Row[]) => number) =>
    [of(files) && count(of(files), "file"), of(surfaces) && count(of(surfaces), "surface")].filter(Boolean).join(", ");
  let head = "Changed nothing";
  if (what(wentWell)) head = `Changed ${what(wentWell)}`;
  else if (what(areRunning)) head = `Changing ${what(areRunning)}`;
  const lines = allLines(files.filter((r) => r.done > 0).map((r) => r.lines));
  return { kind: "changed", head, aside: "", lines, names: "", ...atMostSix(rowsOf(calls, outcome)) };
}

function ran(calls: readonly ToolCall[], outcome: (call: ToolCall) => Outcome): Group {
  const noun = calls.every((c) => c.name === "Bash") ? "command" : "tool";
  const running = calls.filter((c) => outcome(c).status === "running").length;
  const ended = calls.filter((c) => outcome(c).status !== "running" && !outcome(c).denied).length;
  let head = ended ? `Ran ${count(ended, noun)}` : "Ran nothing";
  if (running) head = ended ? `Ran ${ended}, running ${running}` : `Running ${count(running, noun)}`;
  return { kind: "ran", head, aside: "", lines: null, names: "", ...atMostSix(rowsOf(calls, outcome)) };
}

/** All its rows: which to leave out waits for how the agents do, as one can outlive its call (`AskedRows`). */
function asked(calls: readonly ToolCall[], outcome: (call: ToolCall) => Outcome): Group {
  const head = calls.length === 1 ? "Asked a subagent" : `Asked ${calls.length} subagents`;
  return { kind: "asked", head, aside: "", lines: null, names: "", rows: rowsOf(calls, outcome), more: 0 };
}

/** Files as a count with the first names; only what failed, stopped or still runs has a row of its own. */
function read(calls: readonly ToolCall[], outcome: (call: ToolCall) => Outcome): Group {
  const of = (kind: ReadKind) =>
    rowsOf(
      calls.filter((c) => READS.get(c.name) === kind),
      outcome,
    );
  const kinds = [
    { rows: of("file"), head: "Read", noun: "file", many: "files" },
    { rows: of("search"), head: "Made", noun: "search", many: "searches" },
    { rows: of("page"), head: "Read", noun: "page", many: "pages" },
  ];
  const rows = kinds.flatMap((k) => k.rows);
  const [first, ...rest] = kinds.filter((k) => wentWell(k.rows) > 0);
  const clean = (first?.rows ?? []).filter((r) => r.done > 0).map((r) => r.label);
  const left = clean.length - MAX_NAMES;
  let head = areRunning(rows) ? "Reading" : "Read nothing";
  if (first) head = `${first.head} ${count(clean.length, first.noun, first.many)}`;
  return {
    kind: "read",
    head,
    aside: rest.map((k) => count(wentWell(k.rows), k.noun, k.many)).join(", "),
    lines: null,
    names: left > 0 ? `${clean.slice(0, MAX_NAMES).join(", ")} and ${left} more` : clean.join(", "),
    ...atMostSix(rows.filter((r) => r.status !== "done" || r.failed > 0)),
  };
}

/** A turn's calls in up to four groups, always in this order; one with nothing in it is left out. */
export function receiptGroups(calls: readonly ToolCall[], outcome: (call: ToolCall) => Outcome): Group[] {
  const build = { changed, ran, asked, read };
  return (["changed", "ran", "asked", "read"] as const).flatMap((kind) => {
    const own = calls.filter((c) => sorted(c.name).kind === kind);
    return own.length > 0 ? [build[kind](own, outcome)] : [];
  });
}

/** What a step did, for its line in the list: `Read`, or `Reading` while it runs. */
export function stepVerb(call: ToolCall, status: ToolStatus): string {
  const { kind, read: what } = sorted(call.name);
  const [past, now] = {
    changed: isSurfaceOpenToolName(call.name) ? ["Opened", "Opening"] : ["Edited", "Editing"],
    ran: ["Ran", "Running"],
    asked: ["Asked", "Asking"],
    read: what === "search" ? ["Searched", "Searching"] : ["Read", "Reading"],
  }[kind] as [string, string];
  return status === "running" ? now : past;
}

/** What a step was on: a whole path or command, a surface's title, and a tool's short name before its input. */
export function stepDetail(call: ToolCall): string {
  if (isSurface(call.name)) {
    const { id, title } = surfaceOf(call);
    return title ?? id ?? shortName(call.name);
  }
  const own = call.name === "Bash" || sorted(call.name).kind !== "ran";
  const detail = toolDetail(call);
  return own || detail === shortName(call.name) ? detail : `${shortName(call.name)} · ${detail}`;
}
