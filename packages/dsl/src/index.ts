// @moonvane/dsl public API: pure TypeScript DSL parser, validator, expressions, state/patch reducers, and reply codec.

export type {
  Confidence,
  Diagnostic,
  DiagnosticSeverity,
  DslNode,
  DslValue,
  JsonObject,
  JsonPatchOp,
  JsonValue,
  ParseOptions,
  ParseResult,
  PatchOp,
  Span,
  SurfacePatch,
  SurfaceReply,
  SurfaceSlot,
  SurfaceSummary,
} from "./ast.js";
export {
  DRAWING_COLOURS,
  DRAWING_MOTION,
  type Drawing,
  type DrawingEl,
  type DrawingProblem,
  parseDrawing,
} from "./drawing.js";
export { type BoundDrawing, bindDrawing } from "./drawing-state.js";
export { type EvalResult, type EvalScope, evalBoolExpr, evalExpr, resolveVarPath } from "./expr.js";
export {
  type Flowchart,
  type FlowEdge,
  type FlowNode,
  parseFlowchart,
} from "./flowchart.js";
export { ICON_NAMES, type IconName, iconNamed } from "./icons.js";
export { type LexResult, type Token, type TokenKind, tokenize } from "./lexer.js";
export { type MacroSet, NO_MACROS, parseMacros } from "./macros.js";
export { parseDsl } from "./parser.js";
export { printedData, printSurface } from "./print.js";
export { parseReply, serializeReply } from "./reply.js";
export {
  ACTION_VERBS,
  type ActionVerb,
  asksQuestions,
  extractSurfaceSummary,
  FEED_NAMES,
  type FeedName,
  feedPointer,
  PRIMITIVE_NAMES,
  PRIMITIVE_SPECS,
  type PrimitiveSpec,
  sectionOwner,
  sectionOwners,
  surfaceFeeds,
  type ValidateResult,
  validateSurface,
  webAddress,
} from "./schema.js";
export { type PathLine, sourcesOf, splitPathLine } from "./source.js";
export {
  type ApplyPatchResult,
  applyJsonPatch,
  applySurfacePatch,
  applyUiAction,
  combineMixedOptions,
  dslValueToJson,
  extractInitialUi,
  extractTokens,
  parsePatch,
} from "./state.js";
export { parseAndValidateSurface } from "./surface.js";
