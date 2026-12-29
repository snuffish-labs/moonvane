// What you paste to add an MCP server (plan LD12): its address, its command or the `claude mcp add` line from its page.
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

/** The server that `text` names; null for no text. Throws with what is wrong with it. */
export function pastedServer(text: string): PastedServer | null {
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
