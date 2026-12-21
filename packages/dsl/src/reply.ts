// MoonVane DSL reply codec: serializes and parses compact `reply "<surface-id>" { ... }` intent blocks.

import type { Diagnostic, DslNode, DslValue, JsonObject, JsonValue, SurfaceReply } from "./ast.js";
import { parseDsl } from "./parser.js";
import { applyUiAction, dslValueToJson } from "./state.js";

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

type Scores = Record<string, Record<string, number>>;

// The short form is one lexer ident split at its first dot, so only the criterion may hold more dots.
const PLAIN_OPTION = /^[A-Za-z_][\w-]*$/;
const PLAIN_CRITERION = /^[\w.-]+$/;
// What the lexer reads whole after `@`: an id, then an `each` item's indexes and a code line range.
const PLAIN_REF = /^[\w.:-]+(?:\[\d+\])*[\w.:-]*$/;
// One lexer ident the parser keeps as a name: a bare `true`, `false` or `null` is read as that value.
const PLAIN_NAME = /^(?!(?:true|false|null)$)(?:--)?[A-Za-z_][\w.-]*$/;

function refOf(target: string): string {
  return PLAIN_REF.test(target) ? `@${target}` : quoteString(target);
}

function appendReplyMix(lines: string[], mix: Readonly<Record<string, string>>): void {
  const entries = Object.entries(mix);
  const plain = entries.filter(([part]) => PLAIN_NAME.test(part));
  if (plain.length > 0) lines.push(`  mix ${plain.map(([part, opt]) => `${part}=${quoteString(opt)}`).join(" ")}`);
  for (const [part, opt] of entries) {
    if (!PLAIN_NAME.test(part)) lines.push(`  mix ${quoteString(part)} ${quoteString(opt)}`);
  }
}

function appendReplyScores(lines: string[], scores: Readonly<Scores>): void {
  const plain: string[] = [];
  const quoted: string[] = [];
  for (const [choice, criteria] of Object.entries(scores)) {
    for (const [criterion, score] of Object.entries(criteria)) {
      if (PLAIN_OPTION.test(choice) && PLAIN_CRITERION.test(criterion)) plain.push(`${choice}.${criterion}=${score}`);
      else quoted.push(`  score ${quoteString(choice)} ${quoteString(criterion)} ${score}`);
    }
  }
  if (plain.length > 0) lines.push(`  score ${plain.join(" ")}`);
  lines.push(...quoted);
}

function appendAnnotations(lines: string[], reply: SurfaceReply): void {
  for (const edit of reply.edits ?? []) {
    lines.push(`  edit ${refOf(edit.target)} ${quoteString(edit.before)} -> ${quoteString(edit.after)}`);
  }
  for (const comment of reply.comments ?? []) {
    lines.push(`  comment ${refOf(comment.target)} ${quoteString(comment.note)}`);
  }
  for (const { target, x, y, note } of reply.pins ?? []) {
    lines.push(`  pin ${refOf(target)} ${quoteString(note)} x=${x} y=${y}`);
  }
  for (const [name, value] of Object.entries(reply.tokens ?? {})) {
    lines.push(`  token ${PLAIN_NAME.test(name) ? name : quoteString(name)} ${quoteString(value)}`);
  }
  for (const [target, source] of Object.entries(reply.sources ?? {})) {
    lines.push(`  source ${refOf(target)} ${quoteString(source)}`);
  }
}

function isJsonObject(val: JsonValue): val is JsonObject {
  return val !== null && typeof val === "object" && !Array.isArray(val);
}

// One line per nested value, its keys quoted: `$ui.sizes.2x` is a valid path, but `2x` can't be a bare name.
function appendNestedUi(lines: string[], path: string, val: JsonValue): void {
  if (!isJsonObject(val)) {
    lines.push(`  ui ${path} ${serializeJsonValue(val)}`);
    return;
  }
  for (const [key, inner] of Object.entries(val)) appendNestedUi(lines, `${path} ${quoteString(key)}`, inner);
}

