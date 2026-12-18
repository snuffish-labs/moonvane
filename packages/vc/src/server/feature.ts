import { resolve } from "node:path";
import type { Feature } from "@kladler/core";
import type { AskerIndex } from "./agent/askers.js";
import { editTarget, type HookConfig, hooksFor } from "./agent/hooks.js";
import { writeStderr } from "./cli/lifecycle.js";
import { DecisionHints, recordsIndex } from "./decisions/context.js";
import { repoRoot } from "./decisions/decision-record.js";
import { repoPath, why } from "./decisions/why.js";
import { MAIN_ASKER, showScreenServer, type ToolDeps } from "./screens/show-screen.js";
import type { Hub } from "./session/hub.js";
import type { SessionFiles } from "./session/session-files.js";
import { headSha } from "./util/git.js";

export type VcFeatureSpec = {
  hub: Hub;
  files: SessionFiles;
  /** Which subagent made each vc tool call (D4's inbox tags). */
  askers: AskerIndex;
  compare: NonNullable<ToolDeps["compare"]>;
  drawings: NonNullable<ToolDeps["drawings"]>;
  /** vc's prompt (`agent/prompt.md`), filled in for this run. */
  prompt: string;
  /** vc's own Claude Code plugin: its skills show as `/vc:<name>`. */
  pluginDir: string;
  /** The session's folder. */
  cwd: string;
  /** False once the session is replaced: its hooks then do nothing. */
  live: () => boolean;
  /** Tells Klådler a phase is done (the phase_done tool). */
  phaseDone: () => void;
  /** The PreCompact hook's answer: holds a plan session's first automatic compact (plan HO4d). */
  beforeCompact: NonNullable<HookConfig["beforeCompact"]>;
  /** The PostCompact hook: a compact ran, which closes a held compact's question. */
  afterCompact: NonNullable<HookConfig["afterCompact"]>;
};

/**
 * vc as a feature of one session (plan phase 0c): the show_screen tools, the contract and mixed-pick hooks, the
 * prompt with the repository's active decision records, and the `/vc:*` skills.
 */
export async function vcFeature(s: VcFeatureSpec): Promise<Feature> {
  const { hub, live } = s;
  // The repository's active decision records: an index in the prompt, a note on the first edit of a file one owns.
  const recordsRoot = await repoRoot(s.cwd);
  let index = "";
  try {
    index = recordsIndex(recordsRoot);
  } catch (e) {
    writeStderr(`vc: could not read the decision records: ${(e as Error).message}\n`);
  }
  const hints = new DecisionHints();
  return {
    mcpServers: {
      vc: showScreenServer(hub.screens, {
        askerFor: async (toolUseId) => {
          const task = await s.askers.taskFor(toolUseId);
          return task ? { kind: "subagent", id: task, label: hub.subagentLabel(task) ?? "Subagent" } : MAIN_ASKER;
        },
        contracts: hub.contracts,
        files: s.files,
        compare: s.compare,
        confirm: (tool, detail) => hub.cards.confirm(tool, detail),
        drawings: s.drawings,
        openLive: (url) => hub.live.open(url, "claude"),
        head: () => headSha(hub.context.cwd),
        phaseDone: () => live() && s.phaseDone(),
        why: async ({ path, line }) => {
          const here = hub.context.cwd;
          const top = await repoRoot(here);
          const rel = repoPath(top, here, path);
          if (!rel) throw new Error(`${path} is not inside the repository at ${top}.`);
          return why(top, rel, line ?? null);
        },
      }),
    },
    hooks: hooksFor({
      onStop: (input) => (live() ? hub.onStop(input) : {}),
      beforeCompact: (trigger) => (live() ? s.beforeCompact(trigger) : {}),
      afterCompact: () => {
        if (live()) s.afterCompact();
      },
      onEdit: (input) => {
        if (!live()) return;
        const target = editTarget(input.toolName, input.toolInput);
        hub.contracts.markBuilt(target ? resolve(hub.context.cwd, target) : null);
      },
      beforeEdit: (input) => {
        if (!live()) return {};
        const gate = hub.onBeforeEdit(input);
        if (Object.keys(gate).length) return gate;
        return hints.forEdit(recordsRoot, s.cwd, editTarget(input.toolName, input.toolInput));
      },
    }),
    prompt: s.prompt + index,
    pluginDir: s.pluginDir,
  };
}
