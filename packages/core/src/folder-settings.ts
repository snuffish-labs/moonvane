// What a folder's own Claude Code settings would load if the user trusts it (plan step 5): the hooks with their
// commands, the MCP servers and the instruction files. The trust card shows this, so "Trust" is an informed yes.

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import type { FolderSettings } from "./protocol.js";

/** Files and folders Claude Code loads from a project's own folder when its project settings are trusted. */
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
  ".claude/rules",
];
const SETTINGS_FILES = [".claude/settings.json", ".claude/settings.local.json"];
/** Those it takes from the folders above only up to the repository's own; the rest it takes from every one. */
const REPO_FILES = [".claude/skills", ".claude/agents", ".claude/commands"];

/**
 * The project files that load for a session in `cwd`, relative to it: its own, then those of the folders above, as
 * Claude Code 2.1.353 was seen to load them. A parent's settings files, with their hooks, don't load.
 */
function projectFiles(cwd: string): string[] {
  const files = PROJECT_FILES.filter((f) => existsSync(join(cwd, f)));
  let inRepo = !existsSync(join(cwd, ".git"));
  for (let dir = cwd; dirname(dir) !== dir; ) {
    dir = dirname(dir);
    for (const file of PROJECT_FILES) {
      if (SETTINGS_FILES.includes(file) || (REPO_FILES.includes(file) && !inRepo)) continue;
      // The home folder's `.claude` holds the user's own settings, which load without trust.
      if (dir === homedir() && file.startsWith(".claude/")) continue;
      if (existsSync(join(dir, file))) files.push(relative(cwd, join(dir, file)));
    }
    if (existsSync(join(dir, ".git"))) inRepo = false;
  }
  return files;
}

const isMcpFile = (file: string): boolean => basename(file) === ".mcp.json";

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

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
  const files = projectFiles(cwd);
  const unreadable: string[] = [];
  const read = (file: string): unknown => {
    if (!files.includes(file)) return undefined;
    const r = readJson(cwd, file);
    if ("error" in r) unreadable.push(r.error);
    return "value" in r ? r.value : undefined;
  };
  const hooks = SETTINGS_FILES.flatMap((f) => hooksOf(read(f)));
  const mcpServers = files.filter(isMcpFile).flatMap((f) => mcpServersOf(read(f)));
  return { files, hooks, mcpServers, unreadable };
}

/**
 * What a remembered "trust this folder" holds to (plan M2, S3): which project files exist and the exact bytes of the
 * ones that run or allow things (settings with hooks and permissions, MCP servers). Any change there asks again;
 * editing CLAUDE.md does not.
 */
export function trustFingerprint(cwd: string): string {
  const hash = createHash("sha256");
  for (const file of projectFiles(cwd)) {
    hash.update(`${file}\0`);
    if (SETTINGS_FILES.includes(file) || isMcpFile(file)) hash.update(readFileSync(join(cwd, file))).update("\0");
  }
  return hash.digest("hex");
}
