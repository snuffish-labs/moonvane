// MoonVane DSL bounded expression evaluator: pure, non-Turing-complete queries over `$data` and `$ui`.

import type { JsonObject, JsonValue, VarRoot } from "./ast.js";

export type EvalScope = {
  data: JsonObject;
  ui: JsonObject;
  item?: JsonValue;
  index?: number;
};

export type EvalResult = {
  value: JsonValue | undefined;
  error?: string;
};

type ExprTokKind = "string" | "number" | "ident" | "var" | "lparen" | "rparen" | "comma" | "op" | "eof";

type ExprTok = { kind: ExprTokKind; value: string };

const MAX_TOKENS = 256;
const MAX_DEPTH = 32;
const BLOCKED_KEYS: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"]);

const isIdentStart = (ch: string): boolean => (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "_";
const isDigit = (ch: string): boolean => ch >= "0" && ch <= "9";
const isIdentCont = (ch: string): boolean => isIdentStart(ch) || isDigit(ch) || ch === "-" || ch === ".";

const TWO_CHAR_OPS = new Set(["==", "!=", "<=", ">=", "&&", "||"]);
const ONE_CHAR_OPS = new Set(["<", ">", "!", "-"]);

const EXPR_ESCAPES: Record<string, string> = { n: "\n", t: "\t" };

function readExprString(src: string, start: number): { token: ExprTok; next: number } | { error: string } {
  const quote = src[start];
  let i = start + 1;
  let out = "";
  while (i < src.length && src[i] !== quote) {
    const ch = src[i] ?? "";
    if (ch === "\\" && i + 1 < src.length) {
      i += 1;
      const esc = src[i] ?? "";
      out += EXPR_ESCAPES[esc] ?? esc;
    } else {
      out += ch;
    }
    i += 1;
  }
  if (src[i] !== quote) return { error: "Unterminated string in expression" };
  return { token: { kind: "string", value: out }, next: i + 1 };
}

function readExprNumber(src: string, start: number): { token: ExprTok; next: number } {
  let i = start;
  while (i < src.length && isDigit(src[i] ?? "")) i += 1;
  if (src[i] === "." && isDigit(src[i + 1] ?? "")) {
    i += 1;
    while (i < src.length && isDigit(src[i] ?? "")) i += 1;
  }
  return { token: { kind: "number", value: src.slice(start, i) }, next: i };
}

function readExprWord(src: string, start: number, kind: "ident" | "var"): { token: ExprTok; next: number } {
  let i = kind === "var" ? start + 1 : start;
  while (i < src.length && isIdentCont(src[i] ?? "")) i += 1;
  return { token: { kind, value: src.slice(start, i) }, next: i };
}

const EXPR_PUNCT: Record<string, ExprTokKind> = { "(": "lparen", ")": "rparen", ",": "comma" };

function readNextExprTok(src: string, i: number): { token: ExprTok; next: number } | { error: string } {
  const ch = src[i] ?? "";
  if (ch === '"' || ch === "'") return readExprString(src, i);
  const two = src.slice(i, i + 2);
  if (TWO_CHAR_OPS.has(two)) return { token: { kind: "op", value: two }, next: i + 2 };
  if (ONE_CHAR_OPS.has(ch)) return { token: { kind: "op", value: ch }, next: i + 1 };
  const punct = EXPR_PUNCT[ch];
  if (punct) return { token: { kind: punct, value: ch }, next: i + 1 };
  if (isDigit(ch)) return readExprNumber(src, i);
  if (ch === "$" || isIdentStart(ch)) return readExprWord(src, i, ch === "$" ? "var" : "ident");
  return { error: `Unexpected character '${ch}' in expression` };
}

function tokenizeExpr(src: string): { tokens: ExprTok[]; error?: string } {
  const tokens: ExprTok[] = [];
  let i = 0;

  while (i < src.length) {
    const ch = src[i] ?? "";
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
      i += 1;
      continue;
    }
    if (tokens.length >= MAX_TOKENS) return { tokens: [], error: "Expression exceeds token limit" };
    const res = readNextExprTok(src, i);
    if ("error" in res) return { tokens: [], error: res.error };
    tokens.push(res.token);
    i = res.next;
  }

  tokens.push({ kind: "eof", value: "" });
  return { tokens };
}

