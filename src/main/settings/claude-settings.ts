// Claude Code's own defaults, shown in MoonVane's Settings (plan M2, S2): read from and written to Claude Code's user
// settings file (~/.claude/settings.json), never copied, so the CLI and MoonVane always agree. Only the keys MoonVane
// shows are touched; everything else in the file stays as it was. No Electron import.

import { mkdir, realpath, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { modelKey, savedEffort } from "@moonvane/core/default-model";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import { PERMISSION_MODES, type PermissionMode } from "@moonvane/core/protocol";

/** The model aliases Claude Code resolves to the newest of each family. */
export const MODELS = ["opus", "sonnet", "haiku"] as const;

/** Claude Code's permission rule lists: run without asking, always ask, never run. */
export const RULE_LISTS = ["allow", "ask", "deny"] as const;
export type RuleList = (typeof RULE_LISTS)[number];

export type ClaudeDefaults = {
  /** `model`: an alias, a full model id set elsewhere, or null for Claude Code's own default. */
  model: string | null;
  /** `permissions.defaultMode`: as the file has it, which may be a mode MoonVane doesn't offer; null when unset. */
  defaultMode: string | null;
  /** `permissions.allow`, `.ask` and `.deny`: rules like `Bash(npm test)`, in the file's order. */
  rules: Record<RuleList, string[]>;
};

/** The efforts Claude Code keeps for a model; its Max holds for one session only. */
export const SAVED_EFFORTS = ["low", "medium", "high", "xhigh"] as const;
type SavedEffort = (typeof SAVED_EFFORTS)[number];

export type ClaudeChange =
  | { model: (typeof MODELS)[number] | null }
  | { defaultMode: PermissionMode | null }
  | { effort: { model: string; level: SavedEffort | null } }
  | { removeRule: { list: RuleList; rule: string } };

/** Claude Code's defaults; none set when the file isn't there. Throws on a file Claude Code couldn't read either. */
export async function readClaudeDefaults(file: string): Promise<ClaudeDefaults> {
  const data = await readObject(file);
  const { model = null, permissions = {} } = data;
  if (model !== null && typeof model !== "string") throw new Error(`${file}: "model" is not a string`);
  if (typeof permissions !== "object" || permissions === null || Array.isArray(permissions)) {
    throw new Error(`${file}: "permissions" is not an object`);
  }
  const p = permissions as Record<string, unknown>;
  const { defaultMode = null } = p;
  if (defaultMode !== null && typeof defaultMode !== "string") {
    throw new Error(`${file}: "permissions.defaultMode" is not a string`);
  }
  const rules = { allow: [], ask: [], deny: [] } as Record<RuleList, string[]>;
  for (const list of RULE_LISTS) {
    const value = p[list] ?? [];
    if (!Array.isArray(value) || value.some((r) => typeof r !== "string")) {
      throw new Error(`${file}: "permissions.${list}" is not a list of rules`);
    }
    rules[list] = value as string[];
  }
  return { model, defaultMode, rules };
}

/**
 * Sets or, with null, removes one default in the file, keeping every other key and the file's permissions (it can
 * hold tokens in `env`). Never writes over a file it can't read.
 */
export async function writeClaudeDefault(link: string, change: ClaudeChange): Promise<void> {
  // The file a dotfiles symlink points at, so the rename below replaces that file and keeps the link.
  const file = await realpath(link).catch((err: NodeJS.ErrnoException) => {
    if (err.code === "ENOENT") return link;
    throw err;
  });
  const data = await readObject(file);
  if ("model" in change) {
    if (change.model === null) delete data.model;
    else data.model = change.model;
  } else if ("effort" in change) {
    const { model, level } = change.effort;
    data.modelSettings = withEffort(file, data.modelSettings, change.effort);
    // An older model with no effort of its own takes the file's one, so that goes too.
    if (level === null && savedEffort(model, undefined, data.effortLevel) !== undefined) delete data.effortLevel;
  } else data.permissions = withPermission(file, data.permissions, change);
  const mode = await stat(file).then(
    (s) => s.mode & 0o777,
    () => 0o600,
  );
  await mkdir(dirname(file), { recursive: true });
  await writeJsonAtomic(file, data, mode);
}

/** `modelSettings` with one model's effort set or, with null, removed; all else it holds stays. */
function withEffort(file: string, before: unknown, { model, level }: { model: string; level: SavedEffort | null }) {
  const all = objectIn(file, "modelSettings", before);
  const { effortLevel: _, ...rest } = objectIn(file, `modelSettings.${model}`, all[model]);
  return { ...all, [model]: level === null ? rest : { ...rest, effortLevel: level } };
}

/** `permissions` with its default mode set or, with null, removed, or without one rule; all else it holds stays. */
function withPermission(
  file: string,
  before: unknown,
  change: Extract<ClaudeChange, { defaultMode: unknown } | { removeRule: unknown }>,
) {
  const permissions = { ...objectIn(file, "permissions", before ?? {}) };
  if ("removeRule" in change) {
    const { list, rule } = change.removeRule;
    const rules = permissions[list];
    if (!Array.isArray(rules) || !rules.includes(rule)) {
      throw new Error(`"${rule}" is not in ${file}'s permissions.${list} any more`);
    }
    permissions[list] = rules.filter((r) => r !== rule);
  } else if (change.defaultMode === null) delete permissions.defaultMode;
  else permissions.defaultMode = change.defaultMode;
  return permissions;
}

function objectIn(file: string, name: string, value: unknown = {}): Record<string, unknown> {
  if (!isObject(value)) throw new Error(`${file}: "${name}" is not an object`);
  return value;
}

/** The effort Claude Code starts the model `id` on, as the file has it; null when unset. */
export async function readEffort(file: string, id: string): Promise<string | null> {
  const { modelSettings, effortLevel } = await readObject(file);
  const name = modelKey(id);
  const own = objectIn(file, `modelSettings.${name}`, objectIn(file, "modelSettings", modelSettings)[name]);
  const level = savedEffort(id, own.effortLevel, effortLevel) ?? null;
  return level === null ? null : String(level);
}

/** An effort Claude Code keeps, or null for its own default. */
export function effortOf(value: unknown): SavedEffort | null {
  if (value === null) return null;
  const known = SAVED_EFFORTS.find((e) => e === value);
  if (!known) throw new Error(`The effort must be one of ${SAVED_EFFORTS.join(", ")}`);
  return known;
}

/** One change from Settings, checked where it enters main; null asks for Claude Code's own default. */
export function claudeChangeOf(key: unknown, value: unknown): ClaudeChange | null {
  if (key === "model") {
    if (value === null) return { model: null };
    const model = MODELS.find((m) => m === value);
    if (!model) throw new Error(`The model must be one of ${MODELS.join(", ")}`);
    return { model };
  }
  if (key === "defaultMode") {
    if (value === null) return { defaultMode: null };
    const mode = PERMISSION_MODES.find((m) => m === value);
    if (!mode) throw new Error(`The permission mode must be one of ${PERMISSION_MODES.join(", ")}`);
    return { defaultMode: mode };
  }
  if (key === "removeRule") return { removeRule: ruleOf(value) };
  return null;
}

function ruleOf(value: unknown): { list: RuleList; rule: string } {
  const { list, rule } = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  const known = RULE_LISTS.find((l) => l === list);
  if (!known || typeof rule !== "string") throw new Error("A rule to remove needs its list and its text");
  return { list: known, rule };
}

/**
 * The mode Claude Code starts a session in `cwd` with when given none: `permissions.defaultMode` from the project's
 * local settings, then its shared settings, then the user's (`userFile`); null when none sets it. Without `cwd`, only the
 * user's: a session doesn't load the settings of a folder the user didn't trust.
 */
export async function readDefaultMode(userFile: string, cwd?: string): Promise<string | null> {
  const own = cwd === undefined ? [] : PROJECT_FILES.map((file) => join(cwd, ".claude", file));
  const files = [...own, userFile];
  for (const file of files) {
    const { defaultMode } = await readClaudeDefaults(file);
    if (defaultMode !== null) return defaultMode;
  }
  return null;
}

/** Where a project's own setting comes from: its local file (kept out of git) or the shared one in the repo. */
export const PROJECT_FILES = ["settings.local.json", "settings.json"] as const;
export type ProjectOverride = { value: string; file: (typeof PROJECT_FILES)[number] };
/** A project's own model and mode, which win over the user's defaults in its sessions; null where it sets none. */
export type ProjectOverrides = { model: ProjectOverride | null; defaultMode: ProjectOverride | null };

/** The model and mode the project in `cwd` sets for itself, each from the first of its files that sets it. */
export async function readProjectOverrides(cwd: string): Promise<ProjectOverrides> {
  const overrides: ProjectOverrides = { model: null, defaultMode: null };
  for (const file of PROJECT_FILES) {
    const read = await readClaudeDefaults(join(cwd, ".claude", file));
    if (read.model !== null) overrides.model ??= { value: read.model, file };
    if (read.defaultMode !== null) overrides.defaultMode ??= { value: read.defaultMode, file };
  }
  return overrides;
}

const nonEmptyString = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

function mergeModelSettings(target: Record<string, { effortLevel?: string }>, raw: unknown): boolean {
  if (!isObject(raw)) return false;
  let added = false;
  for (const [key, entry] of Object.entries(raw)) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") continue;
    if (Object.hasOwn(target, key) || !isObject(entry)) continue;
    const effort = nonEmptyString(entry.effortLevel);
    if (!effort) continue;
    target[key] = { effortLevel: effort };
    added = true;
  }
  return added;
}

/**
 * Plain-JSON read of a folder's model and effort overrides from `.claude/settings.local.json` and `.claude/settings.json`
 * (never executes project hooks); null when the folder sets none (PL15).
 */
export async function readProjectModelSettings(cwd: string): Promise<{
  model: string | null;
  effortLevel: string | null;
  modelSettings: Record<string, { effortLevel?: string }>;
} | null> {
  let model: string | null = null;
  let effortLevel: string | null = null;
  const modelSettings: Record<string, { effortLevel?: string }> = {};
  let found = false;
  for (const file of PROJECT_FILES) {
    const data = await readObject(join(cwd, ".claude", file));
    model ??= nonEmptyString(data.model);
    effortLevel ??= nonEmptyString(data.effortLevel);
    if (mergeModelSettings(modelSettings, data.modelSettings)) found = true;
  }
  return found || model !== null || effortLevel !== null ? { model, effortLevel, modelSettings } : null;
}

async function readObject(file: string): Promise<Record<string, unknown>> {
  const data = await readJsonFile(file);
  if (data === undefined) return {};
  if (!isObject(data)) throw new Error(`${file} is not an object`);
  return data;
}
