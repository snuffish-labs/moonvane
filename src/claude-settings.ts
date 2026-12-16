// Claude Code's own defaults, shown in Klådler's Settings (plan M2, S2): read from and written to Claude Code's user
// settings file (~/.claude/settings.json), never copied, so the CLI and Klådler always agree. Only the keys Klådler
// shows are touched; everything else in the file stays as it was. No Electron import.

import { chmod, mkdir, readFile, realpath, rename, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { PERMISSION_MODES, type PermissionMode } from "@kladler/core/protocol";

/** The model aliases Claude Code resolves to the newest of each family. */
export const MODELS = ["opus", "sonnet", "haiku"] as const;

export type ClaudeDefaults = {
  /** `model`: an alias, a full model id set elsewhere, or null for Claude Code's own default. */
  model: string | null;
  /** `permissions.defaultMode`: as the file has it, which may be a mode Klådler doesn't offer; null when unset. */
  defaultMode: string | null;
};

export type ClaudeChange = { model: (typeof MODELS)[number] | null } | { defaultMode: PermissionMode | null };

/** Claude Code's defaults; none set when the file isn't there. Throws on a file Claude Code couldn't read either. */
export async function readClaudeDefaults(file: string): Promise<ClaudeDefaults> {
  const data = await readObject(file);
  const { model = null, permissions = {} } = data;
  if (model !== null && typeof model !== "string") throw new Error(`${file}: "model" is not a string`);
  if (typeof permissions !== "object" || permissions === null || Array.isArray(permissions)) {
    throw new Error(`${file}: "permissions" is not an object`);
  }
  const { defaultMode = null } = permissions as Record<string, unknown>;
  if (defaultMode !== null && typeof defaultMode !== "string") {
    throw new Error(`${file}: "permissions.defaultMode" is not a string`);
  }
  return { model, defaultMode };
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
  } else {
    const before = data.permissions ?? {};
    if (typeof before !== "object" || before === null || Array.isArray(before)) {
      throw new Error(`${file}: "permissions" is not an object`);
    }
    const permissions: Record<string, unknown> = { ...before };
    if (change.defaultMode === null) delete permissions.defaultMode;
    else permissions.defaultMode = change.defaultMode;
    data.permissions = permissions;
  }
  const mode = await stat(file).then(
    (s) => s.mode & 0o777,
    () => 0o600,
  );
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.kladler.tmp`;
  await writeFile(tmp, `${JSON.stringify(data, null, 2)}\n`, { mode });
  await chmod(tmp, mode);
  await rename(tmp, file);
}

/** One change from the Settings window, checked where it enters main; null asks for Claude Code's own default. */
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
  return null;
}

async function readObject(file: string): Promise<Record<string, unknown>> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw err;
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (err) {
    throw new Error(`${file}: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error(`${file} is not an object`);
  return data as Record<string, unknown>;
}
