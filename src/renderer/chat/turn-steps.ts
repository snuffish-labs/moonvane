// What a turn of Claude's did, for the receipt on top of its answer and the list of steps behind it. Pure.

import type { UIMessage } from "@tanstack/ai";
import {
  extractPartialDslArg,
  extractStreamingHeader,
  extractStreamingPatchTarget,
  isSurfaceOpenToolName,
  isSurfacePatchToolName,
} from "../session/surface-store.js";
import { AGENT_TOOLS, shortName, type ToolCall, type ToolStatus, toolDetail, toolInput } from "./turn.js";

/** One thing Claude did, in the order it happened. */
export type Step =
  | { kind: "call"; key: string; call: ToolCall }
  | { kind: "thinking"; key: string; text: string }
  | { kind: "remark"; key: string; text: string };

/** What stands in the open under the receipt: Claude's text, `last` for its newest, and the session's notes. */
export type Shown =
  { kind: "text"; key: string; text: string; last: boolean } | { kind: "note"; key: string; message: UIMessage };

type Piece = Step | Extract<Shown, { kind: "note" }>;

function pieces(messages: readonly UIMessage[]): Piece[] {
  const out: Piece[] = [];
  for (const m of messages) {
    if (m.role !== "assistant") out.push({ kind: "note", key: m.id, message: m });
    else
      m.parts.forEach((part, at) => {
        const key = `${m.id}:${at}`;
        // The question card shows AskUserQuestion.
        if (part.type === "tool-call" && part.name !== "AskUserQuestion") out.push({ kind: "call", key, call: part });
        else if (part.type === "thinking" && part.content.trim())
          out.push({ kind: "thinking", key, text: part.content.trim() });
        else if (part.type === "text" && part.content.trim()) out.push({ kind: "remark", key, text: part.content });
      });
  }
  return out;
}

/**
 * Splits a turn into its steps and what stands in the open. A line Claude wrote on its way to a later text ("I'll read
 * the shell first") is a step, where it happened; its newest text, and any of more than one line, stays in the open.
 */
export function turnParts(messages: readonly UIMessage[]): { steps: Step[]; shown: Shown[] } {
  const all = pieces(messages);
  const newest = all.findLastIndex((p) => p.kind === "remark");
  const steps: Step[] = [];
  const shown: Shown[] = [];
  all.forEach((piece, i) => {
    if (piece.kind === "note") shown.push(piece);
    else if (piece.kind !== "remark") steps.push(piece);
    else {
      const next = all.slice(i + 1).find((p) => p.kind !== "note")?.kind;
      const onItsWay = i < newest && (next === "call" || next === "thinking") && !piece.text.trim().includes("\n");
      if (onItsWay) steps.push(piece);
      else shown.push({ kind: "text", key: piece.key, text: piece.text, last: i === newest });
    }
  });
  return { steps, shown };
}

export type GroupKind = "changed" | "ran" | "asked" | "read";

/** One line of a group: a file, a command, a subagent. */
export interface Row {
  key: string;
  label: string;
  status: ToolStatus;
  /** The file it opens. */
  path: string | null;
  /** How many of its calls failed; a file can be edited several times. */
  failed: number;
}

export interface Group {
  kind: GroupKind;
  head: string;
  /** Beside the head: what else the group holds. */
  aside: string;
  rows: Row[];
  /** How many rows are left out. */
  more: number;
  /** In place of rows: the first names, and how many more. */
  names: string;
}

type ReadKind = "file" | "search" | "page";
type Sorted = { kind: GroupKind; read: ReadKind | null };

const EDITS = new Set(["Edit", "MultiEdit", "Write", "NotebookEdit"]);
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

const count = (n: number, noun: string, many = `${noun}s`) => `${n} ${n === 1 ? noun : many}`;

/** The surface a call opened or patched, its title where the call names one. */
export function surfaceOf(call: ToolCall): { id: string | null; title: string | null } {
  const dsl = extractPartialDslArg(call.arguments) ?? "";
  if (isSurfacePatchToolName(call.name)) return { id: extractStreamingPatchTarget(dsl), title: null };
  const { surfaceId, title } = extractStreamingHeader(dsl);
  return { id: surfaceId, title };
}

const inputPath = (call: ToolCall): string | null => {
  const input = toolInput(call);
  const path = input.file_path ?? input.notebook_path;
  return typeof path === "string" && path ? path : null;
};

const lastOf = (path: string, parts: number) => path.split(/[\\/]/).filter(Boolean).slice(-parts).join("/");

/** Each path's file name, with its folder where two of them share one. */
function fileNames(paths: readonly string[]): (path: string) => string {
  const seen = new Map<string, number>();
  for (const path of new Set(paths)) seen.set(lastOf(path, 1), (seen.get(lastOf(path, 1)) ?? 0) + 1);
  return (path) => lastOf(path, (seen.get(lastOf(path, 1)) ?? 0) > 1 ? 2 : 1);
}

