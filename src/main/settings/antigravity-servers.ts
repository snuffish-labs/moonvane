// The MCP servers in Antigravity's own files (issue #3062): `~/.gemini/config/mcp_config.json` globally, and
// `.gemini/mcp.json` / `.gemini/settings.json` per folder. Secrets stay in main: the window gets only what each runs.

import { constants, existsSync } from "node:fs";
import { access, mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { isObject } from "@moonvane/core/json-file";
import type { KeptServer, KeptServers } from "../../shared/ipc.js";
import { pastedServer, SERVER_SCOPES, type ServerConfig } from "../../shared/pasted-server.js";
import { readClaudeFile } from "./run-claude.js";

export interface AntigravityServersDeps {
  /** Your shell's PATH. */
  shellPath: () => Promise<string>;
  /** The folders MoonVane knows about, newest first. */
  folders: () => Promise<{ path: string; name: string }[]>;
  /** The folders of the sessions that are open. */
  open: () => string[];
  home?: string;
}

/** What a server runs or where it is, without the name, password and query of its address: those can be keys. */
function runsOf(config: unknown): string {
  if (!isObject(config)) return "";
  const rawUrl =
    typeof config.url === "string" ? config.url : typeof config.serverUrl === "string" ? config.serverUrl : null;
  if (rawUrl !== null) {
    if (!URL.canParse(rawUrl)) return rawUrl;
    const { origin, pathname } = new URL(rawUrl);
    return origin + pathname;
  }
  const args = Array.isArray(config.args) ? config.args : [];
  return [config.command, ...args].filter((w) => typeof w === "string").join(" ");
}

const serversIn = (read: unknown, scope: KeptServer["scope"], folder: string | null): KeptServer[] =>
  isObject(read) && isObject(read.mcpServers)
    ? Object.entries(read.mcpServers).map(([name, config]) => ({ name, scope, folder, runs: runsOf(config) }))
    : [];

async function isOn(path: string, command: string): Promise<boolean> {
  const found = await Promise.all(
    path.split(delimiter).map((folder) =>
      access(join(folder, command), constants.X_OK).then(
        () => true,
        () => false,
      ),
    ),
  );
  return found.includes(true);
}

async function isProgram(command: string, shellPath: () => Promise<string>): Promise<boolean> {
  if (/[\\/]/.test(command) || (await isOn(process.env.PATH ?? "", command))) return true;
  return shellPath().then(
    (path) => isOn(path, command),
    () => true,
  );
}

function toAntigravityEntry(config: ServerConfig): Record<string, unknown> {
  if (config.type !== "stdio") {
    if (config.type === "sse") {
      throw new Error("Antigravity supports Streamable HTTP and stdio, not legacy SSE.");
    }
    return {
      url: config.url,
      ...(config.headers && Object.keys(config.headers).length > 0 ? { headers: config.headers } : {}),
    };
  }
  return {
    command: config.command,
    ...(config.args.length > 0 ? { args: config.args } : {}),
    ...(config.env && Object.keys(config.env).length > 0 ? { env: config.env } : {}),
  };
}

async function writeJson(file: string, data: Record<string, unknown>): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

export class AntigravityServers {
  readonly #home: string;
  constructor(private deps: AntigravityServersDeps) {
    this.#home = deps.home ?? homedir();
  }

  private globalFile(): string {
    return join(this.#home, ".gemini", "config", "mcp_config.json");
  }

  private projectFiles(folder: string): readonly string[] {
    return [join(folder, ".gemini", "mcp.json"), join(folder, ".gemini", "settings.json")];
  }

  private async listProject(path: string, problems: string[]): Promise<KeptServer[]> {
    const seenNames = new Set<string>();
    const found: KeptServer[] = [];
    for (const file of this.projectFiles(path)) {
      try {
        const read = await readClaudeFile(file);
        for (const s of serversIn(read, "project", path)) {
          if (seenNames.has(s.name)) continue;
          seenNames.add(s.name);
          found.push(s);
        }
      } catch (err: unknown) {
        problems.push(err instanceof Error ? err.message : String(err));
      }
    }
    return found;
  }

  private async resolveTargetFolder(scope: "user" | "project", folder: unknown): Promise<string | null> {
    if (scope === "user") return null;
    const known = [...this.deps.open(), ...(await this.deps.folders()).map((f) => f.path)].find((f) => f === folder);
    if (!known) throw new Error(`${String(folder)} is not one of your projects`);
    return known;
  }

  async list(): Promise<KeptServers> {
    const [own, knownFolders] = await Promise.all([readClaudeFile(this.globalFile()), this.deps.folders()]);
    const allPaths = [...new Set([...knownFolders.map((f) => f.path), ...this.deps.open()])].filter((p) =>
      existsSync(p),
    );
    const problems: string[] = [];
    const shared = await Promise.all(allPaths.map((path) => this.listProject(path, problems)));
    const servers = [...serversIn(own, "user", null), ...shared.flat()];
    return { servers, problems, folder: knownFolders[0] ?? null };
  }

  async add(arg: unknown): Promise<KeptServers> {
    const { text, scope: asked, folder } = isObject(arg) ? arg : {};
    const scope = SERVER_SCOPES.find((s) => s === asked);
    if (typeof text !== "string" || !scope) throw new Error("A server is added from a text, somewhere it holds");
    if (scope === "local") {
      throw new Error("Antigravity saves servers in every folder or in a folder's .gemini/mcp.json.");
    }
    const server = pastedServer(text);
    if (!server) throw new Error("Paste a server first.");
    const targetFolder = await this.resolveTargetFolder(scope, folder);
    if (server.config.type === "stdio" && !(await isProgram(server.config.command, this.deps.shellPath))) {
      throw new Error(`There is no program called ${server.config.command} on this computer.`);
    }
    const entry = toAntigravityEntry(server.config);
    const file = targetFolder === null ? this.globalFile() : join(targetFolder, ".gemini", "mcp.json");
    const existing = (await readClaudeFile(file)) ?? {};
    const current = isObject(existing.mcpServers) ? { ...existing.mcpServers } : {};
    if (Object.hasOwn(current, server.name)) {
      throw new Error(
        `MCP server ${server.name} already exists in ${scope === "user" ? "Antigravity" : ".gemini/mcp.json"}.`,
      );
    }
    current[server.name] = entry;
    await writeJson(file, { ...existing, mcpServers: current });
    return this.list();
  }

  async remove(arg: unknown): Promise<KeptServers> {
    const { name, scope, folder } = isObject(arg) ? arg : {};
    if (typeof name !== "string") throw new Error(`${String(name)} is no longer there`);
    const candidates =
      scope === "user" && folder === null
        ? [this.globalFile()]
        : scope === "project" && typeof folder === "string"
          ? this.projectFiles(folder)
          : [];
    for (const file of candidates) {
      const existing = await readClaudeFile(file);
      if (!existing || !isObject(existing.mcpServers) || !Object.hasOwn(existing.mcpServers, name)) continue;
      const next = { ...existing.mcpServers };
      delete next[name];
      await writeJson(file, { ...existing, mcpServers: next });
      return this.list();
    }
    throw new Error(`${name} is no longer there`);
  }
}
