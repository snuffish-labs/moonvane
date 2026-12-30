// Whether a tool call pushes, merges, or sends something to Azure DevOps or GitHub (decision 0090), and the hooks that put
// up a card for it in a session a coordinator or a schedule started, whatever its permission mode. A command that is plainly something
// else goes on; one that can't be read plainly and names a push, `gh`, `az` or a write to one of their hosts counts as
// sending. What a script does that a command starts can't be seen here.

import type {
  HookCallback,
  HookCallbackMatcher,
  HookInput,
  HookJSONOutput,
  Options,
  PreToolUseHookInput,
} from "@anthropic-ai/claude-agent-sdk";
import { OPEN_OTHER_APP_TOOL } from "../protocol.js";
import { type CardBroker, OPENS_REASON, SENDS_REASON } from "./cards.js";
import { commandsIn, type ShellCommand, UNKNOWN } from "./shell-commands.js";

/** Git's own commands that send nothing. An alias can't replace one, so any other name may be an alias that pushes. */
const GIT_LOCAL = new Set(
  `add am annotate apply archive bisect blame branch bundle cat-file check-attr check-ignore check-ref-format checkout
  cherry cherry-pick clean clone commit commit-graph commit-tree config count-objects describe diff diff-files diff-index diff-tree
  difftool fetch for-each-ref format-patch fsck gc grep hash-object help init log ls-files ls-remote ls-tree
  maintenance merge merge-base merge-file merge-tree mergetool mv name-rev notes prune pull range-diff read-tree rebase reflog
  remote repack replace rerere reset restore rev-list rev-parse revert rm shortlog show show-branch show-ref
  sparse-checkout stash status submodule switch symbolic-ref tag update-index update-ref var verify-commit version
  whatchanged worktree write-tree`.split(/\s+/),
);
/** Those that run a command they are given, or keep one for later. */
const GIT_RUNS = new Set(["bisect", "config", "difftool", "mergetool", "rebase", "submodule"]);
/** Git's own options that take the next word. */
const GIT_VALUES = new Set(["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--config-env", "--attr-source"]);

/** Programs that send nothing and never run what they are given. */
const HARMLESS = new Set(
  `[ [[ : basename break case cat cd chmod cmp continue cp cut date diff dirname done du echo egrep esac exit export
  false fgrep fi file for grep head jq local ls mkdir mv printf pwd read readlink realpath return rg rm rmdir set
  shift sleep sort stat tail test touch tr true type uniq unset wait wc which }`.split(/\s+/),
);
/** Programs that run the command after them. */
const WRAPPERS = new Set(["command", "env", "exec", "nice", "nohup", "sudo", "time", "timeout", "xargs"]);
/** Programs that run a script file, or the text they are given or read. */
const SHELL = /^((ba|da|fi|k|z)?sh|source|eval)$/;
const INTERPRETER = /^(python[\d.]*|node|perl|ruby)$/;

const GH_READS = new Set([
  "checkout",
  "checks",
  "diff",
  "download",
  "field-list",
  "item-list",
  "list",
  "status",
  "view",
  "watch",
]);
const GH_PLAIN = new Set(["browse", "completion", "help", "search", "status", "version", "--help", "--version"]);
const AZ_READS = /^(checkout|list|list-[a-z-]+|query|show|version)$/;

