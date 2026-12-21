// What a folder's own Claude Code settings would load if the user trusts it (plan step 5): the hooks with their
// commands, the MCP servers and the instruction files. The trust card shows this, so "Trust" is an informed yes.

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { FolderSettings } from "./protocol.js";
import { KIT_DIR, kitFiles } from "./surfaces/kit.js";

/** Files and folders Claude Code loads from a project when its project settings are trusted. */
const PROJECT_FILES = [
  ".claude/settings.json",
  ".claude/settings.local.json",
  ".mcp.json",
  "CLAUDE.md",
  "CLAUDE.local.md",
  ".claude/CLAUDE.md",
  ".claude/skills",
  ".claude/agents",
  ".claude/commands",
];
const SETTINGS_FILES = [".claude/settings.json", ".claude/settings.local.json"];

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The project files the folder has. Its surface kit is MoonVane's own, and goes into Claude's prompt as CLAUDE.md does. */
function presentFiles(cwd: string): string[] {
  const kit = kitFiles(cwd);
  const hasKit = kit.names.length > 0 || kit.error !== null;
  return [...PROJECT_FILES.filter((f) => existsSync(join(cwd, f))), ...(hasKit ? [KIT_DIR] : [])];
}

/** A JSON file of the folder, or the reason it can't be read: a file we can't read may still load in Claude Code. */
function readJson(cwd: string, file: string): { value: unknown } | { error: string } {
  try {
    return { value: JSON.parse(readFileSync(join(cwd, file), "utf8")) };
  } catch (err) {
    return { error: `${file}: ${err instanceof Error ? err.message : String(err)}` };
  }
}

/** `hooks: { Event: [{ matcher?, hooks: [{ type, command }] }] }` as one line per command. */
function hooksOf(settings: unknown): FolderSettings["hooks"] {
  if (!isObj(settings) || !isObj(settings.hooks)) return [];
  return Object.entries(settings.hooks).flatMap(([event, groups]) =>
    (Array.isArray(groups) ? groups : []).flatMap((group) => {
      const matcher = isObj(group) && typeof group.matcher === "string" && group.matcher ? group.matcher : null;
      const hooks = isObj(group) && Array.isArray(group.hooks) ? group.hooks : [];
      return hooks.map((h) => ({
        event,
        matcher,
        command: isObj(h) && typeof h.command === "string" ? h.command : `(${isObj(h) ? String(h.type) : "?"} hook)`,
      }));
    }),
  );
}

function mcpServersOf(mcp: unknown): FolderSettings["mcpServers"] {
  if (!isObj(mcp) || !isObj(mcp.mcpServers)) return [];
  return Object.entries(mcp.mcpServers).map(([name, s]) => {
    const command = isObj(s) && typeof s.command === "string" ? s.command : null;
    const args = isObj(s) && Array.isArray(s.args) ? s.args.filter((a) => typeof a === "string") : [];
    const url = isObj(s) && typeof s.url === "string" ? s.url : null;
    return { name, run: command ? [command, ...args].join(" ") : (url ?? "(no command)") };
  });
}

/** What trusting `cwd` would load. Empty `files`: the folder has no project settings, so there is nothing to ask. */
export function folderSettings(cwd: string): FolderSettings {
  const files = presentFiles(cwd);
  const kitError = kitFiles(cwd).error;
  const unreadable = kitError ? [kitError] : [];
  const read = (file: string): unknown => {
    if (!files.includes(file)) return undefined;
    const r = readJson(cwd, file);
    if ("error" in r) unreadable.push(r.error);
    return "value" in r ? r.value : undefined;
  };
  const hooks = SETTINGS_FILES.flatMap((f) => hooksOf(read(f)));
  const mcpServers = mcpServersOf(read(".mcp.json"));
  return { files, hooks, mcpServers, unreadable };
}

/**
 * What a remembered "trust this folder" holds to (plan M2, S3): which project files exist and the exact bytes of the
 * ones that run or allow things (settings with hooks and permissions, MCP servers). Any change there asks again;
 * editing CLAUDE.md or a surface template does not.
 */
export function trustFingerprint(cwd: string): string {
  const hash = createHash("sha256");
  for (const file of presentFiles(cwd)) {
    hash.update(`${file}\0`);
    if (SETTINGS_FILES.includes(file) || file === ".mcp.json") hash.update(readFileSync(join(cwd, file))).update("\0");
  }
  return hash.digest("hex");
}
