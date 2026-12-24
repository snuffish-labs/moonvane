// Whether a tool call pushes, merges, or sends something to Azure DevOps or GitHub (decision 0090), and the hooks that put
// up a card for it in a session a coordinator started, whatever its permission mode. A command that is plainly something
// else goes on; one that can't be read plainly and names a push, `gh`, `az` or a write to one of their hosts counts as
// sending. What a script does that a command starts can't be seen here.

import type { HookCallback, Options } from "@anthropic-ai/claude-agent-sdk";
import type { CardBroker } from "./cards.js";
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
/** Programs that run what they read or are given, which can stand anywhere in the command line. */
const RUNS_TEXT = /^((ba|da|fi|k|z)?sh|source|eval|xargs|parallel)$/;
const INTERPRETER = /^(python[\d.]*|node|perl|ruby)$/;

const GH_READS = new Set(["checkout", "checks", "diff", "download", "list", "status", "view", "watch"]);
const GH_PLAIN = new Set(["browse", "completion", "help", "search", "status", "version", "--help", "--version"]);
const AZ_READS = /^(checkout|list|list-[a-z-]+|query|show|version)$/;

const HOSTS = /github\.com|ghcr\.io|dev\.azure\.com|visualstudio\.com/i;
const ELSEWHERE = /^(https?:\/\/[\w.-]+|localhost|127\.0\.0\.1|\[::1\])(:\d+)?([/?#]|$)/i;
const WRITES = /\b(delete|merge|patch|post|publish|push|put|upload)\b/i;
const FETCH_WRITES = /^(-[A-Za-z\d#]*[dFKT]|--(body|config|data|form|json|post|upload)[\w-]*)/;
/** Options of `curl` and `wget` whose value is the next word; after any other, that may be the address. */
const FETCH_VALUES =
  /^(-[A-Za-z\d#]*[AbdeFHmouwxX]|--(body|connect-timeout|cookie|data|form|header|json|max-time|method|output|post|proxy|referer|request|retry|user|write-out)[\w-]*)$/;
const METHOD = /^(?:-[A-Za-z\d#]*X|--(?:method|request))(?:=?(.+))?$/;

const NAMES_GIT = /(^|[^\w.])git(\.exe)?(?=["'`,\s)\]]|$)/i;
const NAMES_PUSH = /(^|[^\w.-])(push|send-pack)(?![\w.-])/i;
const NAMES_GIT_PUSH = /(^|[^\w.-])git-push(?=["'`\s]|$)|\bgit\.push\b/i;
const NAMES_CLI =
  /(^|[\s;|&('"`=,[]|[/\\]bin[/\\])(gh|az)(\.exe)?(?=["'`\s,;|&)\]]|$)|[/\\](gh|az)(\.exe)?["'`]?\s+[\w-]/i;
const NAMES_FETCH = /\b(curl|wget)(\.exe)?\b/i;

/** Whether a text that can't be read as a command names something that sends. */
const names = (text: string): boolean =>
  (NAMES_GIT.test(text) && NAMES_PUSH.test(text)) ||
  NAMES_GIT_PUSH.test(text) ||
  NAMES_CLI.test(text) ||
  (HOSTS.test(text) &&
    (WRITES.test(text) || (NAMES_FETCH.test(text) && text.split(/["'`\s]+/).some((word) => FETCH_WRITES.test(word)))));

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

function ghSends(args: string[]): boolean {
  const [group = "help", verb = ""] = args;
  if (GH_PLAIN.has(group) || asksHelp(args)) return false;
  if (group === "api") return ghApiSends(args);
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

/** `gh api` posts once it is given a field, unless it is told to get. */
function ghApiSends(args: string[]): boolean {
  const reads = readsOnly(args);
  if (reads !== null) return !reads;
  return args.some((arg) => /^(-[A-Za-z]*[fF]|--(field|raw-field|input))|graphql/.test(arg));
}

function azSends(args: string[]): boolean {
  if (args.length === 0 || asksHelp(args) || args[0] === "--version") return false;
  const end = args.findIndex((arg) => arg.startsWith("-"));
  const path = end < 0 ? args : args.slice(0, end);
  return !path.every((word) => /^[\w-]+$/.test(word)) || !AZ_READS.test(path.at(-1) ?? "");
}

/** `curl` and `wget`: a write, unless it plainly goes to another host. */
function fetchSends(args: string[]): boolean {
  if (!(readsOnly(args) === false || args.some((arg) => FETCH_WRITES.test(arg)))) return false;
  const targets = args.filter((arg, i) => !arg.startsWith("-") && !FETCH_VALUES.test(args[i - 1] ?? ""));
  const elsewhere = targets.length > 0 && targets.every((target) => ELSEWHERE.test(target));
  return !elsewhere || HOSTS.test(args.join(" ")) || args.some((arg) => arg.startsWith("--url"));
}

/** The command that wrappers run, or null when there is none or an option of theirs stands in the way. */
function unwrapped(words: string[]): string[] | null {
  let at = 0;
  let adds = false;
  while (WRAPPERS.has(programOf(words[at] ?? ""))) {
    adds ||= programOf(words[at] ?? "") === "xargs";
    at += 1;
    while (/^\w+=|^[\d.]+[smhd]?$/.test(words[at] ?? "")) at += 1;
  }
  if (at === 0 || at === words.length || words[at]?.startsWith("-")) return null;
  // What xargs adds to it isn't known.
  return [...words.slice(at), ...(adds ? [UNKNOWN] : [])];
}

/** Whether the command `words` sends; undefined when its program isn't one whose words say so. */
function plainly(words: string[], text: string): boolean | undefined {
  const [first = "", ...args] = words;
  const program = programOf(first);
  if (program === "git") return gitSends(args, text);
  if (program.startsWith("git-")) return gitSends([program.slice(4), ...args], text);
  if (program === "gh") return ghSends(args);
  if (program === "az") return azSends(args);
  if (program === "curl" || program === "wget") return fetchSends(args);
  if (HARMLESS.has(program) || (program === "command" && /^-[vV]$/.test(args[0] ?? ""))) return false;
  const inner = unwrapped(words);
  return inner ? plainly(inner, text) : undefined;
}

function sends(command: ShellCommand, source: string): boolean {
  const from = command.words.findIndex((word) => !/^\w+\+?=/.test(word));
  if (from < 0) return false;
  const words = command.words.slice(from);
  const known = plainly(words, command.text);
  if (known !== undefined) return known;
  // The program itself is a variable, set anywhere before.
  if (words[0]?.includes(UNKNOWN)) return names(source) || NAMES_PUSH.test(command.text);
  return names(runsOther(words) ? source : command.text);
}

/** Whether it runs a text that its own words don't show: what a pipe brings it, or a variable holds. */
function runsOther(words: string[]): boolean {
  if (words[0] === "." || words.some((word) => RUNS_TEXT.test(programOf(word)))) return true;
  const at = words.findIndex((word) => INTERPRETER.test(programOf(word)));
  if (at < 0) return false;
  const args = words.slice(at + 1);
  return args.some((arg) => arg.includes(UNKNOWN)) || !args.some((arg) => !arg.startsWith("-") || /^-[cem]/.test(arg));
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
const TOOL_WRITES =
  /(^|_)(add|approve|assign|cancel|change|close|complete|create|delete|disable|dismiss|dispatch|edit|enable|fork|link|lock|mark|merge|move|post|publish|push|remove|rename|reopen|reply|request_review|rerun|resolve|run|send|set|submit|transfer|trigger|unlock|update|upload|vote|write)(_|$)/;

/** A tool of an MCP server: only its name and what it is given say where it sends. */
function toolSends(tool: string, input: unknown): boolean {
  const plain = (name: string) =>
    name
      .replace(/([a-z\d])([A-Z])/g, "$1_$2")
      .replace(/[^A-Za-z\d]+/g, "_")
      .toLowerCase();
  if (!TOOL_NAMES.test(plain(tool)) && !HOSTS.test(JSON.stringify(input) ?? "")) return false;
  const own = plain(tool.split("__").slice(2).join("__"));
  return !TOOL_READS.test(own) || TOOL_WRITES.test(own);
}

/** The command line a tool is given: a text, or a list of words, with those in `args` after it. */
function commandOf(input: unknown): string | null {
  const { command, args } = (input ?? {}) as { command?: unknown; args?: unknown };
  return command === undefined ? null : [command, args ?? []].flat().join(" ");
}

/** Whether a tool call sends, by the tool's name and input as Claude Code gives them. */
function callSends(tool: string, input: unknown): boolean {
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

/**
 * The hooks of a session a coordinator started. MoonVane opens the card itself rather than answer "ask", since a
 * `PermissionRequest` hook in the user's or the folder's settings may answer that in their place.
 */
export function askBeforeSending(cards: Pick<CardBroker, "askFirst">): NonNullable<Options["hooks"]> {
  const beforeTool: HookCallback = async (input, _id, { signal }) => {
    if (input.hook_event_name !== "PreToolUse") return {};
    const { tool_name: tool, tool_use_id: id, agent_id: agent } = input;
    // MoonVane's own tools, which only this process can serve.
    if (input.mcp_server?.source === "sdk" || !callSends(tool, input.tool_input)) return {};
    const given = (input.tool_input ?? {}) as Record<string, unknown>;
    const refused = await cards.askFirst(id, tool, given, signal, agent === undefined ? {} : { agent });
    return {
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        // Not "allow", which Claude Code ignores in plan mode: "ask" comes to `canUseTool`, which knows the answer.
        ...(refused === null
          ? { permissionDecision: "ask", permissionDecisionReason: "It sends something to a remote." }
          : { permissionDecision: "deny", permissionDecisionReason: refused }),
      },
    };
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
