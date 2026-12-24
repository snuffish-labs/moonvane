// MoonVane DSL: pure AST, diagnostic, surface, patch, and reply types shared by core and renderer.

/** 1-indexed source position for diagnostics and streaming recovery. */
export type Span = {
  line: number;
  col: number;
  endLine: number;
  endCol: number;
};

export type DiagnosticSeverity = "error" | "warning";

export type Diagnostic = {
  severity: DiagnosticSeverity;
  code: string;
  message: string;
  line: number;
  col: number;
};

/** `param` is only inside a macro's `define`: expanding it puts the call's value there. */
export type VarRoot = "data" | "ui" | "item" | "index" | "param";

/** Typed scalar, reference, call, or list values carried by node arguments and properties. */
export type DslValue =
  | { kind: "string"; value: string }
  | { kind: "number"; value: number }
  | { kind: "boolean"; value: boolean }
  | { kind: "null" }
  | { kind: "ident"; value: string }
  | { kind: "var"; root: VarRoot; path: string[] }
  | { kind: "ref"; target: string; prop?: string }
  | { kind: "pointer"; segments: string[] }
  | { kind: "call"; name: string; args: DslValue[] }
  | { kind: "list"; items: DslValue[] };

/** One parsed statement (`kind arg* prop* { children }`) in a DSL document. */
export type DslNode = {
  kind: string;
  /** Assigned during validation/normalization; explicit `id=` wins, otherwise deterministic path id. */
  id?: string;
  args: DslValue[];
  props: Record<string, DslValue>;
  children: DslNode[];
  span: Span;
  /** True when auto-closed at EOF while streaming partial input. */
  incomplete?: boolean;
};

export type ParseOptions = {
  /** Tolerates unterminated strings, lists, and blocks at EOF for progressive rendering. */
  streaming?: boolean;
};

export type ParseResult = {
  nodes: DslNode[];
  diagnostics: Diagnostic[];
  /** True when the input ended inside an unfinished string, list, call, or block. */
  incomplete: boolean;
};

export type Confidence = "high" | "medium" | "low";
export type SurfaceSlot = "stage" | "inline" | "pane";

/** Lightweight metadata extracted from a validated surface AST for Needs you and headers. */
export type SurfaceSummary = {
  id: string;
  title: string;
  slot: SurfaceSlot;
  wait: boolean;
  replaces?: string;
  confidence: Confidence | null;
  recommended: string | null;
  /** Every option; `multi` when others beside it can be picked too. */
  choices: { id: string; title: string; recommended: boolean; multi: boolean }[];
  parts: string[];
};

/** Plain JSON value used for `$data` and `$ui` runtime state stores. */
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

/** RFC 6902 JSON Patch operation targeting `$data`. */
export type JsonPatchOp =
  | { op: "add"; path: string; value: JsonValue }
  | { op: "replace"; path: string; value: JsonValue }
  | { op: "remove"; path: string };

/** Parsed surgical update operation from a `patch "<surface-id>" { ... }` block. */
export type PatchOp =
  | { op: "data"; path: string; value: JsonValue }
  | { op: "data-remove"; path: string }
  | { op: "set"; target: string; prop: string; value: DslValue; span: Span }
  | { op: "append"; target: string; nodes: DslNode[]; span: Span }
  | { op: "replace"; target: string; node: DslNode }
  | { op: "remove"; target: string };

export type SurfacePatch = {
  surfaceId: string;
  ops: PatchOp[];
};

/** Structured user intent serialized back to the agent as `reply "<surface-id>" { ... }`. */
export type SurfaceReply = {
  surfaceId: string;
  pick?: string[];
  action?: { name: string; input?: string };
  mix?: Record<string, string>;
  scores?: Record<string, Record<string, number>>;
  edits?: { target: string; before: string; after: string }[];
  comments?: { target: string; note: string }[];
  /** Notes on a spot in a frame: `x` and `y` are percentages of its width and height, from its top left. */
  pins?: { target: string; x: number; y: number; note: string }[];
  tokens?: Record<string, string>;
  /** The source file behind each node the reply edits, comments on, mixes or restyles, as its `source` prop says. */
  sources?: Record<string, string>;
  ui?: JsonObject;
  note?: string;
};
