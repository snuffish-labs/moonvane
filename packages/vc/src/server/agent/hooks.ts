import { resolve, sep } from "node:path";
import type { Options, StopHookInput, SyncHookJSONOutput } from "@anthropic-ai/claude-agent-sdk";
import { realish } from "../util/realish.js";
import { bashWriteTargets } from "./bash.js";

/** vc's SDK hooks, built by hooksFor. */
export type HookConfig = {
  /** Stop hook: may send the turn back once with a reason (the build contract reminder). */
  onStop?: (input: StopHookInput) => SyncHookJSONOutput | Promise<SyncHookJSONOutput>;
  /** A file edit finished (Edit, Write, MultiEdit, NotebookEdit). */
  onEdit?: (input: EditInput) => void;
  /** A file edit or a Bash command (GATED_TOOLS) is about to run: `{}` lets it through, a PreToolUse deny stops it with a reason. */
  beforeEdit?: (input: EditInput) => SyncHookJSONOutput | Promise<SyncHookJSONOutput>;
  /** PreCompact: a `block` decision holds the compact (plan HO4d). */
  beforeCompact?: (trigger: "manual" | "auto") => SyncHookJSONOutput;
  /** PostCompact: a compact ran, held or not. */
  afterCompact?: () => void;
};

/**
 * Holds a plan session's first automatic compact, once per Claude Code session (plan HO4d): `plan()` once Klådler says
 * the window's session runs a plan's phase, `reset()` when another Claude Code session starts in it, and `before` is the
 * PreCompact hook's answer. A held compact asks "Hand off or compact?"; the next automatic one goes through whatever the
 * answer, so work never stops, and closes the question. A manual `/compact` is never held. Claude Code compacts despite
 * the block when the conversation can't go out uncompacted, so a held compact never fails a turn; `after`, the
 * PostCompact hook, closes the question then too.
 */
export function compactHold(ask: (signal: AbortSignal) => Promise<boolean>): {
  plan: () => void;
  reset: () => void;
  before: (trigger: "manual" | "auto") => SyncHookJSONOutput;
  after: () => void;
} {
  let inPlan = false;
  let held = false;
  let asking: AbortController | null = null;
  const close = () => {
    asking?.abort();
    asking = null;
  };
  return {
    plan: () => {
      inPlan = true;
    },
    reset: () => {
      close();
      held = false;
    },
    before: (trigger) => {
      if (trigger !== "auto" || !inPlan) return {};
      if (held) {
        close();
        return {};
      }
      held = true;
      asking = new AbortController();
      // The answer only closes the card: Hand off opens the sheet in the window, and the next compact goes through.
      void ask(asking.signal);
      return {
        decision: "block",
        reason: "Klådler held this automatic compact once: the user can hand off to a fresh session instead.",
      };
    },
    after: close,
  };
}

/** What the PreToolUse hook passes on about an edit. */
export type EditInput = { toolName: string; toolInput: unknown };

/** Plugin name prefix of the bundled plugin's commands (`src/plugin/.claude-plugin/plugin.json`). */
export const PLUGIN_PREFIX = "vc:";

/** True when the session lists a command of the bundled plugin, so the plugin loaded. */
export function hasPluginCommands(commands: { name: string }[]): boolean {
  return commands.some((c) => c.name.startsWith(PLUGIN_PREFIX));
}

/** Tools whose success means code was written. */
export const EDIT_TOOLS = "Edit|Write|MultiEdit|NotebookEdit";

/** Tools the mixed-pick gate looks at before they run: the edit tools, and Bash for commands that plainly write files. */
export const GATED_TOOLS = `${EDIT_TOOLS}|Bash`;

/** The file an edit tool writes: `file_path`, or `notebook_path` for NotebookEdit; null when it names none. */
export function editTarget(toolName: string, input: unknown): string | null {
  if (!input || typeof input !== "object") return null;
  const key = toolName === "NotebookEdit" ? "notebook_path" : "file_path";
  const v = (input as Record<string, unknown>)[key];
  return typeof v === "string" && v ? v : null;
}

/**
 * The paths a gated tool call writes: an edit tool's one file, or what a Bash command plainly writes
 * (bashWriteTargets, which leaves out what it cannot tell). Relative paths are read from the project folder.
 */
export function writeTargets(toolName: string, input: unknown): string[] {
  if (toolName === "Bash") {
    const command = input && typeof input === "object" ? (input as Record<string, unknown>).command : undefined;
    return typeof command === "string" ? bashWriteTargets(command) : [];
  }
  const target = editTarget(toolName, input);
  return target === null ? [] : [target];
}

const within = (p: string, dir: string) => p === dir || p.startsWith(dir.endsWith(sep) ? dir : dir + sep);

/**
 * True when `target` (relative paths read from `cwd`) is inside `cwd` and in none of `exempt`.
 * Symlinks are resolved on both sides, so `/tmp/x` and `/private/tmp/x` are the same folder.
 */
export function insideProject(target: string, cwd: string, exempt: string[] = []): boolean {
  const t = realish(resolve(cwd, target));
  if (!within(t, realish(resolve(cwd)))) return false;
  return !exempt.some((e) => within(t, realish(resolve(e))));
}

/**
 * The app's SDK hooks: Stop for the contract reminder, PostToolUse on edits to mark a contract built,
 * PreToolUse on edits and Bash (GATED_TOOLS) for the mixed-pick gate.
 */
export function hooksFor(cfg: HookConfig): Options["hooks"] | undefined {
  const hooks: NonNullable<Options["hooks"]> = {};
  const onStop = cfg.onStop;
  const onEdit = cfg.onEdit;
  const beforeEdit = cfg.beforeEdit;
  if (onStop)
    hooks.Stop = [{ hooks: [async (input) => (input.hook_event_name === "Stop" ? await onStop(input) : {})] }];
  const beforeCompact = cfg.beforeCompact;
  // A subagent compacts its own context, not the session's: only the main thread's compacts are held or close the card.
  if (beforeCompact)
    hooks.PreCompact = [
      {
        hooks: [
          async (input) =>
            input.hook_event_name === "PreCompact" && input.agent_id === undefined ? beforeCompact(input.trigger) : {},
        ],
      },
    ];
  const afterCompact = cfg.afterCompact;
  if (afterCompact)
    hooks.PostCompact = [
      {
        hooks: [
          async (input) => {
            if (input.hook_event_name === "PostCompact" && input.agent_id === undefined) afterCompact();
            return {};
          },
        ],
      },
    ];
  if (beforeEdit) {
    hooks.PreToolUse = [
      {
        matcher: GATED_TOOLS,
        hooks: [
          async (input) =>
            input.hook_event_name === "PreToolUse"
              ? await beforeEdit({ toolName: input.tool_name, toolInput: input.tool_input })
              : {},
        ],
      },
    ];
  }
  if (onEdit) {
    hooks.PostToolUse = [
      {
        matcher: EDIT_TOOLS,
        hooks: [
          async (input) => {
            if (input.hook_event_name === "PostToolUse")
              onEdit({ toolName: input.tool_name, toolInput: input.tool_input });
            return {};
          },
        ],
      },
    ];
  }
  return Object.keys(hooks).length ? hooks : undefined;
}
