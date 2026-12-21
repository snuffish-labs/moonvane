// MoonVane DSL reply codec: serializes and parses compact `reply "<surface-id>" { ... }` intent blocks.

import type { Diagnostic, DslNode, DslValue, JsonObject, JsonValue, SurfaceReply } from "./ast.js";
import { parseDsl } from "./parser.js";
import { dslValueToJson } from "./state.js";

function quoteString(value: string): string {
  const escaped = value
    .replaceAll("\\", "\\\\")
    .replaceAll('"', '\\"')
    .replaceAll("\n", "\\n")
    .replaceAll("\r", "\\r")
    .replaceAll("\t", "\\t");
  return `"${escaped}"`;
}

function serializeJsonValue(val: JsonValue): string {
  if (typeof val === "string") return quoteString(val);
  if (typeof val === "number" || typeof val === "boolean") return String(val);
  if (val === null) return "null";
  if (Array.isArray(val)) return `[${val.map(serializeJsonValue).join(", ")}]`;
  return quoteString(JSON.stringify(val));
}

function appendReplyScores(lines: string[], scores: Readonly<Record<string, Record<string, number>>>): void {
  const entries: string[] = [];
  for (const [choice, criteria] of Object.entries(scores)) {
    for (const [criterion, score] of Object.entries(criteria)) {
      entries.push(`${choice}.${criterion}=${score}`);
    }
  }
  if (entries.length > 0) lines.push(`  score ${entries.join(" ")}`);
}

function appendAnnotations(lines: string[], reply: SurfaceReply): void {
  for (const edit of reply.edits ?? []) {
    lines.push(`  edit @${edit.target} ${quoteString(edit.before)} -> ${quoteString(edit.after)}`);
  }
  for (const comment of reply.comments ?? []) {
    lines.push(`  comment @${comment.target} ${quoteString(comment.note)}`);
  }
  for (const [name, value] of Object.entries(reply.tokens ?? {})) {
    lines.push(`  token ${name} ${quoteString(value)}`);
  }
}

/** Serializes structured user intent into a compact, human- and agent-readable DSL reply block. */
export function serializeReply(reply: SurfaceReply): string {
  const lines: string[] = [`reply ${quoteString(reply.surfaceId)} {`];

  if (reply.pick?.length) lines.push(`  pick ${reply.pick.map(quoteString).join(" ")}`);
  if (reply.action) {
    const input = reply.action.input !== undefined ? ` input=${quoteString(reply.action.input)}` : "";
    lines.push(`  action ${quoteString(reply.action.name)}${input}`);
  }
  if (reply.mix && Object.keys(reply.mix).length > 0) {
    lines.push(
      `  mix ${Object.entries(reply.mix)
        .map(([part, opt]) => `${part}=${quoteString(opt)}`)
        .join(" ")}`,
    );
  }
  if (reply.scores) appendReplyScores(lines, reply.scores);
  appendAnnotations(lines, reply);
  if (reply.ui && Object.keys(reply.ui).length > 0) {
    lines.push(
      `  ui { ${Object.entries(reply.ui)
        .map(([k, v]) => `${k}=${serializeJsonValue(v)}`)
        .join(", ")} }`,
    );
  }
  if (reply.note) lines.push(`  note ${quoteString(reply.note)}`);

  lines.push("}");
  return lines.join("\n");
}

function textOf(val: DslValue | undefined): string | null {
  if (!val) return null;
  if (val.kind === "string" || val.kind === "ident") return val.value;
  return null;
}

function refTargetOf(val: DslValue | undefined): string | null {
  if (!val) return null;
  if (val.kind === "ref") return val.prop ? `${val.target}.${val.prop}` : val.target;
  return textOf(val);
}

function parseScoreStmt(node: DslNode, out: SurfaceReply, diagnostics: Diagnostic[]): void {
  const scores: Record<string, Record<string, number>> = out.scores ?? {};
  for (const [key, val] of Object.entries(node.props)) {
    const dot = key.indexOf(".");
    if (dot <= 0 || dot >= key.length - 1 || val.kind !== "number") {
      diagnostics.push({
        severity: "error",
        code: "invalid-reply-score",
        message: `Invalid score entry '${key}'`,
        line: node.span.line,
        col: node.span.col,
      });
      continue;
    }
    const choice = key.slice(0, dot);
    const criterion = key.slice(dot + 1);
    const bucket = scores[choice] ?? {};
    bucket[criterion] = val.value;
    scores[choice] = bucket;
  }
  out.scores = scores;
}

