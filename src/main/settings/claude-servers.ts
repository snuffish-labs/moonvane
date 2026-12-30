// The MCP servers in Claude Code's own files (plan LD12). MoonVane reads the files and has Claude Code change them, so
// a server added here is in a terminal too. A server's keys stay in main: the window gets only what it runs.

import { constants, existsSync } from "node:fs";
import { access } from "node:fs/promises";
import { homedir } from "node:os";
import { delimiter, join } from "node:path";
import { isObject } from "@moonvane/core/json-file";
import type { KeptServer, KeptServers } from "../../shared/ipc.js";
import { pastedServer, SERVER_SCOPES } from "../../shared/pasted-server.js";
import { type RunClaude, readClaudeFile } from "./run-claude.js";

export interface ClaudeServersDeps {
  /** Your shell's PATH. */
  shellPath: () => Promise<string>;
  run: RunClaude;
  /** The folders Claude Code worked in, newest first. */
  folders: () => Promise<{ path: string; name: string }[]>;
  /** The folders of the sessions that are open, where their MCP menu adds one too. */
  open: () => string[];
  home?: string;
}

/** What a server runs or where it is, without the name, password and query of its address: those can be keys. */
function runsOf(config: unknown): string {
  if (!isObject(config)) return "";
  if (typeof config.url === "string") {
    if (!URL.canParse(config.url)) return config.url;
    const { origin, pathname } = new URL(config.url);
    return origin + pathname;
  }
  const args = Array.isArray(config.args) ? config.args : [];
  return [config.command, ...args].filter((w) => typeof w === "string").join(" ");
}

const serversIn = (read: unknown, scope: KeptServer["scope"], folder: string | null): KeptServer[] =>
  isObject(read) && isObject(read.mcpServers)
    ? Object.entries(read.mcpServers).map(([name, config]) => ({ name, scope, folder, runs: runsOf(config) }))
    : [];

/** Whether one of `path`'s folders has the program `command`. */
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

/** Whether a command, such as `npx`, is a program here. One with a folder in it can be relative to where it will run. */
async function isProgram(command: string, shellPath: () => Promise<string>): Promise<boolean> {
  if (/[\\/]/.test(command) || (await isOn(process.env.PATH ?? "", command))) return true;
  // Opened from the Dock, MoonVane has a short PATH. Where your shell's can't be read, nothing says that it isn't one.
  return shellPath().then(
    (path) => isOn(path, command),
    () => true,
  );
}

export class ClaudeServers {
  readonly #home: string;
  constructor(private deps: ClaudeServersDeps) {
    this.#home = deps.home ?? homedir();
  }

  async list(): Promise<KeptServers> {
    const [own, folders] = await Promise.all([
      readClaudeFile(join(process.env.CLAUDE_CONFIG_DIR || this.#home, ".claude.json")),
      this.deps.folders(),
    ]);
    const local = Object.entries(isObject(own?.projects) ? own.projects : {}).filter(([path]) => existsSync(path));
    const problems: string[] = [];
    const shared = await Promise.all(
      folders.map(({ path }) =>
        readClaudeFile(join(path, ".mcp.json")).then(
          (read) => serversIn(read, "project", path),
          (err: unknown) => {
            // One project's broken file doesn't hide the servers of the others.
            problems.push(err instanceof Error ? err.message : String(err));
            return [];
          },
        ),
      ),
    );
    const servers = [
      ...serversIn(own, "user", null),
      ...local.flatMap(([path, read]) => serversIn(read, "local", path)),
      ...shared.flat(),
    ];
    return { servers, problems, folder: folders[0] ?? null };
  }

  /** Adds the server that `text` names, read again here: the window says only what you pasted and where it holds. */
  async add(arg: unknown): Promise<KeptServers> {
    const { text, scope: asked, folder } = isObject(arg) ? arg : {};
    const scope = SERVER_SCOPES.find((s) => s === asked);
    if (typeof text !== "string" || !scope) throw new Error("A server is added from a text, somewhere it holds");
    const server = pastedServer(text);
    if (!server) throw new Error("Paste a server first.");
    const known = [...this.deps.open(), ...(await this.deps.folders()).map((f) => f.path)].find((f) => f === folder);
    if (scope !== "user" && !known) throw new Error(`${String(folder)} is not one of your projects`);
    // Any words read as a command, so this is what tells a sentence from one.
    if (server.config.type === "stdio" && !(await isProgram(server.config.command, this.deps.shellPath))) {
      throw new Error(`There is no program called ${server.config.command} on this computer.`);
    }
    // On stdin, as a key in it would show in the computer's list of processes.
    await this.deps.run(
      ["mcp", "add-json", "--scope", scope, "--", server.name, "-"],
      scope === "user" || !known ? this.#home : known,
      JSON.stringify(server.config),
    );
    return this.list();
  }

  async remove(arg: unknown): Promise<KeptServers> {
    const { name, scope, folder } = isObject(arg) ? arg : {};
    const { servers } = await this.list();
    const server = servers.find((s) => s.name === name && s.scope === scope && s.folder === folder);
    if (!server) throw new Error(`${String(name)} is no longer there`);
    await this.deps.run(["mcp", "remove", "--scope", server.scope, "--", server.name], server.folder ?? this.#home);
    return this.list();
  }
}