function appendReplyUi(lines: string[], ui: JsonObject): void {
  const entries = Object.entries(ui);
  const flat = entries.filter(([, val]) => !isJsonObject(val));
  if (flat.length > 0) lines.push(`  ui { ${flat.map(([k, v]) => `${k}=${serializeJsonValue(v)}`).join(", ")} }`);
  for (const [key, val] of entries) {
    if (isJsonObject(val)) appendNestedUi(lines, quoteString(key), val);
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
  if (reply.mix) appendReplyMix(lines, reply.mix);
  if (reply.scores) appendReplyScores(lines, reply.scores);
  appendAnnotations(lines, reply);
  if (reply.ui) appendReplyUi(lines, reply.ui);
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

function addScore(scores: Scores, choice: string, criterion: string, score: number): void {
  scores[choice] = { ...scores[choice], [criterion]: score };
}

function parseScoreStmt(node: DslNode, out: SurfaceReply, diagnostics: Diagnostic[]): void {
  const scores: Scores = out.scores ?? {};
  const invalid = (message: string): void => {
    diagnostics.push({
      severity: "error",
      code: "invalid-reply-score",
      message,
      line: node.span.line,
      col: node.span.col,
    });
  };
  for (const [key, val] of Object.entries(node.props)) {
    const dot = key.indexOf(".");
    if (dot <= 0 || dot >= key.length - 1 || val.kind !== "number") {
      invalid(`Invalid score entry '${key}'`);
      continue;
    }
    addScore(scores, key.slice(0, dot), key.slice(dot + 1), val.value);
  }
  if (node.args.length > 0) {
    const [choice, criterion, score] = node.args;
    if (
      node.args.length === 3 &&
      choice?.kind === "string" &&
      criterion?.kind === "string" &&
      score?.kind === "number"
    ) {
      addScore(scores, choice.value, criterion.value, score.value);
    } else {
      invalid('score requires option.criterion=n or "option" "criterion" n');
    }
  }
  out.scores = scores;
}

/**
 * Rewrites a `score` line stored before names were quoted (`score a.Ease of use=3 b.Cost=2`), or returns it unchanged
 * when it reads more than one way: in `a.b.Ease of use` the option may be `a` or `a.b`. A dot after the first space, as
 * in `a.Works with node.js`, is the criterion's, since an option id with both a space and a dot isn't worth guessing at.
 */
function requoteScoreLine(line: string): string {
  const body = line.slice("  score ".length);
  const entries = [...body.matchAll(/(.+?)=(-?\d+(?:\.\d+)?)(?: |$)/gy)];
  if (entries.map(([entry]) => entry).join("") !== body) return line;
  const scores: Scores = {};
  for (const [, name = "", score] of entries) {
    const dot = name.indexOf(".");
    const choice = name.slice(0, dot);
    const criterion = name.slice(dot + 1);
    if (dot <= 0 || criterion === "") return line;
    const plain = PLAIN_OPTION.test(choice) && PLAIN_CRITERION.test(criterion);
    if (!plain && criterion.split(" ", 1)[0]?.includes(".")) return line;
    addScore(scores, choice, criterion, Number(score));
  }
  const lines: string[] = [];
  appendReplyScores(lines, scores);
  return lines.join("\n");
}

/** Rewrites a `mix` line stored before names were quoted (`mix Side bar="a" top="b"`). */
function requoteMixLine(line: string): string {
  const body = line.slice("  mix ".length);
  const entries = [...body.matchAll(/(.+?)=("(?:[^"\\]|\\.)*")(?: |$)/gy)];
  if (entries.map(([entry]) => entry).join("") !== body) return line;
  return entries.map(([, part = "", opt]) => `  mix ${quoteString(part)} ${opt}`).join("\n");
}

// An `edit`, `comment` or `token` line stored before names were quoted: its name runs up to the quoted text at the end.
const OLD_NAMED_LINE = /^ {2}(edit @|comment @|token )([^"\n].*?) ("(?:[^"\\\n]|\\.)*"(?: -> "(?:[^"\\\n]|\\.)*")?)$/gm;

function requoteOldLines(src: string): string {
  return src
    .replace(/^ {2}score .+$/gm, requoteScoreLine)
    .replace(/^ {2}mix .+$/gm, requoteMixLine)
    .replace(
      OLD_NAMED_LINE,
      (_, head: string, name: string, text: string) => `  ${head.split(" ", 1)[0]} ${quoteString(name)} ${text}`,
    );
}

function parseNestedUi(node: DslNode, out: SurfaceReply, diagnostics: Diagnostic[]): void {
  const path = node.args.slice(0, -1).flatMap((arg) => (arg.kind === "string" ? [arg.value] : []));
  const value = node.args.at(-1);
  const readWhole =
    path.length === node.args.length - 1 && node.children.length === 0 && Object.keys(node.props).length === 0;
  if (!value || path.length === 0 || !readWhole) {
    diagnostics.push({
      severity: "error",
      code: "invalid-reply-ui",
      message: 'ui requires { key=value } or "key" "nested key" value',
      line: node.span.line,
      col: node.span.col,
    });
    return;
  }
  out.ui = applyUiAction(out.ui ?? {}, {
    kind: "call",
    name: "set",
    args: [{ kind: "var", root: "ui", path }, value],
  });
}

function parseUiStmt(node: DslNode, out: SurfaceReply, diagnostics: Diagnostic[]): void {
  if (node.args.length > 0) {
    parseNestedUi(node, out, diagnostics);
    return;
  }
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

function parseMixStmt(node: DslNode, out: SurfaceReply, diagnostics: Diagnostic[]): void {
  const [name, option] = node.args;
  const picks = Object.entries(node.props).map(([part, val]) => [part, textOf(val)] as const);
  if (node.args.length === 2 && name?.kind === "string") picks.push([name.value, textOf(option)]);
  const mix: Record<string, string> = {};
  for (const [part, opt] of picks) {
    if (opt !== null) mix[part] = opt;
  }
  // A name that lost its quotes leaves its other words behind as args.
  const readWhole = node.args.length === 0 || (node.args.length === 2 && name?.kind === "string");
  if (!readWhole || picks.length === 0 || picks.some(([, opt]) => opt === null)) {
    diagnostics.push({
      severity: "error",
      code: "invalid-reply-mix",
      message: 'mix requires part="option" or "part" "option"',
      line: node.span.line,
      col: node.span.col,
    });
  }
  out.mix = { ...out.mix, ...mix };
}

function parseTokenStmt(node: DslNode, out: SurfaceReply, diagnostics: Diagnostic[]): void {
  const name = textOf(node.args[0]);
  const value = textOf(node.args[1]);
  if (node.args.length !== 2 || name === null || value === null) {
    diagnostics.push({
      severity: "error",
      code: "invalid-reply-token",
      message: 'token requires a name and a "value"',
      line: node.span.line,
      col: node.span.col,
    });
    return;
  }
  out.tokens = { ...out.tokens, [name]: value };
}

function parseReplyEditOrComment(node: DslNode, out: SurfaceReply, diagnostics: Diagnostic[]): void {
  // An id that lost its quotes can leave `x=y` behind as a prop.
  const target = Object.keys(node.props).length === 0 ? refTargetOf(node.args[0]) : null;
  if (node.kind === "edit") {
    const before = textOf(node.args[1]);
    const after = textOf(node.args[2]);
    if (node.args.length !== 3 || !target || before === null || after === null) {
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
  if (node.args.length !== 2 || !target || note === null) {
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

/** A percentage of a frame's side; null for anything else. */
function percentOf(val: DslValue | undefined): number | null {
  return val?.kind === "number" && val.value >= 0 && val.value <= 100 ? val.value : null;
}

function parsePinStmt(node: DslNode, out: SurfaceReply, diagnostics: Diagnostic[]): void {
  const target = refTargetOf(node.args[0]);
  const note = textOf(node.args[1]);
  const x = percentOf(node.props.x);
  const y = percentOf(node.props.y);
  if (!target || note === null || x === null || y === null) {
    diagnostics.push({
      severity: "error",
      code: "invalid-reply-pin",
      message: 'pin requires @target "note" x=n y=n, each from 0 to 100',
      line: node.span.line,
      col: node.span.col,
    });
    return;
  }
  out.pins = [...(out.pins ?? []), { target, x, y, note }];
}

function parseSourceStmt(node: DslNode, out: SurfaceReply, diagnostics: Diagnostic[]): void {
  const target = refTargetOf(node.args[0]);
  const source = textOf(node.args[1]);
  if (!target || source === null) {
    diagnostics.push({
      severity: "error",
      code: "invalid-reply-source",
      message: 'source requires @target "path"',
      line: node.span.line,
      col: node.span.col,
    });
    return;
  }
  out.sources = { ...(out.sources ?? {}), [target]: source };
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
  pin: parsePinStmt,
  token: parseTokenStmt,
  source: parseSourceStmt,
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

type ParsedReply = { reply: SurfaceReply | null; diagnostics: Diagnostic[] };

/** Parses a `reply "<surface-id>" { ... }` DSL string back into a typed `SurfaceReply`. */
export function parseReply(src: string): ParsedReply {
  const parsed = parseReplyBlock(src);
  if (parsed.diagnostics.length === 0) return parsed;
  const requoted = requoteOldLines(src);
  if (requoted === src) return parsed;
  const old = parseReplyBlock(requoted);
  // Diagnostics from the rewritten text would point at lines the caller never sent.
  return old.diagnostics.length === 0 ? old : parsed;
}

function parseReplyBlock(src: string): ParsedReply {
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
