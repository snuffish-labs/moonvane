// SurfaceFeature: MoonVane's in-process MCP server (`kladler_ui`) and Feature definition for DSL surfaces.

import { join } from "node:path";
import { createSdkMcpServer, type HookJSONOutput, tool } from "@anthropic-ai/claude-agent-sdk";
import { type Diagnostic, type JsonObject, parsePatch, printSurface } from "@moonvane/dsl";
import { z } from "zod";
import type { Feature } from "../feature.js";
import { TEMPLATE_DRAFT_MOST, type TemplateExample } from "../protocol.js";
import type { PendingAsker } from "../session/pending-work.js";
import type { SurfaceBroker, SurfaceOpenResult, SurfacePatchResult } from "./broker.js";
import { readTemplate } from "./kit.js";
import { CODE_DRAWING_PROMPT, SURFACE_PROMPT, TEMPLATE_MAKING_PROMPT } from "./prompt.js";

export const SURFACE_SERVER_NAME = "kladler_ui";

/** Tool names auto-allowed by `CardBroker` when served from the in-process SDK MCP server. */
export const SURFACE_MCP_TOOLS: ReadonlySet<string> = new Set([
  `mcp__${SURFACE_SERVER_NAME}__surface_open`,
  `mcp__${SURFACE_SERVER_NAME}__surface_patch`,
  `mcp__${SURFACE_SERVER_NAME}__surface_close`,
  `mcp__${SURFACE_SERVER_NAME}__surface_template`,
  `mcp__${SURFACE_SERVER_NAME}__template_examples`,
]);

const REPAIR_HINTS: Readonly<Record<string, string>> = {
  "expected-surface": 'Wrap nodes in a single root `surface "<id>" title="..." { ... }` block.',
  "expected-patch": 'Use `patch "<surface-id>" { data /path = value; set @id.prop value }` for patches.',
  "unknown-primitive": "Use only primitives listed in the MoonVane Surfaces prompt (no raw HTML tags).",
  "unknown-prop":
    "Check allowed props on this primitive (universal modifiers: id, gap, pad, tone, surface, density, align, editable).",
  "invalid-enum": "Pick one of the listed enum values without extra punctuation.",
  "invalid-action": 'Use an action call like `toggle($ui.open)`, `set($ui.tab, "all")`, or `emit("name")`.',
  "invalid-action-target": "Only `$ui.*` state is mutable from UI actions; update `$data.*` via `surface_patch`.",
  "invalid-feed":
    'Write the feeds out, as in `feeds=["git.status"]`; other live data goes in `$data` with `surface_patch`.',
  "refresh-without-feeds": 'Give the surface the feeds first, as in `feeds=["git.status"]`, or use `emit("name")`.',
  "unexpected-children":
    "Leaf primitives (text, badge, button, table, code, diff, diagram, drawing, sandbox, chart, sparkline, recommend, matrix) cannot contain `{ ... }` children.",
  "unterminated-string": 'Close every `"..."` or multiline `"""..."""` string literal.',
  "macro-args": 'Name every value of a macro, as in `stat label="Open" value=$data.open`.',
  "missing-macro-param": "Pass every param the macro's line in the prompt lists.",
  "unknown-macro-param": "Pass only the params the macro's line in the prompt lists, and `id`.",
  "macro-children": "Pass a macro's content through its params, or write the block out in primitives.",
  "invalid-owner":
    'Write `owner="api"` on a `card` or `part`, with the `name` you give that subagent in its Agent call.',
  "nested-owner": "Put each worker's section beside the others, not inside one.",
  "not-your-section":
    "Patch nodes inside the card or part with your name as `owner`, without adding `state`, `tokens` or `recommend`, and `$data` under your name, as in `data /<name>/done = 3`.",
  "invalid-drawing":
    "Use only the elements and attributes under Drawings: colours are role tokens such as `accent`, looks are attributes, never `style` or `class`, and there are no scripts, images or outside links.",
  "missing-alt": 'Say what the drawing shows, for someone who can\'t see it: `alt="..."`.',
  "sandbox-off": "Draw it with `drawing`, or without a picture. The user can turn on drawings with code in Settings.",
  "duplicate-id": "Give each node a unique `id=` within the surface.",
};

