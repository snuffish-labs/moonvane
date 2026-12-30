// The plugins Claude Code has, and those its marketplaces offer (plan LD12). `claude plugin` lists and changes them, so
// a plugin added here is in a terminal too. The marketplaces have thousands, so main searches them for the window.

import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { isObject } from "@moonvane/core/json-file";
import type { FoundPlugin, KeptPlugin, KeptPlugins } from "../../shared/ipc.js";
import { isMarketplace } from "../../shared/marketplace.js";
import { type RunClaude, readClaudeFile } from "./run-claude.js";

/** How many a search shows. */
const FOUND = 6;

const rowsOf = (read: unknown): Record<string, unknown>[] => (Array.isArray(read) ? read.filter(isObject) : []);

async function filesIn(folder: string, is: (name: string) => boolean): Promise<number> {
  return existsSync(folder) ? (await readdir(folder)).filter(is).length : 0;
}

const sizeOf = (record: unknown) => (isObject(record) ? Object.keys(record).length : 0);

/** What a plugin's folder has, in words. What it keeps in places of its own isn't counted. */
async function partsOf(folder: string): Promise<string[]> {
  const isPage = (name: string) => name.endsWith(".md");
  const [commands, skills, agents, manifest, mcp] = await Promise.all([
    filesIn(join(folder, "commands"), isPage),
    filesIn(join(folder, "skills"), (name) => existsSync(join(folder, "skills", name, "SKILL.md"))),
    filesIn(join(folder, "agents"), isPage),
    readClaudeFile(join(folder, ".claude-plugin", "plugin.json")),
    readClaudeFile(join(folder, ".mcp.json")),
  ]);
  const counts: [number, string][] = [
    [commands, "command"],
    [skills, "skill"],
    [agents, "agent"],
    // Its .mcp.json has the servers under `mcpServers`, or by themselves.
    [sizeOf(mcp?.mcpServers ?? mcp) + sizeOf(manifest?.mcpServers), "MCP server"],
    [sizeOf(manifest?.lspServers), "language server"],
  ];
  return counts.filter(([n]) => n > 0).map(([n, what]) => `${n} ${what}${n === 1 ? "" : "s"}`);
}

export class ClaudePlugins {
  /** What the marketplaces offer, as the last list read them. */
  #offered: FoundPlugin[] = [];
  constructor(
    private run: RunClaude,
    private home = homedir(),
  ) {}

  async list(): Promise<KeptPlugins> {
    const [read, places] = await Promise.all([
      this.#ask(["plugin", "list", "--json", "--available"]),
      this.#ask(["plugin", "marketplace", "list", "--json"]),
    ]);
    const { installed, available } = isObject(read) ? read : {};
    const plugins = await Promise.all(
      // One of a folder that is gone, such as a worktree, holds nowhere, and Claude Code can't change it there.
      rowsOf(installed)
        // A note of Claude Code's, such as (suppressed), stands among them as if it were a plugin.
        .filter((p) => !String(p.id).startsWith("("))
        .filter((p) => typeof p.projectPath !== "string" || existsSync(p.projectPath))
        .map(
          async ({ id, scope, enabled, installPath, projectPath }): Promise<KeptPlugin> => ({
            id: String(id),
            scope: String(scope),
            folder: typeof projectPath === "string" ? projectPath : null,
            on: enabled === true,
            // A plugin with a broken file still has its row, to turn off or remove.
            has: typeof installPath === "string" ? await partsOf(installPath).catch(() => ["can't be read"]) : [],
          }),
        ),
    );
    const everywhere = new Set(plugins.filter((p) => p.folder === null).map((p) => p.id));
    this.#offered = rowsOf(available)
      .map(({ pluginId, description, installCount }) => ({
        id: String(pluginId),
        about: typeof description === "string" ? description : "",
        installs: typeof installCount === "number" ? installCount : null,
      }))
      .filter((p) => !everywhere.has(p.id))
      .sort((a, b) => (b.installs ?? 0) - (a.installs ?? 0));
    // Claude Code has a directory of its own that it offers from but doesn't list.
    const names = [...rowsOf(places).map((m) => m.name), ...rowsOf(available).map((p) => p.marketplaceName)];
    const marketplaces = [...new Set(names.filter((name) => typeof name === "string"))];
    return { plugins, marketplaces, available: this.#offered.length };
  }

  /** Those with every word in them; one with a word in its name comes before one that only tells of it. */
  find(asked: unknown): FoundPlugin[] {
    const words = typeof asked === "string" ? asked.toLowerCase().split(/\s+/).filter(Boolean) : [];
    if (words.length === 0) return [];
    const has = (text: string) => words.every((w) => text.toLowerCase().includes(w));
    const named = this.#offered.filter((p) => has(p.id));
    const told = this.#offered.filter((p) => !has(p.id) && has(`${p.id} ${p.about}`));
    return [...named, ...told].slice(0, FOUND);
  }

  async add(id: unknown): Promise<KeptPlugins> {
    const plugin = this.#offered.find((p) => p.id === id);
    if (!plugin) throw new Error(`No marketplace has ${String(id)}`);
    return this.#change(["plugin", "install", "--scope", "user", "--", plugin.id], null);
  }

  async turn(asked: unknown, on: unknown): Promise<KeptPlugins> {
    const { id, scope, folder } = await this.#kept(asked);
    return this.#change(["plugin", on === true ? "enable" : "disable", "--scope", scope, "--", id], folder);
  }

  /** What the plugin saved stays, so adding it again brings that back. */
  async remove(asked: unknown): Promise<KeptPlugins> {
    const { id, scope, folder } = await this.#kept(asked);
    return this.#change(["plugin", "uninstall", "--scope", scope, "--keep-data", "--", id], folder);
  }

  async addMarketplace(source: unknown): Promise<KeptPlugins> {
    if (typeof source !== "string" || !isMarketplace(source)) {
      throw new Error("A marketplace is an owner/repo on GitHub, an address, or a folder on this computer");
    }
    try {
      return await this.#change(["plugin", "marketplace", "add", "--", source], null);
    } catch (err) {
      // Claude Code tries more than one way in and gives all that git wrote, keys first and the reason last.
      if (/repository (\S+ )?not found|could not read Username/i.test(err instanceof Error ? err.message : "")) {
        throw new Error(`There is no repository at ${source}, or git can't sign in to it here.`);
      }
      throw err;
    }
  }

  /** The plugin the window means, only if Claude Code has it there: the window can't name another folder. */
  async #kept(asked: unknown): Promise<KeptPlugin> {
    const { id, scope, folder } = isObject(asked) ? asked : {};
    const { plugins } = await this.list();
    const plugin = plugins.find((p) => p.id === id && p.scope === scope && p.folder === folder);
    if (!plugin) throw new Error(`${String(id)} is no longer there`);
    return plugin;
  }

  async #ask(args: string[]): Promise<unknown> {
    return JSON.parse(await this.run(args, this.home));
  }

  async #change(args: string[], folder: string | null): Promise<KeptPlugins> {
    await this.run(args, folder ?? this.home);
    return this.list();
  }
}
