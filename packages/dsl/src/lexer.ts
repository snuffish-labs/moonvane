// MoonVane DSL lexer: tokenizes KDL-style surface, patch, and reply blocks with 1-indexed spans.

import type { Diagnostic } from "./ast.js";

export type TokenKind =
  | "ident"
  | "string"
  | "number"
  | "var"
  | "ref"
  | "pointer"
  | "arrow"
  | "lbrace"
  | "rbrace"
  | "lbracket"
  | "rbracket"
  | "lparen"
  | "rparen"
  | "equals"
  | "comma"
  | "semi"
  | "newline"
  | "eof";

export type Token = {
  kind: TokenKind;
  value: string;
  line: number;
  col: number;
  endLine: number;
  endCol: number;
  unterminated?: boolean;
};

export type LexResult = {
  tokens: Token[];
  diagnostics: Diagnostic[];
  incomplete: boolean;
};

const isIdentStart = (ch: string): boolean => (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "_";

const isDigit = (ch: string): boolean => ch >= "0" && ch <= "9";

const isIdentCont = (ch: string): boolean => isIdentStart(ch) || isDigit(ch) || ch === "-" || ch === ".";

const isRefCont = (ch: string): boolean => isIdentCont(ch) || ch === ":";

const isPointerCont = (ch: string): boolean =>
  isIdentStart(ch) || isDigit(ch) || ch === "-" || ch === "/" || ch === "~" || ch === ".";

const SINGLE_CHAR_TOKENS: Record<string, TokenKind> = {
  "{": "lbrace",
  "}": "rbrace",
  "[": "lbracket",
  "]": "rbracket",
  "(": "lparen",
  ")": "rparen",
  "=": "equals",
  ",": "comma",
  ";": "semi",
};

type LexState = {
  src: string;
  pos: number;
  line: number;
  col: number;
  streaming: boolean;
  tokens: Token[];
  diagnostics: Diagnostic[];
  incomplete: boolean;
};

function peek(s: LexState, offset = 0): string {
  return s.src[s.pos + offset] ?? "";
}

function advance(s: LexState): string {
  const ch = s.src[s.pos] ?? "";
  s.pos += 1;
  if (ch === "\n") {
    s.line += 1;
    s.col = 1;
  } else {
    s.col += 1;
  }
  return ch;
}

function skipHorizontalSpace(s: LexState): void {
  while (s.pos < s.src.length) {
    const ch = peek(s);
    if (ch === " " || ch === "\t" || ch === "\r") advance(s);
    else break;
  }
}

function skipLineComment(s: LexState): void {
  while (s.pos < s.src.length && peek(s) !== "\n") {
    advance(s);
  }
}

function readEscape(s: LexState): string {
  if (s.pos >= s.src.length) return "";
  const ch = advance(s);
  if (ch === "n") return "\n";
  if (ch === "r") return "\r";
  if (ch === "t") return "\t";
  if (ch === '"') return '"';
  if (ch === "\\") return "\\";
  if (ch === "u") {
    const hex = s.src.slice(s.pos, s.pos + 4);
    if (/^[0-9a-fA-F]{4}$/.test(hex)) {
      for (let i = 0; i < 4; i++) advance(s);
      return String.fromCharCode(Number.parseInt(hex, 16));
    }
  }
  return ch;
}

function readTripleString(s: LexState, startLine: number, startCol: number): Token {
  advance(s);
  advance(s);
  advance(s);
  // Strip an immediate leading newline inside triple-quoted blocks for clean multiline code snippets.
  if (peek(s) === "\r" && peek(s, 1) === "\n") {
    advance(s);
    advance(s);
  } else if (peek(s) === "\n") {
    advance(s);
  }
  let out = "";
  while (s.pos < s.src.length) {
    if (peek(s) === '"' && peek(s, 1) === '"' && peek(s, 2) === '"') {
      advance(s);
      advance(s);
      advance(s);
      return { kind: "string", value: out, line: startLine, col: startCol, endLine: s.line, endCol: s.col };
    }
    out += advance(s);
  }
  s.incomplete = true;
  if (!s.streaming) {
    s.diagnostics.push({
      severity: "error",
      code: "unterminated-string",
      message: "Unterminated multiline string literal",
      line: startLine,
      col: startCol,
    });
  }
  return {
    kind: "string",
    value: out,
    line: startLine,
    col: startCol,
    endLine: s.line,
    endCol: s.col,
    unterminated: true,
  };
}

function readString(s: LexState): Token {
  const startLine = s.line;
  const startCol = s.col;
  if (peek(s, 1) === '"' && peek(s, 2) === '"') {
    return readTripleString(s, startLine, startCol);
  }
  advance(s);
  let out = "";
  while (s.pos < s.src.length) {
    const ch = peek(s);
    if (ch === '"') {
      advance(s);
      return { kind: "string", value: out, line: startLine, col: startCol, endLine: s.line, endCol: s.col };
    }
    if (ch === "\\") {
      advance(s);
      out += readEscape(s);
      continue;
    }
    if (ch === "\n") break;
    out += advance(s);
  }
  s.incomplete = true;
  if (!s.streaming) {
    s.diagnostics.push({
      severity: "error",
      code: "unterminated-string",
      message: "Unterminated string literal",
      line: startLine,
      col: startCol,
    });
  }
  return {
    kind: "string",
    value: out,
    line: startLine,
    col: startCol,
    endLine: s.line,
    endCol: s.col,
    unterminated: true,
  };
}

function readNumber(s: LexState): Token {
  const startLine = s.line;
  const startCol = s.col;
  let out = "";
  if (peek(s) === "-") out += advance(s);
  while (s.pos < s.src.length && isDigit(peek(s))) out += advance(s);
  if (peek(s) === "." && isDigit(peek(s, 1))) {
    out += advance(s);
    while (s.pos < s.src.length && isDigit(peek(s))) out += advance(s);
  }
  // A reply writes numbers as JavaScript prints them, so `1e-7` and `1e+21` are one number.
  const exponent = /^e[+-]?\d+/.exec(s.src.slice(s.pos, s.pos + 6))?.[0] ?? "";
  for (let i = 0; i < exponent.length; i += 1) out += advance(s);
  return { kind: "number", value: out, line: startLine, col: startCol, endLine: s.line, endCol: s.col };
}

function readPrefixed(s: LexState, kind: "var" | "pointer", pred: (ch: string) => boolean): Token {
  const startLine = s.line;
  const startCol = s.col;
  let out = advance(s);
  while (s.pos < s.src.length && pred(peek(s))) out += advance(s);
  return { kind, value: out, line: startLine, col: startCol, endLine: s.line, endCol: s.col };
}

/** Length of an `each` item index such as `[12]` at the cursor, or 0; a bare `]` still closes a list like `[@a, @b]`. */
function itemIndexLength(s: LexState): number {
  if (peek(s) !== "[") return 0;
  let len = 1;
  while (isDigit(peek(s, len))) len += 1;
  return len > 1 && peek(s, len) === "]" ? len + 1 : 0;
}

// A ref names a node (`@snippet`), an `each` item of it (`@snippet[1]`) and a code line range (`@snippet[1]:4-6`).
function readRef(s: LexState): Token {
  const startLine = s.line;
  const startCol = s.col;
  let out = advance(s);
  for (;;) {
    const take = s.pos < s.src.length && isRefCont(peek(s)) ? 1 : itemIndexLength(s);
    if (take === 0) break;
    for (let i = 0; i < take; i += 1) out += advance(s);
  }
  return { kind: "ref", value: out, line: startLine, col: startCol, endLine: s.line, endCol: s.col };
}

function readIdent(s: LexState): Token {
  const startLine = s.line;
  const startCol = s.col;
  let out = "";
  if (peek(s) === "-" && peek(s, 1) === "-") {
    out += advance(s);
    out += advance(s);
  }
  while (s.pos < s.src.length && isIdentCont(peek(s))) out += advance(s);
  return { kind: "ident", value: out, line: startLine, col: startCol, endLine: s.line, endCol: s.col };
}

function readCompoundToken(s: LexState, ch: string): Token | null {
  if (ch === '"') return readString(s);
  if (isDigit(ch) || (ch === "-" && isDigit(peek(s, 1)))) return readNumber(s);
  if (ch === "$") return readPrefixed(s, "var", isIdentCont);
  if (ch === "@") return readRef(s);
  if (ch === "/") return readPrefixed(s, "pointer", isPointerCont);
  if (isIdentStart(ch) || (ch === "-" && peek(s, 1) === "-" && isIdentStart(peek(s, 2)))) return readIdent(s);
  return null;
}

function readNextToken(s: LexState): Token | null {
  const ch = peek(s);
  const startLine = s.line;
  const startCol = s.col;

  if (ch === "\n") {
    advance(s);
    return { kind: "newline", value: "\n", line: startLine, col: startCol, endLine: s.line, endCol: s.col };
  }
  if (ch === "#" || (ch === "/" && peek(s, 1) === "/")) {
    skipLineComment(s);
    return null;
  }
  if (ch === "-" && peek(s, 1) === ">") {
    advance(s);
    advance(s);
    return { kind: "arrow", value: "->", line: startLine, col: startCol, endLine: s.line, endCol: s.col };
  }
  const compound = readCompoundToken(s, ch);
  if (compound) return compound;

  const single = SINGLE_CHAR_TOKENS[ch];
  if (single) {
    advance(s);
    return { kind: single, value: ch, line: startLine, col: startCol, endLine: s.line, endCol: s.col };
  }

  advance(s);
  s.diagnostics.push({
    severity: "error",
    code: "unexpected-char",
    message: `Unexpected character ${JSON.stringify(ch)}`,
    line: startLine,
    col: startCol,
  });
  return null;
}

/** Tokenizes a DSL source string into tokens + diagnostics without throwing on malformed input. */
export function tokenize(src: string, streaming = false): LexResult {
  const state: LexState = {
    src,
    pos: 0,
    line: 1,
    col: 1,
    streaming,
    tokens: [],
    diagnostics: [],
    incomplete: false,
  };

  while (state.pos < state.src.length) {
    skipHorizontalSpace(state);
    if (state.pos >= state.src.length) break;
    const tok = readNextToken(state);
    if (tok) state.tokens.push(tok);
  }

  state.tokens.push({
    kind: "eof",
    value: "",
    line: state.line,
    col: state.col,
    endLine: state.line,
    endCol: state.col,
  });

  return { tokens: state.tokens, diagnostics: state.diagnostics, incomplete: state.incomplete };
}