/** One row a file, surface or call, in the order they first came up; its status is its newest call's. */
function rowsOf(calls: readonly ToolCall[], status: (call: ToolCall) => ToolStatus): Row[] {
  const nameOf = fileNames(calls.flatMap((c) => inputPath(c) ?? []));
  const rows = new Map<string, Row>();
  for (const call of calls) {
    const path = inputPath(call);
    const surface = isSurface(call.name) ? surfaceOf(call) : null;
    const key = path ?? (surface?.id ? `surface ${surface.id}` : call.id);
    const before = rows.get(key);
    const now = status(call);
    rows.set(key, {
      key,
      label: path ? nameOf(path) : (surface?.title ?? before?.label ?? surface?.id ?? toolDetail(call)),
      status: before?.status === "running" ? "running" : now,
      path,
      failed: (before?.failed ?? 0) + (now === "error" ? 1 : 0),
    });
  }
  return [...rows.values()];
}

/** At most six rows, in order: those that failed or still run always, then the newest. */
function atMostSix(rows: Row[]): { rows: Row[]; more: number } {
  if (rows.length <= MAX_ROWS) return { rows, more: 0 };
  const must = rows.filter((r) => r.failed > 0 || r.status === "running");
  const room = Math.max(0, MAX_ROWS - must.length);
  const rest = rows.filter((r) => !must.includes(r));
  const kept = new Set([...must, ...rest.slice(rest.length - room)]);
  return { rows: rows.filter((r) => kept.has(r)), more: rows.length - kept.size };
}

function changed(calls: readonly ToolCall[], status: (call: ToolCall) => ToolStatus): Group {
  const rows = rowsOf(calls, status);
  const surfaces = rowsOf(
    calls.filter((c) => isSurface(c.name)),
    status,
  ).length;
  const files = rows.length - surfaces;
  const what = [files && count(files, "file"), surfaces && count(surfaces, "surface")].filter(Boolean).join(", ");
  return { kind: "changed", head: `Changed ${what}`, aside: "", names: "", ...atMostSix(rows) };
}

function ran(calls: readonly ToolCall[], status: (call: ToolCall) => ToolStatus): Group {
  const noun = calls.every((c) => c.name === "Bash") ? "command" : "tool";
  const running = calls.filter((c) => status(c) === "running").length;
  const ended = calls.length - running;
  let head = `Ran ${count(ended, noun)}`;
  if (running) head = ended ? `Ran ${ended}, running ${running}` : `Running ${count(running, noun)}`;
  return { kind: "ran", head, aside: "", names: "", ...atMostSix(rowsOf(calls, status)) };
}

function asked(calls: readonly ToolCall[], status: (call: ToolCall) => ToolStatus): Group {
  const head = calls.length === 1 ? "Asked a subagent" : `Asked ${calls.length} subagents`;
  return { kind: "asked", head, aside: "", names: "", ...atMostSix(rowsOf(calls, status)) };
}

/** Files as a count with the first names; only what failed, stopped or still runs has a row of its own. */
function read(calls: readonly ToolCall[], status: (call: ToolCall) => ToolStatus): Group {
  const of = (kind: ReadKind) =>
    rowsOf(
      calls.filter((c) => READS.get(c.name) === kind),
      status,
    );
  const kinds = [
    { rows: of("file"), head: "Read", noun: "file", many: "files" },
    { rows: of("search"), head: "Made", noun: "search", many: "searches" },
    { rows: of("page"), head: "Read", noun: "page", many: "pages" },
  ].filter((k) => k.rows.length > 0);
  const [first, ...rest] = kinds;
  const clean = (first?.rows ?? []).filter((r) => r.status === "done").map((r) => r.label);
  const left = clean.length - MAX_NAMES;
  const names = left > 0 ? `${clean.slice(0, MAX_NAMES).join(", ")} and ${left} more` : clean.join(", ");
  return {
    kind: "read",
    head: first ? `${first.head} ${count(first.rows.length, first.noun, first.many)}` : "",
    aside: rest.map((k) => count(k.rows.length, k.noun, k.many)).join(", "),
    names,
    ...atMostSix(kinds.flatMap((k) => k.rows).filter((r) => r.status !== "done" || r.failed > 0)),
  };
}

/** A turn's calls in up to four groups, always in this order; one with nothing in it is left out. */
export function receiptGroups(calls: readonly ToolCall[], status: (call: ToolCall) => ToolStatus): Group[] {
  const build = { changed, ran, asked, read };
  return (["changed", "ran", "asked", "read"] as const).flatMap((kind) => {
    const own = calls.filter((c) => sorted(c.name).kind === kind);
    return own.length > 0 ? [build[kind](own, status)] : [];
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
