// What you paste to add an MCP server (plan LD12): its address, its command, or the `claude mcp add` line or JSON block
// from its page.
// The window reads it to say what it would add, and main reads the same text again before it adds anything.

/** Where a server holds: in every folder, for you in one folder, or in that folder's .mcp.json for everyone. */
export const SERVER_SCOPES = ["user", "local", "project"] as const;
export type ServerScope = (typeof SERVER_SCOPES)[number];

/** A server as Claude Code's files have it. */
export type ServerConfig =
  | { type: "http" | "sse"; url: string; headers?: Record<string, string> }
  | { type: "stdio"; command: string; args: string[]; env?: Record<string, string> };

export type PastedServer = { name: string; config: ServerConfig; scope?: ServerScope };

const isAddress = (word: string) => /^https?:\/\//i.test(word);

// A part of a word: what is in quotes, a character after a backslash, or plain text.
const PART = /'([^']*)'|"((?:\\[\s\S]|[^"\\])*)"|\\([\s\S])|([^\s'"\\;|&<>`]+)/y;

/** The words of a command line, as a shell splits them. Throws on what only a shell can do. */
function wordsOf(line: string): string[] {
  const words: string[] = [];
  // Whether the next part belongs to the last word.
  let goesOn = false;
  let at = 0;
  while (at < line.length) {
    // A one-line field makes a space of the newline after a \, so a \ by itself is a line that goes on.
    const space = /^(?:\s|\\\n)(?:\s|\\\s)*/.exec(line.slice(at));
    if (space) {
      at += space[0].length;
      goesOn = false;
      continue;
    }
    PART.lastIndex = at;
    const part = PART.exec(line);
    const next = line[at] ?? "";
    if (!part) {
      if (/['"]/.test(next)) throw new Error(`A ${next} has no end.`);
      throw new Error(`Paste one command. A line with ${next} in it needs a terminal.`);
    }
    const [whole, single, double, escaped, plain] = part;
    const text = single ?? double?.replace(/\\(["\\$`])/g, "$1") ?? escaped ?? plain ?? "";
    words.push(goesOn ? `${words.pop() ?? ""}${text}` : text);
    goesOn = true;
    at += whole.length;
  }
  return words;
}

/** Claude Code takes letters, digits, - and _ in a name. */
const asName = (text: string) => text.replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "") || "server";

function nameOfAddress(url: string): string {
  const { hostname } = new URL(url);
  const [first = "", ...rest] = hostname.split(".");
  return asName(
    /^(mcp|api|www)$/.test(first) && rest.length > 1 ? (rest[0] ?? "") : /^\d+$/.test(first) ? hostname : first,
  );
}

/** `@playwright/mcp@latest` is playwright, and `postgres-mcp` is postgres. */
function nameOfCommand(command: string, args: readonly string[]): string {
  const main = args.find((a) => !a.startsWith("-") && !/^(dlx|run|exec|tool)$/.test(a)) ?? command;
  const [, owner, whole = ""] = /^(?:@([^/]+)\/)?(.*)$/.exec(main) ?? [];
  const file = (whole.split(/[\\/]/).at(-1) ?? "").replace(/@[^@]*$/, "").replace(/\.\w+$/, "");
  const plain = file.replace(/^(mcp-server|server|mcp)(-|$)/, "").replace(/(^|-)mcp(-server)?$/, "");
  return asName(plain || owner || file);
}

const PAIRS = { env: /^([^=\s]+)=(.*)$/s, header: /^([^:\s]+):\s*(.*)$/s };

/** The option's short name in Claude Code's own words. */
const OPTIONS: Record<string, string> = { "-s": "--scope", "-t": "--transport", "-e": "--env", "-H": "--header" };

type Options = {
  env: Record<string, string>;
  headers: Record<string, string>;
  transport?: string | undefined;
  scope?: ServerScope | undefined;
};

/** Takes the pairs at the start of `rest` into `into`: --env and --header take as many as follow. */
function takePairs(rest: string[], pair: RegExp, into: Record<string, string>): void {
  for (let found = pair.exec(rest[0] ?? ""); found; found = pair.exec(rest[0] ?? "")) {
    into[found[1] ?? ""] = found[2] ?? "";
    rest.shift();
  }
}

/** Takes the option `word`, and what belongs to it, from `rest` into `options`. */
function takeOption(word: string, rest: string[], options: Options): void {
  const [, given = word, joined] = /^(--[^=]+)=(.*)$/s.exec(word) ?? [];
  const option = OPTIONS[given] ?? given;
  if (joined !== undefined) rest.unshift(joined);
  if (option === "--env") takePairs(rest, PAIRS.env, options.env);
  else if (option === "--header") takePairs(rest, PAIRS.header, options.headers);
  else if (option === "--transport") options.transport = rest.shift();
  else if (option === "--scope") {
    const said = rest.shift();
    options.scope = SERVER_SCOPES.find((s) => s === said);
    if (!options.scope) throw new Error(`--scope is user, local or project, not ${said}.`);
  } else throw new Error(`MoonVane can't add one with ${option}. Run that line in a terminal.`);
}

/** Reads the words after `claude mcp add`. */
function fromLine(words: readonly string[]): PastedServer {
  const rest = [...words];
  const plain: string[] = [];
  const options: Options = { env: {}, headers: {} };
  // What follows a command is the command's own, with or without a --.
  while (rest.length > 0 && (plain.length < 2 || isAddress(plain[1] ?? ""))) {
    const word = rest.shift() ?? "";
    if (word === "--") break;
    if (word.startsWith("-")) takeOption(word, rest, options);
    else plain.push(word);
  }
  const [name, target, ...args] = [...plain, ...rest];
  if (!name || !target) throw new Error("That line names no server. It needs a name, and an address or a command.");
  if (!/^\w[\w-]*$/.test(name)) throw new Error(`${name} can't be a name. It takes letters, digits, - and _.`);
  const config = configOf(target, args, options.env, options.headers, options.transport);
  return { name, config, ...(options.scope && { scope: options.scope }) };
}

function configOf(
  target: string,
  args: string[],
  env: Record<string, string>,
  headers: Record<string, string>,
  transport?: string,
): ServerConfig {
  if (!isAddress(target)) return { type: "stdio", command: target, args, ...(Object.keys(env).length > 0 && { env }) };
  if (!URL.canParse(target)) throw new Error(`${target} isn't an address.`);
  const type = transport === "sse" || (!transport && /\/sse\/?$/.test(target)) ? "sse" : "http";
  return { type, url: target, ...(Object.keys(headers).length > 0 && { headers }) };
}

const isObject = (read: unknown): read is Record<string, unknown> =>
  typeof read === "object" && read !== null && !Array.isArray(read);

const isText = (read: unknown): read is string => typeof read === "string";

/** A block's `env` or `headers`. */
function textsOf(read: unknown, what: string): Record<string, string> {
  if (read === undefined) return {};
  if (isObject(read) && Object.values(read).every(isText)) return read as Record<string, string>;
  throw new Error(`The ${what} in that block has something that isn't text.`);
}

/** The names a page gives each kind of server. */
const TYPES: Record<string, "http" | "sse"> = { http: "http", "streamable-http": "http", sse: "sse" };

/** Reads one server of a block. What MoonVane doesn't know could run something, so it says so and adds nothing. */
function fromConfig(read: Record<string, unknown>): ServerConfig {
  const { type, command, args = [], env, url, headers, ...others } = read;
  const [other] = Object.keys(others);
  if (other) throw new Error(`MoonVane can't add one with "${other}". Take it out, or add it in a terminal.`);
  if (isText(command) && command !== "" && url === undefined && (type === undefined || type === "stdio")) {
    if (!Array.isArray(args) || !args.every(isText)) throw new Error("The args in that block aren't a list of texts.");
    const its = textsOf(env, "env");
    return { type: "stdio", command, args, ...(Object.keys(its).length > 0 && { env: its }) };
  }
  if (!isText(url) || !isAddress(url) || command !== undefined) {
    throw new Error("That block names no server. It needs a command or an address.");
  }
  if (type !== undefined && !TYPES[String(type)]) throw new Error(`MoonVane can't add one of type ${String(type)}.`);
  return configOf(url, [], {}, textsOf(headers, "headers"), TYPES[String(type)]);
}

/** Reads the JSON block of a server's page: `{"mcpServers": {"name": {…}}}`, or only a part of it. */
function fromBlock(text: string): PastedServer {
  let read: unknown;
  try {
    // A page can show only the server's own lines, without the { } around them.
    read = JSON.parse(text.startsWith("{") ? text : `{${text.replace(/,$/, "")}}`);
  } catch {
    throw new Error("That JSON can't be read. Paste the whole block, from its first { to its last }.");
  }
  const all = isObject(read) ? (read.mcpServers ?? read.servers ?? read) : null;
  if (!isObject(all)) throw new Error("That block names no server.");
  if (isText(all.command) || isText(all.url)) {
    const config = fromConfig(all);
    return {
      name: config.type === "stdio" ? nameOfCommand(config.command, config.args) : nameOfAddress(config.url),
      config,
    };
  }
  const [first, ...others] = Object.entries(all);
  if (!first || !isObject(first[1])) throw new Error("That block names no server.");
  if (others.length > 0) throw new Error(`That block has ${others.length + 1} servers. Paste one at a time.`);
  return { name: asName(first[0]), config: fromConfig(first[1]) };
}

/** The server that `text` names; null for no text. Throws with what is wrong with it. */
export function pastedServer(text: string): PastedServer | null {
  if (/^(\{|"[^"]*"\s*:)/.test(text.trim())) return fromBlock(text.trim());
  const words = wordsOf(text.trim().replace(/^[$>]\s+/, ""));
  const [first, ...rest] = words;
  if (first === undefined) return null;
  if (first === "claude") {
    if (rest[0] !== "mcp" || rest[1] !== "add") throw new Error("MoonVane reads only claude mcp add here.");
    return fromLine(rest.slice(2));
  }
  if (isAddress(first)) {
    if (rest.length > 0) throw new Error("Paste the address alone.");
    const config = configOf(first, [], {}, {});
    return { name: nameOfAddress(first), config };
  }
  const env: Record<string, string> = {};
  const from = words.findIndex((w) => !PAIRS.env.test(w));
  for (const word of from < 0 ? words : words.slice(0, from)) {
    const [, key = "", value = ""] = PAIRS.env.exec(word) ?? [];
    env[key] = value;
  }
  const [command, ...args] = from < 0 ? [] : words.slice(from);
  if (!command) throw new Error("There is no command after the variables.");
  return { name: nameOfCommand(command, args), config: configOf(command, args, env, {}) };
}
