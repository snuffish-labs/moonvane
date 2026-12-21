// MoonVane DSL parser: error-recovering recursive descent parser supporting incremental streaming.

import type { Diagnostic, DslNode, DslValue, ParseOptions, ParseResult } from "./ast.js";
import { type Token, type TokenKind, tokenize } from "./lexer.js";

type ParserState = {
  tokens: Token[];
  pos: number;
  streaming: boolean;
  /** Inside a top-level `define`, where `$param.x` is allowed. */
  inDefine: boolean;
  diagnostics: Diagnostic[];
  incomplete: boolean;
};

const MAX_DEPTH = 64;

function current(p: ParserState): Token {
  return (
    p.tokens[p.pos] ??
    p.tokens[p.tokens.length - 1] ?? {
      kind: "eof",
      value: "",
      line: 1,
      col: 1,
      endLine: 1,
      endCol: 1,
    }
  );
}

function lookahead(p: ParserState, offset = 1): Token | undefined {
  return p.tokens[p.pos + offset];
}

function consume(p: ParserState): Token {
  const tok = current(p);
  if (p.pos < p.tokens.length - 1) p.pos += 1;
  return tok;
}

function skipBreaks(p: ParserState): void {
  while (current(p).kind === "newline" || current(p).kind === "semi" || current(p).kind === "comma") {
    consume(p);
  }
}

function skipToStatementEnd(p: ParserState): void {
  while (current(p).kind !== "eof") {
    const k = current(p).kind;
    if (k === "newline" || k === "semi") {
      consume(p);
      return;
    }
    if (k === "rbrace") return;
    consume(p);
  }
}

function addError(p: ParserState, code: string, message: string, tok: Token): void {
  p.diagnostics.push({ severity: "error", code, message, line: tok.line, col: tok.col });
}

// `state` declares a `$ui` key and a reply writes it as `key=value`, so it must be able to start an ident.
const UI_KEY = /^(?:--)?[A-Za-z_]/;

function parseVarToken(p: ParserState, tok: Token): DslValue {
  const raw = tok.value.slice(1);
  const segments = raw.split(".").filter(Boolean);
  const root = segments[0];
  if (root === "param" && p.inDefine) return { kind: "var", root, path: segments.slice(1) };
  if (root !== "data" && root !== "ui" && root !== "item" && root !== "index") {
    // Allow shorthand `$step` while streaming or in bare expressions as `$data.step`, flagging in strict mode.
    if (!p.streaming && raw.length > 0) {
      addError(p, "invalid-var-root", `Variable $${raw} must start with $data, $ui, $item, or $index`, tok);
    }
    return { kind: "var", root: "data", path: segments };
  }
  const key = segments[1];
  if (root === "ui" && key !== undefined && !UI_KEY.test(key) && !p.streaming) {
    addError(p, "invalid-ui-key", `The key in $${raw} must start with a letter or _, as in $ui.tab`, tok);
  }
  return { kind: "var", root, path: segments.slice(1) };
}

function parseRefToken(tok: Token): DslValue {
  const raw = tok.value.slice(1);
  const dot = raw.lastIndexOf(".");
  if (dot > 0 && dot < raw.length - 1) {
    return { kind: "ref", target: raw.slice(0, dot), prop: raw.slice(dot + 1) };
  }
  return { kind: "ref", target: raw };
}

function parsePointerToken(tok: Token): DslValue {
  const segments = tok.value
    .slice(1)
    .split("/")
    .filter((seg) => seg.length > 0);
  return { kind: "pointer", segments };
}

function parseCallArgs(p: ParserState, name: string, depth: number): DslValue[] {
  consume(p);
  const args: DslValue[] = [];
  while (current(p).kind !== "eof" && current(p).kind !== "rparen") {
    if (current(p).kind === "newline" || current(p).kind === "comma") {
      consume(p);
      continue;
    }
    const val = parseValue(p, depth + 1);
    if (!val) break;
    args.push(val);
    if (current(p).kind === "comma") consume(p);
  }
  if (current(p).kind === "rparen") {
    consume(p);
  } else {
    p.incomplete = true;
    if (!p.streaming) addError(p, "unclosed-call", `Expected ')' to close ${name}(...)`, current(p));
  }
  return args;
}