function rootValueOf(scope: EvalScope, root: VarRoot): JsonValue | undefined {
  if (root === "data") return scope.data;
  if (root === "ui") return scope.ui;
  if (root === "item") return scope.item;
  return scope.index;
}

/** Resolves a `$data`, `$ui`, `$item`, or `$index` path safely without traversing prototype properties. */
export function resolveVarPath(scope: EvalScope, root: VarRoot, path: readonly string[]): JsonValue | undefined {
  let cur: JsonValue | undefined = rootValueOf(scope, root);
  for (const seg of path) {
    if (cur === null || cur === undefined || typeof cur !== "object" || BLOCKED_KEYS.has(seg)) return undefined;
    if (Array.isArray(cur)) {
      const idx = Number(seg);
      if (!Number.isInteger(idx) || idx < 0) return undefined;
      cur = cur[idx];
    } else {
      cur = Object.hasOwn(cur, seg) ? cur[seg] : undefined;
    }
  }
  return cur;
}

type ExprParser = {
  tokens: ExprTok[];
  pos: number;
  scope: EvalScope;
  error?: string;
};

const peekTok = (p: ExprParser): ExprTok => p.tokens[p.pos] ?? { kind: "eof", value: "" };
const takeTok = (p: ExprParser): ExprTok => {
  const t = peekTok(p);
  if (p.pos < p.tokens.length - 1) p.pos += 1;
  return t;
};

function isTruthy(v: JsonValue | undefined): boolean {
  if (v === undefined || v === null || v === false || v === 0 || v === "") return false;
  return true;
}

function countValue(v: JsonValue | undefined): number {
  if (typeof v === "string" || Array.isArray(v)) return v.length;
  if (v && typeof v === "object") return Object.keys(v).length;
  return 0;
}

function isEmptyValue(v: JsonValue | undefined): boolean {
  if (v === undefined || v === null || v === "") return true;
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === "object") return Object.keys(v).length === 0;
  return false;
}

function containsValue(haystack: JsonValue | undefined, needle: JsonValue | undefined): boolean {
  if (typeof haystack === "string" && typeof needle === "string") return haystack.includes(needle);
  if (Array.isArray(haystack) && needle !== undefined) return haystack.includes(needle);
  return false;
}

function callBuiltin(p: ExprParser, name: string, args: (JsonValue | undefined)[]): JsonValue | undefined {
  if (name === "count") return countValue(args[0]);
  if (name === "empty") return isEmptyValue(args[0]);
  if (name === "lower") return typeof args[0] === "string" ? args[0].toLowerCase() : "";
  if (name === "contains") return containsValue(args[0], args[1]);
  p.error = `Unknown expression function '${name}'`;
  return undefined;
}

function parsePrimary(p: ExprParser, depth: number): JsonValue | undefined {
  if (depth > MAX_DEPTH) {
    p.error = "Expression nesting limit exceeded";
    return undefined;
  }
  const tok = peekTok(p);
  if (tok.kind === "string") {
    takeTok(p);
    return tok.value;
  }
  if (tok.kind === "number") {
    takeTok(p);
    return Number(tok.value);
  }
  if (tok.kind === "var") {
    takeTok(p);
    const parts = tok.value.slice(1).split(".").filter(Boolean);
    const root = parts[0];
    if (root !== "data" && root !== "ui" && root !== "item" && root !== "index") {
      p.error = `Variable '${tok.value}' must start with $data, $ui, $item, or $index`;
      return undefined;
    }
    return resolveVarPath(p.scope, root, parts.slice(1));
  }
  if (tok.kind === "lparen") {
    takeTok(p);
    const val = parseOr(p, depth + 1);
    if (peekTok(p).kind !== "rparen") p.error ??= "Expected ')' in expression";
    else takeTok(p);
    return val;
  }
  if (tok.kind === "ident") {
    return parseIdentOrCallExpr(p, depth);
  }
  p.error ??= `Unexpected token '${tok.value || tok.kind}' in expression`;
  return undefined;
}