/** Formats DSL diagnostics with deduplicated, actionable repair hints for LLM self-correction. */
export function formatSurfaceDiagnostics(diagnostics: readonly Diagnostic[]): string {
  const lines = diagnostics.map((d) => `${d.line}:${d.col} [${d.code}] ${d.message}`);
  const hints = [...new Set(diagnostics.map((d) => REPAIR_HINTS[d.code]).filter((h): h is string => Boolean(h)))];
  if (hints.length === 0) return lines.join("\n");
  return `${lines.join("\n")}\nHints:\n${hints.map((h) => `- ${h}`).join("\n")}`;
}

type ToolTextResult = { content: [{ type: "text"; text: string }]; isError?: true };

function textResult(text: string, isError = false): ToolTextResult {
  return isError ? { content: [{ type: "text", text }], isError: true } : { content: [{ type: "text", text }] };
}

function formatOpenResult(res: SurfaceOpenResult): ToolTextResult {
  if (!res.ok) {
    return textResult(`Invalid surface DSL — fix and retry:\n${formatSurfaceDiagnostics(res.diagnostics)}`, true);
  }
  if (res.status === "sent") return textResult(res.replyDsl);
  if (res.status === "action") return textResult(res.event);
  if (res.status === "shown") return textResult(`Surface "${res.id}" opened (rev ${res.rev}, non-blocking).`);
  return textResult(`Surface "${res.id}" ${res.status}: ${res.reason.replace(/\.$/, "")}.`);
}

function formatPatchResult(res: SurfacePatchResult): ToolTextResult {
  if (!res.ok) {
    return textResult(
      `Invalid patch DSL — nothing was applied, fix and retry:\n${formatSurfaceDiagnostics(res.diagnostics)}`,
      true,
    );
  }
  const missing = res.missing.length > 0 ? ` Missing targets: ${res.missing.join(", ")}.` : "";
  const unseen = res.unseenCode ? " The user has drawings with code off, so they don't see the <sandbox> on it." : "";
  return textResult(`Patched "${res.id}" (rev ${res.rev}, ${res.applied} ops applied).${missing}${unseen}`);
}

const DRAFT_GONE = "The template's draft was saved or deleted";

const TEMPLATE_CODE_OFF =
  "The user has drawings with code off, so a surface can't hold this template's <sandbox>. Draw that part with `drawing`, or leave it out.";

/** The draft of a session that makes a template, as the session host knows it. */
export type TemplateMaking = {
  /**
   * The id of the draft's surface: the one main named at the start, else the first that Claude itself opens without
   * waiting for a reply, set here then. Null before any. Once the conversation has no such surface, closed or cut
   * away, the next one Claude opens that way takes its place.
   */
  surface: string | null;
  /** The draft was saved or deleted, so nothing more is kept in it. */
  gone: boolean;
  /** The ids the draft's surface had before the user gave it another, for when a rewind brings one back. */
  earlier: string[];
  /** Gets the draft's surface, by its id, and its source, each time the surface opens, is patched or is put back. */
  drew: (surface: string, dsl: string) => void;
  /** Gets the name of the data the draft shows, and the other sets of data to try it with. */
  examples: (shown: string, others: TemplateExample[]) => void;
};

/**
 * Hands on the draft of a session that makes a template as its surface is now: after Claude drew it, and after a
 * rewind put the surfaces back as they were. Nothing while its surface isn't open, and once the draft is gone.
 * Answers with what Claude is to know when the draft is more than main keeps, else with nothing.
 */
function handOnDraft(broker: SurfaceBroker, making: TemplateMaking): string {
  const shown = broker.snapshot().find((s) => s.id === making.surface);
  if (!shown || making.gone) return "";
  const dsl = printSurface(shown.surface, shown.data);
  if (dsl.length > TEMPLATE_DRAFT_MOST.size)
    return ` With its data this is more than a template's draft keeps, ${TEMPLATE_DRAFT_MOST.size} characters, so the draft stays as it was before.`;
  making.drew(shown.id, dsl);
  return "";
}