function parseUiStmt(node: DslNode, out: SurfaceReply): void {
  const ui: JsonObject = out.ui ?? {};
  for (const child of node.children) {
    const val = child.args[0];
    if (val) ui[child.kind] = dslValueToJson(val);
  }
  out.ui = ui;
}

function parseActionStmt(node: DslNode, out: SurfaceReply, diagnostics: Diagnostic[]): void {
  const name = textOf(node.args[0]);
  const input = textOf(node.props.input) ?? undefined;
  if (!name) {
    diagnostics.push({
      severity: "error",
      code: "invalid-reply-action",
      message: "action requires a name",
      line: node.span.line,
      col: node.span.col,
    });
    return;
  }
  out.action = input !== undefined ? { name, input } : { name };
}

function parseMixStmt(node: DslNode, out: SurfaceReply): void {
  const mix: Record<string, string> = out.mix ?? {};
  for (const [part, val] of Object.entries(node.props)) {
    const opt = textOf(val);
    if (opt) mix[part] = opt;
  }
  out.mix = mix;
}

function parseReplyEditOrComment(node: DslNode, out: SurfaceReply, diagnostics: Diagnostic[]): void {
  const target = refTargetOf(node.args[0]);
  if (node.kind === "edit") {
    const before = textOf(node.args[1]);
    const after = textOf(node.args[2]);
    if (!target || before === null || after === null) {
      diagnostics.push({
        severity: "error",
        code: "invalid-reply-edit",
        message: 'edit requires @target "before" -> "after"',
        line: node.span.line,
        col: node.span.col,
      });
      return;
    }
    out.edits = [...(out.edits ?? []), { target, before, after }];
    return;
  }
  const note = textOf(node.args[1]);
  if (!target || note === null) {
    diagnostics.push({
      severity: "error",
      code: "invalid-reply-comment",
      message: 'comment requires @target "note"',
      line: node.span.line,
      col: node.span.col,
    });
    return;
  }
  out.comments = [...(out.comments ?? []), { target, note }];
}

const REPLY_HANDLERS: Record<string, (node: DslNode, out: SurfaceReply, diagnostics: Diagnostic[]) => void> = {
  pick: (node, out) => {
    const picks = node.args.map(textOf).filter((s): s is string => s !== null);
    out.pick = [...(out.pick ?? []), ...picks];
  },
  action: parseActionStmt,
  mix: parseMixStmt,
  score: parseScoreStmt,
  edit: parseReplyEditOrComment,
  comment: parseReplyEditOrComment,
  token: (node, out) => {
    const name = textOf(node.args[0]);
    const val = textOf(node.args[1]);
    if (name && val !== null) out.tokens = { ...(out.tokens ?? {}), [name]: val };
  },
  ui: parseUiStmt,
  note: (node, out) => {
    const note = textOf(node.args[0]);
    if (note !== null) out.note = note;
  },
};

function applyReplyStatement(node: DslNode, out: SurfaceReply, diagnostics: Diagnostic[]): void {
  const handler = REPLY_HANDLERS[node.kind];
  if (handler) {
    handler(node, out, diagnostics);
    return;
  }
  diagnostics.push({
    severity: "error",
    code: "unknown-reply-stmt",
    message: `Unknown reply statement '${node.kind}'`,
    line: node.span.line,
    col: node.span.col,
  });
}

/** Parses a `reply "<surface-id>" { ... }` DSL string back into a typed `SurfaceReply`. */
export function parseReply(src: string): { reply: SurfaceReply | null; diagnostics: Diagnostic[] } {
  const parsed = parseDsl(src, { streaming: false });
  const diagnostics = [...parsed.diagnostics];
  const root = parsed.nodes[0];
  if (!root || root.kind !== "reply") {
    diagnostics.push({
      severity: "error",
      code: "expected-reply",
      message: "Expected a top-level 'reply' block",
      line: root?.span.line ?? 1,
      col: root?.span.col ?? 1,
    });
    return { reply: null, diagnostics };
  }
  const surfaceId = textOf(root.args[0]);
  if (!surfaceId) {
    diagnostics.push({
      severity: "error",
      code: "missing-reply-id",
      message: "reply block requires a surface id",
      line: root.span.line,
      col: root.span.col,
    });
    return { reply: null, diagnostics };
  }
  const reply: SurfaceReply = { surfaceId };
  for (const child of root.children) {
    applyReplyStatement(child, reply, diagnostics);
  }
  return { reply, diagnostics };
}