function parseIdentOrCall(p: ParserState, tok: Token, depth: number): DslValue {
  if (tok.value === "true") return { kind: "boolean", value: true };
  if (tok.value === "false") return { kind: "boolean", value: false };
  if (tok.value === "null") return { kind: "null" };
  if (current(p).kind !== "lparen") return { kind: "ident", value: tok.value };
  return { kind: "call", name: tok.value, args: parseCallArgs(p, tok.value, depth) };
}

function parseList(p: ParserState, depth: number): DslValue {
  const start = consume(p);
  const items: DslValue[] = [];
  while (current(p).kind !== "eof" && current(p).kind !== "rbracket") {
    if (current(p).kind === "newline" || current(p).kind === "comma") {
      consume(p);
      continue;
    }
    if (current(p).kind === "rbrace") break;
    const item = parseValue(p, depth + 1);
    if (!item) {
      consume(p);
      continue;
    }
    items.push(item);
    if (current(p).kind === "comma") consume(p);
  }
  if (current(p).kind === "rbracket") {
    consume(p);
  } else {
    p.incomplete = true;
    if (!p.streaming) addError(p, "unclosed-list", "Expected ']' to close list", start);
  }
  return { kind: "list", items };
}

function parseValue(p: ParserState, depth: number): DslValue | null {
  if (depth > MAX_DEPTH) {
    addError(p, "max-depth", "Maximum nesting depth exceeded", current(p));
    return null;
  }
  const tok = current(p);
  if (tok.kind === "string") {
    consume(p);
    return { kind: "string", value: tok.value };
  }
  if (tok.kind === "number") {
    consume(p);
    return { kind: "number", value: Number(tok.value) };
  }
  if (tok.kind === "var") {
    consume(p);
    return parseVarToken(p, tok);
  }
  if (tok.kind === "ref") {
    consume(p);
    return parseRefToken(tok);
  }
  if (tok.kind === "pointer") {
    consume(p);
    return parsePointerToken(tok);
  }
  if (tok.kind === "ident") {
    consume(p);
    return parseIdentOrCall(p, tok, depth);
  }
  if (tok.kind === "lbracket") {
    return parseList(p, depth);
  }
  return null;
}

const END_OF_HEADER: ReadonlySet<TokenKind> = new Set(["newline", "semi", "comma", "lbrace", "rbrace", "eof"]);

function parsePropValue(p: ParserState, keyTok: Token, depth: number): DslValue | null {
  const val = parseValue(p, depth + 1);
  if (val) return val;
  if (current(p).kind === "eof" && p.streaming) {
    p.incomplete = true;
    return null;
  }
  addError(p, "missing-prop-value", `Expected value after '${keyTok.value}='`, current(p));
  return null;
}

function parseHeaderItem(p: ParserState, node: DslNode, depth: number): boolean {
  const tok = current(p);
  if (tok.kind === "arrow") {
    consume(p);
    return true;
  }
  if (tok.kind === "ident" && lookahead(p)?.kind === "equals") {
    const keyTok = consume(p);
    consume(p);
    const val = parsePropValue(p, keyTok, depth);
    if (val) node.props[keyTok.value] = val;
    return true;
  }
  // Support `data /step = 3` where a pointer is followed by `= value`.
  if (tok.kind === "pointer" && lookahead(p)?.kind === "equals") {
    const ptrTok = consume(p);
    consume(p);
    node.args.push(parsePointerToken(ptrTok));
    const val = parsePropValue(p, ptrTok, depth);
    if (val) node.args.push(val);
    return true;
  }
  const arg = parseValue(p, depth + 1);
  if (arg) {
    node.args.push(arg);
    return true;
  }
  if (p.streaming && tok.kind === "eof") {
    p.incomplete = true;
    return false;
  }
  addError(p, "unexpected-token", `Unexpected token '${tok.value || tok.kind}'`, tok);
  consume(p);
  return true;
}