/** Puts the user's own source on the draft's surface, and hands it on as they wrote it. */
export function takeEdit(broker: SurfaceBroker, making: TemplateMaking, dsl: string): void {
  if (making.gone) return;
  const id = broker.rewrite(making.surface, dsl);
  if (id !== null && id !== making.surface) {
    if (making.surface !== null) making.earlier.push(making.surface);
    making.surface = id;
  }
  // Also when it can't be drawn: what the session last said of its draft is never older than what the user wrote.
  if (making.surface !== null) making.drew(making.surface, dsl);
}

/** Hands the draft on as a rewind left it, under the id it had then. */
export function draftBack(broker: SurfaceBroker, making: TemplateMaking): void {
  const open = new Set(broker.snapshot().map((s) => s.id));
  if (making.surface !== null && !open.has(making.surface))
    making.surface = making.earlier.findLast((id) => open.has(id)) ?? making.surface;
  handOnDraft(broker, making);
}

/** The longest text for Claude: of a hook, whose longer one Claude Code puts in a file, and of a tool's answer. */
const MOST = { hook: 9_000, tool: 50_000 };

/** The draft as the user left it, for `asker`, once after they changed it; null when it has that, or a hook can't say it. */
function editedDraft(
  broker: SurfaceBroker,
  making: TemplateMaking,
  by: keyof typeof MOST,
  asker?: PendingAsker,
): string | null {
  const shown = broker.snapshot().find((s) => s.id === making.surface);
  if (!shown || making.gone || !broker.editedSince(shown.id, asker)) return null;
  const all = printSurface(shown.surface, shown.data);
  const source =
    all.length <= MOST[by]
      ? all
      : `${printSurface(shown.surface, {})}\n\nIts $data is too long to show here. Patch the surface, so the data stays.`;
  if (by === "hook" && source.length > MOST.hook) return null;
  broker.toldEdit(shown.id, asker);
  return `The user changed the source of the template's draft since you last had it. The surface "${shown.id}" is now:\n\n${source}`;
}

export type SurfaceFeatureOptions = {
  /** Resolves which asker (main or subagent) invoked a tool call. */
  askerFor?: (toolUseId: string | undefined) => PendingAsker;
  /** Optional extra prompt lines appended after `SURFACE_PROMPT`. */
  extraPrompt?: string;
  /**
   * The folder of the user's own templates, when the prompt lists any: Claude then gets one's source by its name. Not
   * one of `untold`, the paths of the templates the user keeps from Claude.
   */
  ownTemplates?: { dir: string; untold: readonly string[] };
  /** In a session that makes a template: its draft, and what hears of it. The host makes one for all its agents. */
  making?: TemplateMaking;
};

/** The id of the tool call an MCP tool's handler was called for. */
export function extractToolUseId(extra: unknown): string | undefined {
  if (!extra || typeof extra !== "object") return undefined;
  const rec = extra as { toolUseId?: unknown; _meta?: Record<string, unknown> };
  if (typeof rec.toolUseId === "string" && rec.toolUseId) return rec.toolUseId;
  const metaId = rec._meta?.["claudecode/toolUseId"];
  return typeof metaId === "string" && metaId ? metaId : undefined;
}

/** Refuses what `asker` does to `id` as it was before the user changed the draft, and gives it as it is now. */
function outdated(
  broker: SurfaceBroker,
  making: TemplateMaking | undefined,
  /** Read from what Claude wrote, and only where there is a draft. */
  id: () => string | null | undefined,
  asker: PendingAsker | undefined,
) {
  if (!making?.surface || id() !== making.surface) return null;
  const now = editedDraft(broker, making, "tool", asker);
  return now === null
    ? null
    : textResult(`Nothing was drawn. ${now}\n\nKeep their change, and draw yours on it.`, true);
}

/** Gives Claude, with your message, the draft's source when you changed it since. */
function tellEdit(broker: SurfaceBroker, making: TemplateMaking): HookJSONOutput {
  const text = editedDraft(broker, making, "hook");
  return text === null ? {} : { hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: text } };
}