const HOSTS = /github\.com|ghcr\.io|dev\.azure\.com|visualstudio\.com/i;
const ELSEWHERE = new RegExp(
  String.raw`^(https?://[\w.-]+|localhost|127\.0\.0\.1|\[::1\])(:(\d+|${UNKNOWN}(\$\w+)?))?([/?#]|$)`,
  "i",
);
const WRITES = /\b(delete|merge|patch|post|publish|push|put|upload)\b|\b(body|data|json)\s*[=:]/i;
const CURL_WRITES = /^(-[A-Za-z\d#]*[dFKT]|--(config|data|form|json|upload)[\w-]*)/;
const WGET_WRITES = /^--(body|post)/;
/** Options of theirs whose value is the next word; after any other, that may be the address. */
const FETCH_VALUES =
  /^(-[A-Za-z\d#]*[AbcdDeEFHmouwxX]|--(body|ca|cert|connect-timeout|cookie|data|dump-header|form|header|json|key|max-time|method|output|post|proxy|referer|request|retry|user|write-out)[\w-]*)$/;
/** Options that say where it goes, or hide it. */
const FETCH_ADDRESS = /^(--(config|connect-to|resolve|url)|-[A-Za-z\d#]*K)/;
const METHOD = /^(?:-[A-Za-z\d#]*X|--(?:method|request))(?:=?(.+))?$/;

const NAMES_GIT = /(^|[^\w.])git(\.exe)?(?=["'`,\s)\]]|$)/i;
const NAMES_PUSH = /(^|[^\w.-])(push|send-pack)(?![\w.-])/i;
const NAMES_GIT_PUSH = /(^|[^\w.-])git-push(?=["'`\s]|$)/i;
const NAMES_GIT_LIBRARY = /\b(import|from|require)\b.*\bgit\b/;
const NAMES_CLI =
  /(^|[\s;|&('"`=,[]|[/\\]bin[/\\])(gh|az)(\.exe)?(?=["'`\s,;|&)\]]|$)|[/\\](gh|az)(\.exe)?["'`]?\s+[\w-]/i;
const NAMES_FETCH = /\b(curl|wget)(\.exe)?\b/i;

/** Whether a text that can't be read as a command names something that sends. */
const names = (text: string): boolean =>
  (NAMES_GIT.test(text) && NAMES_PUSH.test(text)) ||
  NAMES_GIT_PUSH.test(text) ||
  (NAMES_GIT_LIBRARY.test(text) && text.includes(".push(")) ||
  NAMES_CLI.test(text) ||
  (HOSTS.test(text) &&
    (WRITES.test(text) || (NAMES_FETCH.test(text) && text.split(/["'`\s]+/).some((word) => CURL_WRITES.test(word)))));

/** A program's name without its folder, in small letters, as a Mac finds it in any. */
const programOf = (word: string): string => (/[^/]*$/.exec(word)?.[0] ?? "").toLowerCase().replace(/\.exe$/, "");

function gitSends(args: string[], text: string): boolean {
  let at = 0;
  for (let flag = args[at]; flag?.startsWith("-"); flag = args[at]) {
    const value = args[at + 1] ?? "";
    // A setting can hold a command, such as the pager.
    if (flag === "-c" && names(value)) return true;
    at += GIT_VALUES.has(flag) ? 2 : 1;
  }
  const command = args[at];
  if (command === undefined) return false;
  return !GIT_LOCAL.has(command) || (GIT_RUNS.has(command) && names(text));
}

/** Asks for help and does nothing: the first option, since a later one may be another's value. */
const asksHelp = (args: string[]): boolean => args.find((arg) => arg.startsWith("-")) === "--help";

function ghSends(args: string[], grows: boolean): boolean {
  // Which repository it is about can stand before the rest.
  if (args[0] === "-R" || args[0] === "--repo")
    return grows || args.length < 3 || args[1]?.includes(UNKNOWN) === true || ghSends(args.slice(2), grows);
  const [group = "help", verb = ""] = args;
  if (GH_PLAIN.has(group) || asksHelp(args)) return false;
  if (group === "api") return ghApiSends(args, grows);
  if (verb === "clone") return group !== "repo" && group !== "gist";
  return group.startsWith("-") || group.includes(UNKNOWN) || !GH_READS.has(verb);
}

/** Whether the methods a request is told to use only read; null when it is told none. */
function readsOnly(args: string[]): boolean | null {
  const methods = args.flatMap((arg, i) => {
    const told = METHOD.exec(arg);
    return told ? [told[1] ?? args[i + 1] ?? ""] : [];
  });
  return methods.length > 0 ? methods.every((method) => /^(get|head)$/i.test(method)) : null;
}

/** Options of `gh api` that change only what is printed or how it is asked, and those of them that take a value. */
const GRAPHQL_FLAGS = new Set(["-i", "--include", "--paginate", "--silent", "--slurp", "--verbose"]);
const GRAPHQL_VALUES = new Set(["-q", "--jq", "-t", "--template", "-H", "--header", "--cache"]);
const FIELDS = new Set(["-f", "--raw-field", "-F", "--field"]);

/** The options of `gh api graphql`, each with its value; null when one isn't known here. */
function graphqlOptions(args: string[]): { name: string; value: string }[] | null {
  const options = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i] ?? "";
    if (GRAPHQL_FLAGS.has(arg)) continue;
    const [, long, joined] = /^(--[\w-]+)=([\s\S]*)$/.exec(arg) ?? [];
    const name = long ?? arg;
    if (long === undefined) i += 1;
    const value = joined ?? args[i];
    if (value === undefined || !(GRAPHQL_VALUES.has(name) || FIELDS.has(name))) return null;
    options.push({ name, value });
  }
  return options;
}

/** Whether a field of a request says no more than a query that only asks. */
function fieldAsks(field: string): boolean {
  const [, name, given = ""] = /^([\w[\]]+)=([\s\S]*)$/.exec(field) ?? [];
  if (name !== "query") return name !== undefined && !name.startsWith("query[");
  // A word in a text of the query counts too: that only asks you once more than needed.
  return !given.startsWith("@") && !given.includes(UNKNOWN) && !/\b(mutation|subscription)\b/i.test(given);
}

/**
 * Whether `gh api graphql` only asks: each query stands whole in the command, and none names a mutation. That it posts
 * says nothing, since GraphQL always does. A query from a file or a variable, or an option not known here, isn't read.
 */
function graphqlReads(args: string[], grows: boolean): boolean {
  // The shell could then add a query of its own.
  if (grows || args[1] !== "graphql") return false;
  const fields = graphqlOptions(args.slice(2))?.filter(({ name }) => FIELDS.has(name));
  return (
    fields?.some(({ value }) => value.startsWith("query=")) === true && fields.every(({ value }) => fieldAsks(value))
  );
}

/** `gh api` posts once it is given a field, unless it is told to get. */
function ghApiSends(args: string[], grows: boolean): boolean {
  if (graphqlReads(args, grows)) return false;
  const reads = readsOnly(args);
  if (reads !== null) return !reads;
  return args.some((arg) => /^(-[A-Za-z]*[fF]|--(field|raw-field|input))|graphql/.test(arg));
}

/** Options of `az devops invoke` that say what it asks for or what is printed. Any other could make it a write. */
const AZ_ASKS =
  /^--(api-version|area|http-method|org|organization|output|query|query-parameters|resource|route-parameters)$|^-o$/;

/** Whether `az devops invoke` only gets: what it does when no method is told. */
function azGets(args: string[]): boolean {
  if (args[0] !== "devops" || args[1] !== "invoke") return false;
  return args.slice(2).every((arg, i, all) => {
    const before = all[i - 1] ?? "";
    if (before === "--http-method") return /^(get|head)$/i.test(arg);
    // An option can take several words. One that isn't known may be an option itself.
    return arg.startsWith("-") ? AZ_ASKS.test(arg) : AZ_ASKS.test(before) || !arg.includes(UNKNOWN);
  });
}

function azSends(args: string[], grows: boolean): boolean {
  if (!grows && azGets(args)) return false;
  if (args.length === 0 || asksHelp(args) || args[0] === "--version") return false;
  const end = args.findIndex((arg) => arg.startsWith("-"));
  const path = end < 0 ? args : args.slice(0, end);
  return !path.every((word) => /^[\w-]+$/.test(word)) || !AZ_READS.test(path.at(-1) ?? "");
}

/** `curl` and `wget`: a write, unless it plainly goes to another host. */
function fetchSends(args: string[], writes: RegExp): boolean {
  const reads = readsOnly(args) ?? (args.some((arg) => /^(-[A-Za-z\d#]*G|--get)$/.test(arg)) || null);
  if (reads || (reads === null && !args.some((arg) => writes.test(arg)))) return false;
  const targets = args.filter((arg, i) => !arg.startsWith("-") && !FETCH_VALUES.test(args[i - 1] ?? ""));
  const elsewhere = targets.length > 0 && targets.every((target) => ELSEWHERE.test(target) && !HOSTS.test(target));
  return !elsewhere || args.some((arg) => FETCH_ADDRESS.test(arg));
}

/** The command that wrappers run, and whether one adds to it; null for none, or when an option of theirs is in the way. */
function unwrapped(words: string[]): { inner: string[]; adds: boolean } | null {
  let at = 0;
  let adds = false;
  while (WRAPPERS.has(programOf(words[at] ?? ""))) {
    adds ||= programOf(words[at] ?? "") === "xargs";
    at += 1;
    while (/^\w+=|^[\d.]+[smhd]?$/.test(words[at] ?? "")) at += 1;
  }
  if (at === 0 || at === words.length || words[at]?.startsWith("-")) return null;
  // What xargs adds to it isn't known.
  return { inner: [...words.slice(at), ...(adds ? [UNKNOWN] : [])], adds };
}

/** Whether the command `words` sends; undefined when its program isn't one whose words say so. */
function plainly(words: string[], text: string, grows: boolean): boolean | undefined {
  const [first = "", ...args] = words;
  const program = programOf(first);
  if (program === "git") return gitSends(args, text);
  if (program.startsWith("git-")) return gitSends([program.slice(4), ...args], text);
  if (program === "gh") return ghSends(args, grows);
  if (program === "az") return azSends(args, grows);
  if (program === "curl" || program === "wget") return fetchSends(args, program === "curl" ? CURL_WRITES : WGET_WRITES);
  if (HARMLESS.has(program) || (program === "command" && /^-[vV]$/.test(args[0] ?? ""))) return false;
  const wrapped = unwrapped(words);
  return wrapped ? plainly(wrapped.inner, text, grows || wrapped.adds) : undefined;
}

/** Whether one command of the command line `source` sends. */
export function sends(command: ShellCommand, source: string): boolean {
  const from = command.words.findIndex((word) => !/^\w+\+?=/.test(word));
  if (from < 0) return false;
  const words = command.words.slice(from);
  const known = plainly(words, command.text, command.grows);
  if (known !== undefined) return known;
  // The program itself is a variable, set anywhere before.
  if (words[0]?.includes(UNKNOWN)) return names(source) || NAMES_PUSH.test(command.text);
  return names(runsOther(words, source) ? source : command.text);
}

/** Whether it runs a text its own words don't show: from a pipe, a variable, or a file the same command line names twice. */
function runsOther(words: string[], source: string): boolean {
  if (words.some((word) => /^(xargs|parallel)$/.test(programOf(word)))) return true;
  const twice = (file: string) => source.split(file).length > 2;
  const at =
    words[0] === "." ? 0 : words.findIndex((word) => SHELL.test(programOf(word)) || INTERPRETER.test(programOf(word)));
  if (at < 0) return words[0]?.includes("/") === true && twice(words[0]);
  const args = words.slice(at + 1);
  if (args.some((arg) => arg.includes(UNKNOWN) || arg === "-s")) return true;
  const given = INTERPRETER.test(programOf(words[at] ?? "")) ? /^-[cem]/ : /^-[a-z]*c$/;
  if (args.some((arg) => given.test(arg))) return false;
  const file = args.find((arg) => !arg.startsWith("-"));
  return file === undefined || twice(file);
}

/** Whether the command line pushes, merges, or sends something to Azure DevOps or GitHub, as far as its text says. */
function commandSends(source: string): boolean {
  const commands = commandsIn(source);
  return commands ? commands.some((one) => sends(one, source)) : names(source);
}

const TOOL_NAMES = /github|azure|devops|pull_?request|work_?item|(^|_)(ado|gh|merge|prs?|push|wit)(_|$)/;
/** A name that starts by saying it reads, after the area at most, or GitHub's `pull_request_read`. */
const TOOL_READS =
  /^([a-z\d]+_)?(describe|download|fetch|find|get|list|my|navigate|query|read|search|show|view|whoami)(_|$)|^pull_request_read$/;
/** What isn't an area, or does something more. */
const TOOL_WRITES = /^(add|change|create|delete|edit|mark|remove|set|update|write)_|_(and|or|then)_/;

const plainName = (name: string): string =>
  name
    .replace(/([a-z\d])([A-Z])/g, "$1_$2")
    .replace(/[^A-Za-z\d]+/g, "_")
    .toLowerCase();

/** Whether an MCP tool's own name points to GitHub or Azure DevOps. */
export const toolNamesHost = (tool: string): boolean => TOOL_NAMES.test(plainName(tool));

/** Whether an MCP tool's own name says that it reads and does nothing more. */
function toolReads(tool: string): boolean {
  const own = plainName(tool.split("__").slice(2).join("__"));
  return TOOL_READS.test(own) && !TOOL_WRITES.test(own);
}

/** A tool of an MCP server: only its name and what it is given say where it sends. */
function toolSends(tool: string, input: unknown): boolean {
  const given = JSON.stringify(input) ?? "";
  if (!toolNamesHost(tool) && !HOSTS.test(given)) return false;
  return !toolReads(tool) || /"method":"(?!get"|head")/i.test(given);
}

/** The command line a tool is given: a text, or a list of words, with those in `args` after it. */
function commandOf(input: unknown): string | null {
  const { command, args } = (input ?? {}) as { command?: unknown; args?: unknown };
  return command === undefined ? null : [command, args ?? []].flat().join(" ");
}

/** Whether a tool call sends, by the tool's name and input as Claude Code gives them. */
export function callSends(tool: string, input: unknown): boolean {
  try {
    const command = commandOf(input);
    // PowerShell isn't read as a command line, so naming a push is enough.
    if (command !== null && (tool === "PowerShell" ? names(command) : commandSends(command))) return true;
    return tool.startsWith("mcp__") && toolSends(tool, input);
  } catch {
    // A check that fails must not let the call through, as Claude Code does after a hook that throws. The card shows it.
    return true;
  }
}

/** How long a card may wait, in seconds: Claude Code blocks the call after that, by default after ten minutes. */
const ASK_SECONDS = 7 * 24 * 60 * 60;

function noteCall(cards: Pick<CardBroker, "note">, input: HookInput): void {
  if (input.hook_event_name !== "PreToolUse") return;
  cards.note(input.tool_use_id, { cwd: input.cwd, mode: input.permission_mode });
}

/** Tells the cards where each call runs and in which mode. It decides nothing. */
export function seeCalls(cards: Pick<CardBroker, "note">): HookCallbackMatcher[] {
  const see: HookCallback = async (input) => {
    noteCall(cards, input);
    return {};
  };
  return [{ hooks: [see] }];
}

/** Puts up a card for a call before Claude Code decides on it, whatever the permission mode. */
async function askedFirst(
  cards: Pick<CardBroker, "askFirst">,
  { tool_name: tool, tool_use_id: id, tool_input, agent_id: agent, cwd }: PreToolUseHookInput,
  signal: AbortSignal,
  reason: string,
  everyTime = false,
): Promise<HookJSONOutput> {
  const given = (tool_input ?? {}) as Record<string, unknown>;
  const about = { cwd, everyTime, ...(agent === undefined ? {} : { agent }) };
  const refused = await cards.askFirst(id, tool, given, signal, about);
  return {
    hookSpecificOutput: {
      hookEventName: "PreToolUse",
      // Not "allow", which Claude Code ignores in plan mode: "ask" comes to `canUseTool`, which knows the answer.
      ...(refused === null
        ? { permissionDecision: "ask", permissionDecisionReason: reason }
        : { permissionDecision: "deny", permissionDecisionReason: refused }),
    },
  };
}

/**
 * Another app on the computer opens only once you allowed it, also in a mode that asks for nothing. In a scheduled run your
 * Always doesn't count: nobody may be there to press the key that stops Claude.
 */
export function askBeforeOpening(cards: Pick<CardBroker, "askFirst">, scheduled: boolean): HookCallbackMatcher[] {
  const opens: HookCallback = async (input, _id, { signal }) =>
    input.hook_event_name === "PreToolUse" && input.tool_name === OPEN_OTHER_APP_TOOL
      ? askedFirst(cards, input, signal, OPENS_REASON, scheduled)
      : {};
  return [{ hooks: [opens], timeout: ASK_SECONDS }];
}

/**
 * The hooks of a session a coordinator or a schedule started. MoonVane opens the card itself rather than answer "ask", since a
 * `PermissionRequest` hook in the user's or the folder's settings may answer that in their place.
 */
export function askBeforeSending(cards: Pick<CardBroker, "askFirst" | "note">): NonNullable<Options["hooks"]> {
  const beforeTool: HookCallback = async (input, _id, { signal }) => {
    if (input.hook_event_name !== "PreToolUse") return {};
    noteCall(cards, input);
    const { tool_name: tool, tool_input: given } = input;
    const from = input.mcp_server?.source;
    // A connector reaches your mail, calendar and the like, which name no host.
    const connected = from === "claudeai" && !toolReads(tool);
    // MoonVane's own tools, which only this process can serve.
    if (from === "sdk" || !(connected || callSends(tool, given))) return {};
    return askedFirst(cards, input, signal, SENDS_REASON);
  };
  // A command that runs while a skill loads is no tool call, and Claude Code lets a hook only refuse it.
  const beforeSkill: HookCallback = async (input) => {
    if (input.hook_event_name !== "PreSkillShellCommand" || !callSends(input.tool_name, input.tool_input)) return {};
    return {
      hookSpecificOutput: {
        hookEventName: "PreSkillShellCommand",
        permissionDecision: "deny",
        permissionDecisionReason: "MoonVane asks the user before this is sent. Run it as a command of your own.",
      },
    };
  };
  return {
    PreToolUse: [{ hooks: [beforeTool], timeout: ASK_SECONDS }],
    PreSkillShellCommand: [{ hooks: [beforeSkill] }],
  };
}