function parseIdentOrCallExpr(p: ExprParser, depth: number): JsonValue | undefined {
  const tok = takeTok(p);
  if (tok.value === "true") return true;
  if (tok.value === "false") return false;
  if (tok.value === "null") return null;
  if (peekTok(p).kind !== "lparen") {
    p.error ??= `Unknown identifier '${tok.value}' in expression`;
    return undefined;
  }
  takeTok(p);
  const args: (JsonValue | undefined)[] = [];
  while (peekTok(p).kind !== "eof" && peekTok(p).kind !== "rparen") {
    args.push(parseOr(p, depth + 1));
    if (peekTok(p).kind === "comma") takeTok(p);
    else break;
  }
  if (peekTok(p).kind !== "rparen") {
    p.error ??= `Expected ')' after ${tok.value}(...)`;
    return undefined;
  }
  takeTok(p);
  return callBuiltin(p, tok.value, args);
}

function parseUnary(p: ExprParser, depth: number): JsonValue | undefined {
  const tok = peekTok(p);
  if (tok.kind === "op" && tok.value === "!") {
    takeTok(p);
    return !isTruthy(parseUnary(p, depth + 1));
  }
  if (tok.kind === "op" && tok.value === "-") {
    takeTok(p);
    const inner = parseUnary(p, depth + 1);
    return typeof inner === "number" ? -inner : undefined;
  }
  return parsePrimary(p, depth + 1);
}

function applyOrderOp(op: string, a: number | string, b: number | string): boolean {
  if (op === "<") return a < b;
  if (op === "<=") return a <= b;
  if (op === ">") return a > b;
  return a >= b;
}

function compareValues(op: string, left: JsonValue | undefined, right: JsonValue | undefined): boolean {
  if (typeof left === "number" && typeof right === "number") return applyOrderOp(op, left, right);
  if (typeof left === "string" && typeof right === "string") return applyOrderOp(op, left, right);
  return false;
}

function parseComparison(p: ExprParser, depth: number): JsonValue | undefined {
  let left = parseUnary(p, depth + 1);
  while (peekTok(p).kind === "op" && ["<", "<=", ">", ">="].includes(peekTok(p).value)) {
    const op = takeTok(p).value;
    const right = parseUnary(p, depth + 1);
    left = compareValues(op, left, right);
  }
  return left;
}

function parseEquality(p: ExprParser, depth: number): JsonValue | undefined {
  let left = parseComparison(p, depth + 1);
  while (peekTok(p).kind === "op" && (peekTok(p).value === "==" || peekTok(p).value === "!=")) {
    const op = takeTok(p).value;
    const right = parseComparison(p, depth + 1);
    left = op === "==" ? left === right : left !== right;
  }
  return left;
}

function parseAnd(p: ExprParser, depth: number): JsonValue | undefined {
  let left = parseEquality(p, depth + 1);
  while (peekTok(p).kind === "op" && peekTok(p).value === "&&") {
    takeTok(p);
    const right = parseEquality(p, depth + 1);
    left = isTruthy(left) ? right : false;
  }
  return left;
}

function parseOr(p: ExprParser, depth: number): JsonValue | undefined {
  let left = parseAnd(p, depth + 1);
  while (peekTok(p).kind === "op" && peekTok(p).value === "||") {
    takeTok(p);
    const right = parseAnd(p, depth + 1);
    left = isTruthy(left) ? left : right;
  }
  return left;
}

/** Evaluates a bounded pure DSL expression against `$data` and `$ui`. */
export function evalExpr(expr: string, scope: EvalScope): EvalResult {
  const lex = tokenizeExpr(expr);
  if (lex.error) return { value: undefined, error: lex.error };
  const p: ExprParser = { tokens: lex.tokens, pos: 0, scope };
  const value = parseOr(p, 0);
  if (!p.error && peekTok(p).kind !== "eof") {
    p.error = `Unexpected trailing token '${peekTok(p).value}' in expression`;
  }
  return p.error ? { value: undefined, error: p.error } : { value };
}

/** Evaluates a condition expression (e.g. for `<when>`) as a boolean. */
export function evalBoolExpr(expr: string, scope: EvalScope): { value: boolean; error?: string } {
  const res = evalExpr(expr, scope);
  if (res.error) return { value: false, error: res.error };
  return { value: isTruthy(res.value) };
}