/** Creates the `@moonvane/core` `Feature` that equips a Claude Code session with DSL surfaces over AG-UI. */
export function createSurfaceFeature(broker: SurfaceBroker, opts: SurfaceFeatureOptions = {}): Feature {
  const { making } = opts;
  /**
   * Hands on the draft of a session that makes a template when surface `id` is it, and answers with what Claude is to
   * know beside the tool's own words. A surface a subagent opened, and one that waits for a reply, is a part of the
   * talk and never the draft. Only one Claude `opened` begins the draft: a patch may be of a question's surface, which
   * is open again after a restart and waits no more.
   */
  const drew = (id: string, opened: boolean): string => {
    const open = broker.snapshot();
    const shown = open.find((s) => s.id === id);
    if (!making || !shown || shown.asker.kind === "subagent") return "";
    if (broker.waitingSurfaces().some((s) => s.id === id)) return "";
    // The conversation has no draft at its start, and none again once that surface is closed or cut away.
    const has = open.some((s) => s.id === making.surface);
    if (!has && !opened) return "";
    if (!has) making.surface = id;
    if (id !== making.surface)
      return ` This is not the template's draft: MoonVane keeps "${making.surface}" as that, and no other surface.`;
    if (making.gone) return ` ${DRAFT_GONE}, and this is not kept in it.`;
    return handOnDraft(broker, making);
  };
  /** What Claude is to know when it opened the draft's surface as one that waits: that is a question, and not kept. */
  const waited = (id: string): string =>
    making && !making.gone && id === making.surface
      ? " This waited for a reply, so it is not kept in the template's draft: open the draft with wait=false."
      : "";
  const noted = (result: ToolTextResult, note: string): ToolTextResult =>
    note === "" ? result : { ...result, content: [{ type: "text", text: `${result.content[0].text}${note}` }] };

  const openTool = tool(
    "surface_open",
    "Open or update a native MoonVane DSL surface beside the chat. Use it by default, with wait=false, when your answer to the user can be shown: a list of things with fields, a comparison, a flow, numbers, status or a mockup. A subagent reports to the agent that started it, so it opens one only when told to. Set wait=true to pause until the user replies, or omit wait to let confidence gating decide.",
    {
      dsl: z.string().describe('Complete `surface "<id>" ... { ... }` DSL block'),
      data: z.record(z.string(), z.unknown()).optional().describe("Initial $data JSON object"),
      wait: z.boolean().optional().describe("True to block for user reply; false to show non-blocking"),
      replaces: z.string().optional().describe("Earlier surface id this version replaces for diffing"),
    },
    async (args, extra) => {
      const toolUseId = extractToolUseId(extra);
      const asker = opts.askerFor?.(toolUseId);
      const old = outdated(broker, making, () => broker.idOf(args.dsl), asker);
      if (old) return old;
      const res = await broker.open({
        dsl: args.dsl,
        ...(args.data ? { data: args.data as JsonObject } : {}),
        ...(args.wait !== undefined ? { wait: args.wait } : {}),
        ...(args.replaces ? { replaces: args.replaces } : {}),
        ...(asker ? { asker } : {}),
      });
      const note = !res.ok ? "" : res.status === "shown" ? drew(res.id, true) : waited(res.id);
      return noted(formatOpenResult(res), note);
    },
  );

  const patchTool = tool(
    "surface_patch",
    'Apply surgical `$data` or AST updates (`patch "<id>" { ... }`) to an open surface in place.',
    {
      dsl: z.string().describe('A `patch "<id>" { data /k = v; set @node.prop val; ... }` block'),
    },
    async (args, extra) => {
      const asker = opts.askerFor?.(extractToolUseId(extra));
      const old = outdated(broker, making, () => parsePatch(args.dsl).patch?.surfaceId, asker);
      if (old) return old;
      const res = broker.patch(args.dsl, asker);
      return noted(formatPatchResult(res), res.ok ? drew(res.id, false) : "");
    },
  );

  const closeTool = tool(
    "surface_close",
    "Close an open surface by id.",
    {
      id: z.string().describe("Surface id to close"),
    },
    async (args, extra) => {
      const asker = opts.askerFor?.(extractToolUseId(extra));
      const old = outdated(broker, making, () => args.id, asker);
      if (old) return old;
      if (broker.sharedWith(args.id, asker)) {
        return textResult(`"${args.id}" is a surface you share, so only the agent that opened it can close it.`, true);
      }
      if (broker.losesStopped(args.id)) {
        return textResult(
          `"${args.id}" is still open. The user has drawings with code off, and its drawing comes back when they turn them on, but not once it is closed. Close it again only if they asked you to.`,
          true,
        );
      }
      const closed = broker.close(args.id, "cancelled", "Closed by agent");
      return closed ? textResult(`Closed surface "${args.id}".`) : textResult(`No open surface "${args.id}".`, true);
    },
  );

  const { ownTemplates } = opts;
  // The only way to them that needs no approval: one file's text by its name, and nothing else of that folder.
  const templateTool =
    ownTemplates === undefined
      ? []
      : [
          tool(
            "surface_template",
            "Get the source of one of the user's own templates, to start a surface from.",
            { file: z.string().describe("The template's file name, as the prompt lists it") },
            async (args) => {
              try {
                // One the user keeps from Claude reads as one that isn't there.
                if (ownTemplates.untold.includes(join(ownTemplates.dir, args.file)))
                  throw new Error(`There is no template \`${args.file}\``);
                const source = readTemplate(ownTemplates.dir, args.file);
                return textResult(broker.refusesCodeIn(source) ? `${TEMPLATE_CODE_OFF}\n\n${source}` : source);
              } catch (err) {
                return textResult(err instanceof Error ? err.message : String(err), true);
              }
            },
          ),
        ];

  const { name: mostName, others: mostOthers, size: mostSize } = TEMPLATE_DRAFT_MOST;
  const setName = z.string().max(mostName);
  const examplesTool =
    making === undefined
      ? []
      : [
          tool(
            "template_examples",
            "Name the example data the user can try the template's draft with before they save it.",
            {
              shown: setName.describe('A short name for the data the draft shows now, such as "Last week"'),
              others: z
                .array(z.object({ name: setName, data: z.record(z.string(), z.unknown()) }))
                .max(mostOthers)
                .describe("Up to two more sets, each a short name and a whole $data object of the same shape"),
            },
            async (args) => {
              if (making.gone) return textResult(`${DRAFT_GONE}, so there is nothing to try.`, true);
              const draft = broker.snapshot().find((s) => s.id === making.surface);
              if (!draft) return textResult("The draft's surface isn't open. Draw the draft first.", true);
              // The data the draft shows is in its source, so only its name goes with the other sets.
              const others = args.others.map((set) => ({ name: set.name.trim(), data: set.data }));
              const shown = args.shown.trim();
              const names = [shown, ...others.map((set) => set.name)];
              if (names.includes("") || new Set(names).size < names.length)
                return textResult("Each set needs a name of its own, so the user can tell them apart.", true);
              if (JSON.stringify(others).length > mostSize)
                return textResult(`That is more data than a draft keeps: ${mostSize} characters.`, true);
              making.examples(shown, others);
              return textResult(`The user can try "${draft.id}" with: ${names.join(", ")}.`);
            },
          ),
        ];

  const server = createSdkMcpServer({
    name: SURFACE_SERVER_NAME,
    version: "0.1.0",
    tools: [openTool, patchTool, closeTool, ...templateTool, ...examplesTool],
    // Behind tool search, Claude would have to look the tools up first, and answers in Markdown instead.
    alwaysLoad: true,
  });

  const prompt = [
    SURFACE_PROMPT,
    broker.codeAllowed ? CODE_DRAWING_PROMPT : "",
    opts.extraPrompt ?? "",
    making ? TEMPLATE_MAKING_PROMPT : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  return {
    mcpServers: { [SURFACE_SERVER_NAME]: server },
    prompt,
    ...(making && { hooks: { UserPromptSubmit: [{ hooks: [async () => tellEdit(broker, making)] }] } }),
  };
}
