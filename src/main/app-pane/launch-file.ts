// The servers a folder's `.claude/launch.json` names, as Claude Desktop reads it: JSON with comments. It says which
// commands to run, so nothing here runs one.

import { isAbsolute, join, relative, resolve } from "node:path";
import { isObject } from "@moonvane/core/json-file";
import { isLocalHost } from "./local-host.js";

export const LAUNCH_FILE = join(".claude", "launch.json");

const DEFAULT_PORT = 3000;

/** A server the file names. `run` is null for one that you start yourself, which only has an address. */
export interface LaunchServer {
  name: string;
  /** Its address, without a path, such as `http://localhost:3000`. */
  origin: string;
  port: number;
  run: LaunchCommand | null;
}

export interface LaunchCommand {
  file: string;
  args: string[];
  /** The whole path of the folder it runs in. */
  cwd: string;
  env: Record<string, string>;
  /** Whether it may start on another port when its own is taken; undefined when the file doesn't say. */
  autoPort: boolean | undefined;
}

/** `text` without its comments and the commas before a closing bracket, which JSON doesn't allow. */
function plainJson(text: string): string {
  // A string comes first, so that `//` in an address stays.
  const withoutComments = text.replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, string) => string ?? "");
  return withoutComments.replace(/("(?:\\.|[^"\\])*")|,(?=\s*[\]}])/g, (_, string) => string ?? "");
}

const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

const isEnv = (value: unknown): value is Record<string, string> =>
  isObject(value) && Object.values(value).every((item) => typeof item === "string");

/** The value of `key`, or `otherwise` when it isn't there. Throws when it is something else than `is` takes. */
function field<T>(
  entry: Record<string, unknown>,
  key: string,
  is: (value: unknown) => value is T,
  what: string,
): T | undefined {
  const value = entry[key];
  if (value === undefined || is(value)) return value;
  throw new Error(`"${key}" has to be ${what}.`);
}

const isString = (value: unknown): value is string => typeof value === "string" && value !== "";
const isBoolean = (value: unknown): value is boolean => typeof value === "boolean";
const isPort = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value > 0 && value < 65_536;

/** The folder a server runs in: inside the project, since the file can come with a repository you cloned. */
function folderOf(entry: Record<string, unknown>, folder: string): string {
  const said = field(entry, "cwd", isString, "a folder") ?? ".";
  const cwd = resolve(folder, said.replaceAll("$" + "{workspaceFolder}", folder));
  const inside = relative(folder, cwd);
  if (inside === ".." || inside.startsWith("../") || isAbsolute(inside)) {
    throw new Error('"cwd" has to be a folder in the project.');
  }
  return cwd;
}

function commandOf(entry: Record<string, unknown>, folder: string): LaunchCommand | null {
  const program = field(entry, "program", isString, "a script's path");
  const executable = field(entry, "runtimeExecutable", isString, "a command");
  const file = executable ?? (program === undefined ? undefined : "node");
  if (file === undefined) return null;
  return {
    file,
    args: [
      ...(field(entry, "runtimeArgs", isStrings, "a list of texts") ?? []),
      ...(program === undefined ? [] : [program, ...(field(entry, "args", isStrings, "a list of texts") ?? [])]),
    ],
    cwd: folderOf(entry, folder),
    env: field(entry, "env", isEnv, "a map of texts") ?? {},
    autoPort: field(entry, "autoPort", isBoolean, "true or false"),
  };
}

const portOf = (url: URL) => Number(url.port) || (url.protocol === "https:" ? 443 : 80);

/** The server's own address. Throws for one that isn't on this computer, which the pane doesn't open. */
function originOf(said: string): URL {
  const url = URL.parse(said);
  if (!url || !/^https?:$/.test(url.protocol)) throw new Error('"url" has to be an http or https address.');
  if (!isLocalHost(url.hostname)) throw new Error('"url" has to be on this computer, such as http://localhost:3000.');
  if (`${url.origin}/` !== url.href) throw new Error(`"url" has to end after the port: ${url.origin}`);
  return url;
}

function serverOf(entry: unknown, folder: string): LaunchServer {
  if (!isObject(entry) || !isString(entry.name)) throw new Error('A server needs a "name".');
  try {
    const run = commandOf(entry, folder);
    const port = field(entry, "port", isPort, "a port number");
    const said = field(entry, "url", isString, "an address");
    if (said === undefined) {
      if (!run) throw new Error('It needs a "runtimeExecutable", a "program" or a "url".');
      const its = port ?? DEFAULT_PORT;
      return { name: entry.name, origin: `http://localhost:${its}`, port: its, run };
    }
    const url = originOf(said);
    if (port !== undefined && port !== portOf(url)) {
      throw new Error(`"url" and "port" name two ports, ${portOf(url)} and ${port}.`);
    }
    return { name: entry.name, origin: url.origin, port: portOf(url), run };
  } catch (err) {
    throw new Error(`${entry.name}: ${(err as Error).message}`);
  }
}

/** The servers in the text of `folder`'s launch file. Throws with what is wrong in it, in words for the user. */
export function launchServers(text: string, folder: string): LaunchServer[] {
  let file: unknown;
  try {
    file = JSON.parse(plainJson(text));
  } catch (err) {
    throw new Error(`${LAUNCH_FILE} is not JSON: ${(err as Error).message}`);
  }
  const entries = isObject(file) ? file.configurations : undefined;
  if (!Array.isArray(entries)) throw new Error(`${LAUNCH_FILE} has no "configurations".`);
  const servers = entries.map((entry) => serverOf(entry, folder));
  const twice = servers.find((server, i) => servers.findIndex((other) => other.name === server.name) !== i);
  if (twice) throw new Error(`${LAUNCH_FILE} names two servers "${twice.name}".`);
  return servers;
}
