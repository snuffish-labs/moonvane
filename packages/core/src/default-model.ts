// The model and effort a session started without either runs on, in words (board C-new's "Opus 5.5 · high"): the
// user's Claude Code settings name a model alias or none, and only Claude Code knows which model that is today.

import { homedir } from "node:os";
import type { ModelInfo, Settings } from "@anthropic-ai/claude-agent-sdk";
import { claudePath } from "./env.js";
import { EFFORT_LEVELS, type EffortLevel } from "./protocol.js";

export type DefaultModelSources = {
  /** The environment sessions get: `ANTHROPIC_MODEL` and `CLAUDE_CODE_EFFORT_LEVEL` outrank the settings. */
  env: Record<string, string | undefined>;
  /** The user's Claude Code settings (user and managed; a session loads its project's only once trusted). */
  settings: () => Promise<Settings>;
  /** Claude Code's model list, with what each alias resolves to now. */
  models: () => Promise<ModelInfo[]>;
};

/** `claude-opus-5-5` → `Opus 5.5`; null for an id not shaped like Claude's. */
export function modelName(id: string): string | null {
  const m = /^claude-([a-z]+)-(\d{1,2})(?:-(\d{1,2}))?(?!\d)/.exec(id);
  if (!m?.[1] || !m[2]) return null;
  const family = m[1].charAt(0).toUpperCase() + m[1].slice(1);
  return m[3] ? `${family} ${m[2]}.${m[3]}` : `${family} ${m[2]}`;
}

/** `claude-opus-5-5[1m]` or a dated id → `claude-opus-5-5`, the key Claude Code saves a model's settings under. */
const canonical = (id: string) => id.replace(/\[[^\]]*\]$/, "").replace(/-\d{8}$/, "");

/** The models from Opus 5.5 on: they start only on an effort saved for them, not on the settings' one `effortLevel`. */
const IGNORES_SHARED_EFFORT = /claude-(?:(?:opus|sonnet|haiku)-5-[5-9]|(?:fable|mythos)-5-[2-9])(?!\d)/;

const effortIn = (value: string | undefined): EffortLevel | undefined => EFFORT_LEVELS.find((e) => e === value);

/** The default model and effort, as the sheet and home show them: `Opus 5.5 · high`, or `Opus 5.5` with no effort set. */
export async function defaultModel(from: DefaultModelSources): Promise<string> {
  const [settings, models] = await Promise.all([from.settings(), from.models()]);
  const picked = from.env.ANTHROPIC_MODEL || settings.model || "default";
  const row = models.find((m) => m.value === picked) ?? models.find((m) => m.resolvedModel === picked);
  const id = row?.resolvedModel ?? picked;
  const name = modelName(id) ?? row?.displayName ?? id;
  // /effort saves per model, by its canonical name; an older settings file has one effort, which newer models ignore.
  const effort =
    effortIn(from.env.CLAUDE_CODE_EFFORT_LEVEL) ??
    settings.modelSettings?.[canonical(id)]?.effortLevel ??
    (IGNORES_SHARED_EFFORT.test(id) ? undefined : settings.effortLevel);
  return effort ? `${name} · ${effort}` : name;
}

/** How long Claude Code gets to list its models before the label stays generic. */
const LIST_MS = 15_000;

/** The real sources: the settings cascade read in-process, and the model list from a Claude Code that sends nothing. */
export function claudeSources(env: Record<string, string | undefined>): DefaultModelSources {
  // Never a project's settings: MoonVane's own folder isn't one the user trusted, and its hooks mustn't run for a label.
  const cwd = homedir();
  return {
    env,
    settings: async () => {
      const { resolveSettings } = await import("@anthropic-ai/claude-agent-sdk");
      return (await resolveSettings({ cwd, settingSources: ["user"] })).effective;
    },
    models: async () => {
      const { query } = await import("@anthropic-ai/claude-agent-sdk");
      // Sends nothing, and ends once the list is in, so Claude Code isn't left waiting for a message.
      let done: () => void = () => undefined;
      const idle = (async function* () {
        await new Promise<void>((resolve) => {
          done = resolve;
        });
      })();
      const q = query({
        prompt: idle,
        options: { pathToClaudeCodeExecutable: claudePath(), env, cwd, settingSources: ["user"] },
      });
      const timer = setTimeout(() => q.close(), LIST_MS);
      try {
        return await q.supportedModels();
      } finally {
        clearTimeout(timer);
        done();
        q.close();
      }
    },
  };
}
