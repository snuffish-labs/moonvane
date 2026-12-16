// The model and effort a session started without either runs on, in words (board C-new's "Opus 5.5 · high"): the
// user's Claude Code settings name a model alias or none, and only Claude Code knows which model that is today.

import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { type ModelInfo, query, resolveSettings, type Settings } from "@anthropic-ai/claude-agent-sdk";

export type DefaultModelSources = {
  /** The user's merged Claude Code settings. */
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

/** The default model and effort, as the sheet and home show them: `Opus 5.5 · high`, or `Opus 5.5` with no effort set. */
export async function defaultModel(from: DefaultModelSources): Promise<string> {
  const [settings, models] = await Promise.all([from.settings(), from.models()]);
  const picked = settings.model ?? "default";
  const row = models.find((m) => m.value === picked) ?? models.find((m) => m.resolvedModel === picked);
  const id = row?.resolvedModel ?? picked;
  const name = modelName(id) ?? row?.displayName ?? id;
  // /effort saves per model; an older settings file has one effort for all.
  const effort = settings.modelSettings?.[id]?.effortLevel ?? settings.effortLevel;
  return effort ? `${name} · ${effort}` : name;
}

/** The Claude Code the sessions use: the user's own install, as vc finds it. */
function claudePath(): string {
  const local = join(homedir(), ".local", "bin", "claude");
  return existsSync(local) ? local : "claude";
}

/** How long Claude Code gets to list its models before the label stays generic. */
const LIST_MS = 15_000;

/** The real sources: the settings cascade read in-process, and the model list from a Claude Code that sends nothing. */
export function claudeSources(env: Record<string, string | undefined>): DefaultModelSources {
  return {
    settings: async () => (await resolveSettings()).effective,
    models: async () => {
      // Sends nothing, and ends once the list is in, so Claude Code isn't left waiting for a message.
      let done: () => void = () => undefined;
      const idle = (async function* () {
        await new Promise<void>((resolve) => {
          done = resolve;
        });
      })();
      const q = query({ prompt: idle, options: { pathToClaudeCodeExecutable: claudePath(), env } });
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
