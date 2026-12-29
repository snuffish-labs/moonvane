// The model and effort a session started without either runs on, in words (board C-new's "Opus 5.5 · high"): the
// user's Claude Code settings name a model alias or none, and only Claude Code knows which model that is today.

import { homedir } from "node:os";
import type { ModelInfo, Options, Settings } from "@anthropic-ai/claude-agent-sdk";
import { EFFORT_LEVELS, type EffortLevel } from "../protocol.js";
import { claudePath } from "./env.js";

export type { ModelInfo };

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
export const modelKey = (id: string) => id.replace(/\[[^\]]*\]$/, "").replace(/-\d{8}$/, "");

/** The models from Opus 5.5 on: they start only on an effort saved for them, not on the settings' one `effortLevel`. */
const IGNORES_SHARED_EFFORT = /claude-(?:(?:opus|sonnet|haiku)-5-[5-9]|(?:fable|mythos)-5-[2-9])(?!\d)/;

const effortIn = (value: string | undefined): EffortLevel | undefined => EFFORT_LEVELS.find((e) => e === value);

/** The model `picked` (an alias, `default` or a full id) stands for today, its name, and its row in the list if it has one. */
export function resolveModel(models: readonly ModelInfo[], picked: string) {
  const row = models.find((m) => m.value === picked) ?? models.find((m) => m.resolvedModel === picked);
  const id = row?.resolvedModel ?? picked;
  return { id, name: modelName(id) ?? row?.displayName ?? id, row };
}

/** The effort the model `id` starts on: the one saved for it (`own`), else the one effort older models take (`shared`). */
export const savedEffort = <E>(id: string, own: E | undefined, shared: E | undefined): E | undefined =>
  own ?? (IGNORES_SHARED_EFFORT.test(id) ? undefined : shared);

/** Optional model/effort overrides from a project folder's `.claude/settings*.json` (plain JSON, never runs hooks). */
export type ProjectModelSettings = {
  model?: string | null;
  effortLevel?: string | null;
  modelSettings?: Record<string, { effortLevel?: string }>;
};

/** The default model and effort, as the sheet and home show them: `Opus 5.5 · high`, or `Opus 5.5` with no effort set. */
export async function defaultModel(from: DefaultModelSources, project?: ProjectModelSettings): Promise<string> {
  const [settings, models] = await Promise.all([from.settings(), from.models()]);
  const picked = from.env.ANTHROPIC_MODEL || project?.model || settings.model || "default";
  const { id, name } = resolveModel(models, picked);
  // /effort saves per model, by its canonical name; an older settings file has one effort, which newer models ignore.
  const key = modelKey(id);
  const effort =
    effortIn(from.env.CLAUDE_CODE_EFFORT_LEVEL) ??
    savedEffort(
      id,
      effortIn(project?.modelSettings?.[key]?.effortLevel) ?? settings.modelSettings?.[key]?.effortLevel,
      effortIn(project?.effortLevel ?? undefined) ?? settings.effortLevel,
    );
  return effort ? `${name} · ${effort}` : name;
}

/**
 * The model a session with these options starts on when it is given none; undefined when nothing names one. A running
 * session needs it to go back: Claude Code's own `default` skips the settings.
 */
export async function modelFromSettings(options: Options): Promise<string | undefined> {
  const fromEnv = options.env?.ANTHROPIC_MODEL;
  if (fromEnv) return fromEnv;
  const { resolveSettings } = await import("@anthropic-ai/claude-agent-sdk");
  const { cwd = homedir(), settingSources = [] } = options;
  return (await resolveSettings({ cwd, settingSources })).effective.model;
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
