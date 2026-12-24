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
/** Programs that run what they read. */
const RUNS_INPUT = /^(ba|da|fi|k|z)?sh$|^(xargs|parallel|python[\d.]*|node|perl|ruby)$/;

const GH_READS = new Set(["checkout", "checks", "diff", "download", "list", "status", "view", "watch"]);
const GH_PLAIN = new Set(["browse", "completion", "help", "search", "status", "version", "--help", "--version"]);
const AZ_READS = /^(checkout|list|list-[a-z-]+|query|show|version)$/;

const HOSTS = /github\.com|ghcr\.io|dev\.azure\.com|visualstudio\.com/i;
const ELSEWHERE = /^(https?:\/\/[\w.-]+|localhost|127\.0\.0\.1|\[::1\])(:\d+)?([/?#]|$)/i;
const WRITES = /\b(delete|merge|patch|post|publish|push|put|upload)\b/i;
const FETCH_WRITES = /(^|\s)(-[a-z#]*[dFKTX]|--(body|config|data|form|json|method|post|request|upload)[\w-]*)/;
const READ_METHOD = /(^|\s)(-X|--method|--request)[ =]?(GET|HEAD)(?=\s|$)/gi;

const NAMES_GIT = /(^|[^\w.])git(\.exe)?(?=["'`,\s)\]]|$)/i;
const NAMES_PUSH = /(^|[^\w.-])(push|send-pack)(?![\w.-])/i;
const NAMES_GIT_PUSH = /(^|[^\w.-])git-push(?=["'`\s]|$)|\bgit\.push\b/i;
const NAMES_CLI = /(^|[\s;|&('"`=,[])(gh|az)(\.exe)?(?=["'`\s,;|&)\]]|$)|[/\\](gh|az)(\.exe)?["'`]?\s+[\w-]/i;

/** Whether a text that can't be read as a command names something that sends. */
const names = (text: string): boolean =>
  (NAMES_GIT.test(text) && NAMES_PUSH.test(text)) ||
  NAMES_GIT_PUSH.test(text) ||
  NAMES_CLI.test(text) ||
  (HOSTS.test(text) && WRITES.test(text));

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

function ghSends(args: string[]): boolean {
  const [group = "help", verb = ""] = args;
  if (GH_PLAIN.has(group) || args.includes("--help")) return false;
  if (group === "api") return ghApiSends(args.join(" "));
  if (verb === "clone") return group !== "repo" && group !== "gist";
  return group.startsWith("-") || group.includes(UNKNOWN) || !GH_READS.has(verb);
}

/** `gh api` posts once it is given a field, unless it is told to get. */
function ghApiSends(text: string): boolean {
  const rest = text.replace(READ_METHOD, "");
  if (/(^|\s)(-[a-z]*X|--method)/.test(rest)) return true;
  return rest === text && /(^|\s)(-[a-z]*[fF]|--(field|raw-field|input))|\bgraphql\b/.test(rest);
}

function azSends(args: string[]): boolean {
  if (args.length === 0 || args.includes("--help") || args[0] === "--version") return false;
  const end = args.findIndex((arg) => arg.startsWith("-"));
  const path = end < 0 ? args : args.slice(0, end);
  return !path.every((word) => /^[\w-]+$/.test(word)) || !AZ_READS.test(path.at(-1) ?? "");
}

/** `curl` and its like: a write, unless it plainly goes to another host. */
function fetchSends(args: string[]): boolean {
  const text = args.join(" ");
  if (!FETCH_WRITES.test(text.replace(READ_METHOD, ""))) return false;
  return HOSTS.test(text) || !args.some((arg) => ELSEWHERE.test(arg));
}

/** The command a wrapper runs, or null when its options stand in the way. */
function unwrapped([wrapper = "", ...rest]: string[]): string[] | null {
  if (!WRAPPERS.has(programOf(wrapper))) return null;
  const from = rest.findIndex((word) => !/^\w+=|^[\d.]+[smhd]?$/.test(word));
  if (from < 0 || rest[from]?.startsWith("-")) return null;
  // What xargs adds to it isn't known.
  return [...rest.slice(from), ...(programOf(wrapper) === "xargs" ? [UNKNOWN] : [])];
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
  // The program itself is a variable, or runs what another command writes.
  if (words[0]?.includes(UNKNOWN)) return names(source) || NAMES_PUSH.test(command.text);
  const reads = command.piped && words.some((word) => RUNS_INPUT.test(programOf(word)));
  return names(reads && !runsItsOwn(words) ? source : command.text);
}

/** An interpreter given its program as an argument only reads data from a pipe. */
const runsItsOwn = (words: string[]): boolean =>
  /^(python[\d.]*|node|perl|ruby)$/.test(programOf(words[0] ?? "")) && words.length > 1 && words.at(-1) !== "-";

/** Whether the command line pushes, merges, or sends something to Azure DevOps or GitHub, as far as its text says. */
function commandSends(source: string): boolean {
  const commands = commandsIn(source);
  return commands ? commands.some((one) => sends(one, source)) : names(source);
}

const TOOL_NAMES = /github|azure|devops|pull_?request|work_?item|(^|_)(ado|gh|merge|prs?|push|wit)(_|$)/;
const TOOL_READS =
  /(^|_)(check|describe|download|fetch|find|get|list|my|navigate|query|read|search|show|status|view|whoami)(_|$)/;
const TOOL_WRITES =
  /(^|_)(add|approve|assign|cancel|close|create|delete|dismiss|edit|fork|link|merge|post|publish|push|remove|reopen|reply|request_review|rerun|resolve|run|send|set|submit|transfer|trigger|update|upload|vote|write)(_|$)/;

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

/** Whether a tool call sends, by the tool's name and input as Claude Code gives them. */
function callSends(tool: string, input: unknown): boolean {
  const command = (input as { command?: unknown } | null)?.command;
  // PowerShell isn't read as a command line, so naming a push is enough.
  if (typeof command === "string" && (tool === "PowerShell" ? names(command) : commandSends(command))) return true;
  return tool.startsWith("mcp__") && toolSends(tool, input);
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