function parseStatementHeader(p: ParserState, node: DslNode, depth: number): void {
  while (!END_OF_HEADER.has(current(p).kind)) {
    if (!parseHeaderItem(p, node, depth)) return;
  }
}

function parseBlockChildren(p: ParserState, openBrace: Token, depth: number): { children: DslNode[]; closed: boolean } {
  const children: DslNode[] = [];
  while (current(p).kind !== "eof" && current(p).kind !== "rbrace") {
    skipBreaks(p);
    if (current(p).kind === "eof" || current(p).kind === "rbrace") break;
    const child = parseStatement(p, depth + 1);
    if (child) children.push(child);
  }
  if (current(p).kind === "rbrace") {
    consume(p);
    return { children, closed: true };
  }
  p.incomplete = true;
  if (!p.streaming) {
    addError(p, "unclosed-block", "Expected '}' to close block", openBrace);
  }
  return { children, closed: false };
}

function parseStatement(p: ParserState, depth: number): DslNode | null {
  skipBreaks(p);
  const head = current(p);
  if (head.kind === "eof" || head.kind === "rbrace") return null;

  if (depth > MAX_DEPTH) {
    addError(p, "max-depth", "Maximum block nesting depth exceeded", head);
    skipToStatementEnd(p);
    return null;
  }

  if (head.kind !== "ident") {
    addError(p, "expected-node", `Expected node name, found '${head.value || head.kind}'`, head);
    skipToStatementEnd(p);
    return null;
  }

  consume(p);
  if (depth === 0) p.inDefine = head.value === "define";
  // Support bare `key=value` entries inside `state { step=2, filter="all" }` or `tokens { --accent "#89b4fa" }`.
  if (current(p).kind === "equals") {
    consume(p);
    const val = parsePropValue(p, head, depth);
    const end = current(p);
    const node: DslNode = {
      kind: head.value,
      args: val ? [val] : [],
      props: {},
      children: [],
      span: { line: head.line, col: head.col, endLine: end.line, endCol: end.col },
    };
    if (current(p).kind === "comma") consume(p);
    return node;
  }

  const node: DslNode = {
    kind: head.value,
    args: [],
    props: {},
    children: [],
    span: { line: head.line, col: head.col, endLine: head.endLine, endCol: head.endCol },
  };

  parseStatementHeader(p, node, depth);

  if (current(p).kind === "lbrace") {
    const brace = consume(p);
    const { children, closed } = parseBlockChildren(p, brace, depth);
    node.children = children;
    if (!closed) node.incomplete = true;
  }

  const end = p.tokens[Math.max(0, p.pos - 1)] ?? head;
  node.span = { line: head.line, col: head.col, endLine: end.endLine, endCol: end.endCol };
  return node;
}

/** Parses a MoonVane DSL document into AST nodes with error recovery and optional streaming mode. */
export function parseDsl(src: string, options: ParseOptions = {}): ParseResult {
  const streaming = options.streaming ?? false;
  const lex = tokenize(src, streaming);
  const p: ParserState = {
    tokens: lex.tokens,
    pos: 0,
    streaming,
    inDefine: false,
    diagnostics: [...lex.diagnostics],
    incomplete: lex.incomplete,
  };

  const nodes: DslNode[] = [];
  while (current(p).kind !== "eof") {
    skipBreaks(p);
    if (current(p).kind === "eof") break;
    if (current(p).kind === "rbrace") {
      addError(p, "unexpected-rbrace", "Unexpected closing '}'", current(p));
      consume(p);
      continue;
    }
    const stmt = parseStatement(p, 0);
    if (stmt) nodes.push(stmt);
  }

  return { nodes, diagnostics: p.diagnostics, incomplete: p.incomplete };
}
