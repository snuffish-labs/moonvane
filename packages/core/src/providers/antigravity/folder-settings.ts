// Scans a project folder for Antigravity / Gemini project-level instructions, skills, hooks, and MCP servers so
// MoonVane's folder-trust card protects Antigravity sessions the same way it protects Claude Code sessions (plan MP5).

import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import type { FolderSettings } from "../../protocol.js";
import { KIT_DIR, kitFiles } from "../../surfaces/kit.js";

const PROJECT_FILES = ["GEMINI.md", ".gemini/GEMINI.md", ".gemini/settings.json", ".gemini/mcp.json", ".agents"];

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function foldersAbove(dir: string): string[] {
  const up = dirname(dir);
  return up === dir ? [] : [up, ...foldersAbove(up)];
}

function discoverFiles(cwd: string): string[] {
  const realCwd = existsSync(cwd) ? realpathSync(cwd) : cwd;
  const home = existsSync(homedir()) ? realpathSync(homedir()) : null;
  const above = foldersAbove(realCwd);
  const root = [realCwd, ...above].find((dir) => existsSync(join(dir, ".git")));
  const dirs = root ? [realCwd, ...above.slice(0, above.indexOf(root) + 1)] : [realCwd];

  const found: string[] = [];
  for (const dir of dirs) {
    if (dir === home) continue;
    for (const rel of PROJECT_FILES) {
      const full = join(dir, rel);
      if (existsSync(full)) found.push(relative(realCwd, full).split(sep).join("/"));
    }
  }
  const kit = kitFiles(realCwd);
  if (kit.names.length > 0 || kit.error !== null) found.push(KIT_DIR);
  return [...new Set(found)];
}

function describeMcpServer(value: unknown): string {
  if (!isObj(value)) return "";
  if (typeof value.command === "string") {
    const args = Array.isArray(value.args) ? value.args.filter((a): a is string => typeof a === "string") : [];
    return [value.command, ...args].join(" ");
  }
  if (typeof value.url === "string") return value.url;
  return "";
}

function collectMcpServers(raw: unknown, out: FolderSettings["mcpServers"]): void {
  if (!isObj(raw)) return;
  for (const [name, cfg] of Object.entries(raw)) {
    out.push({ name, run: describeMcpServer(cfg) });
  }
}

function collectHookEntries(event: string, entries: unknown, out: FolderSettings["hooks"]): void {
  if (!Array.isArray(entries)) return;
  for (const entry of entries) {
    if (!isObj(entry)) continue;
    const matcher = typeof entry.matcher === "string" ? entry.matcher : null;
    const list = Array.isArray(entry.hooks) ? entry.hooks : [entry];
    for (const h of list) {
      if (isObj(h) && typeof h.command === "string") out.push({ event, matcher, command: h.command });
    }
  }
}

function collectHooks(raw: unknown, out: FolderSettings["hooks"]): void {
  if (!isObj(raw)) return;
  for (const [event, entries] of Object.entries(raw)) {
    collectHookEntries(event, entries, out);
  }
}

function parseJsonConfig(
  cwd: string,
  rel: string,
  hooks: FolderSettings["hooks"],
  mcpServers: FolderSettings["mcpServers"],
  unreadable: string[],
): void {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(join(cwd, rel), "utf8"));
  } catch (err) {
    unreadable.push(`${rel}: ${err instanceof Error ? err.message : String(err)}`);
    return;
  }
  if (!isObj(parsed)) return;
  collectMcpServers(parsed.mcpServers, mcpServers);
  collectHooks(parsed.hooks, hooks);
}

/** Reads project-level Antigravity / Gemini files, hooks, and MCP servers in `cwd` for the folder-trust card. */
export function antigravityFolderSettings(cwd: string): FolderSettings {
  const files = discoverFiles(cwd);
  const hooks: FolderSettings["hooks"] = [];
  const mcpServers: FolderSettings["mcpServers"] = [];
  const unreadable: string[] = [];

  for (const rel of files) {
    if (rel.endsWith(".gemini/settings.json") || rel.endsWith(".gemini/mcp.json")) {
      parseJsonConfig(cwd, rel, hooks, mcpServers, unreadable);
    }
  }
  return { files, hooks, mcpServers, unreadable };
}

function hashPath(hash: ReturnType<typeof createHash>, root: string, rel: string): void {
  const full = join(root, rel);
  hash.update(`path:${rel}\0`);
  const st = statSync(full, { throwIfNoEntry: false });
  if (!st) return;
  if (st.isFile()) {
    hash.update(readFileSync(full));
    hash.update("\0");
    return;
  }
  if (st.isDirectory()) {
    const entries = readdirSync(full).sort();
    for (const name of entries) hashPath(hash, root, `${rel}/${name}`);
  }
}

function fingerprintForFiles(cwd: string, files: readonly string[]): string {
  const hash = createHash("sha256");
  hash.update("antigravity-v1\0");
  for (const rel of [...files].sort()) {
    // `.moonvane/surfaces` is hashed by presence only (like Claude's `trustFingerprint`), so editing or adding templates
    // in a trusted project shelf never invalidates remembered folder trust.
    if (rel === KIT_DIR) {
      hash.update(`path:${rel}\0`);
      continue;
    }
    try {
      hashPath(hash, cwd, rel);
    } catch (err) {
      hash.update(`err:${rel}:${err instanceof Error ? err.message : String(err)}\0`);
    }
  }
  return hash.digest("hex");
}

/** Deterministic SHA-256 fingerprint of a folder's Antigravity / Gemini project settings. */
export function antigravityTrustFingerprint(cwd: string): string {
  return fingerprintForFiles(cwd, discoverFiles(cwd));
}

/**
 * Antigravity fingerprints of `cwd`, which has no kit yet: as it is now, and as it will be once `.moonvane/surfaces`
 * exists, so saving a folder's first template preserves remembered Antigravity trust (decision 2933).
 */
export function antigravityFingerprintsBeforeKit(cwd: string): { now: string; withKit: string } {
  const files = discoverFiles(cwd).filter((rel) => rel !== KIT_DIR);
  return {
    now: fingerprintForFiles(cwd, files),
    withKit: fingerprintForFiles(cwd, [...files, KIT_DIR]),
  };
}
