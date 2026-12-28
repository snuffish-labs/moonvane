// Which kinds of call Always on an approval card covers (decision 2264): a later call goes without a card when every kind
// it is was allowed. What sends something is told apart more finely than by Claude Code's own rules, where `git push *`
// covers a force push too. A call that can't be told is remembered as itself alone.

import { readlinkSync, realpathSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import type { PermissionUpdate } from "@anthropic-ai/claude-agent-sdk";
import { branchIn, type Kind, pushKinds, remotesIn } from "./push-kinds.js";
import { callSends, sends, toolNamesHost } from "./sends.js";
import { commandsIn, type ShellCommand, UNKNOWN } from "./shell-commands.js";

/** A tool call that asks, and what Claude Code says of why. */
export type Asked = {
  tool: string;
  input: Record<string, unknown>;
  /** Where the tool runs now, which a `cd` can have changed. */
  cwd: string;
  /** The session's folder. */
  folder: string;
  suggestions?: PermissionUpdate[] | undefined;
  /** Claude Code says that it isn't only this kind of call: a path outside the folder, or a rule too wide to remember. */
  odd?: boolean;
};

const EDITS = new Set(["Edit", "MultiEdit", "Write", "NotebookEdit"]);
/** Folders and files that decide what runs or is allowed, so an edit there is never just an edit. */
const GUARDED =
  /(^|\/)(\.git|\.claude|\.husky|\.vscode|\.idea)(\/|$)|(^|\/)\.(mcp\.json|claude\.json|git(config|modules)|envrc|npmrc|profile|(ba|z)sh(rc|env|_profile|_login)|zprofile|zlogin)$/i;

/** A call as itself alone. One that sends also depends on the branch it stands on. */
function itself({ tool, input, cwd }: Asked, sending: boolean): Kind {
  const { description: _said, timeout: _long, ...ran } = input;
  // Only a command's own are a remark and a time limit.
  const given = tool === "Bash" || tool === "PowerShell" ? ran : input;
  const branch = sending ? branchIn(cwd) : null;
  const text = typeof input.command === "string" ? input.command : `${tool} ${JSON.stringify(given)}`;
  return { key: JSON.stringify(["itself", tool, given, branch]), text: branch ? `${text} (on ${branch})` : text };
}

/** More links than the system itself follows. */
const MOST_LINKS = 40;

/** Where `file` really is, also when it isn't there yet, or is a link to what isn't. */
function realOf(file: string, links = 0): string {
  try {
    return realpathSync(file);
  } catch {
    const above = dirname(file);
    if (above === file) return file;
    const folder = realOf(above, links);
    const leads = linkOf(file);
    return leads === null || links > MOST_LINKS
      ? join(folder, basename(file))
      : realOf(resolve(folder, leads), links + 1);
  }
}

function linkOf(file: string): string | null {
  try {
    return readlinkSync(file);
  } catch {
    return null;
  }
}

function editKind(asked: Asked): Kind {
  const { input, cwd, folder, odd } = asked;
  const given = input.file_path ?? input.notebook_path;
  if (typeof given !== "string") return itself(asked, false);
  const file = realOf(resolve(cwd, given));
  const inside = relative(realOf(folder), file);
  const outside = inside === "" || /^\.\.(\/|$)/.test(inside);
  // The folder itself can stand in one of them, as a worktree in `.claude/worktrees` does.
  const names = [outside ? file : inside, relative(folder, resolve(cwd, given))];
  if (names.some((name) => GUARDED.test(name)) || (odd && !outside)) return itself(asked, false);
  if (outside) return { key: JSON.stringify(["edit", file]), text: `edits of ${file}` };
  return { key: JSON.stringify(["edit"]), text: "edits in the session's folder" };
}

type Rule = { toolName: string; ruleContent?: string | undefined };
const ruleKind = ({ toolName, ruleContent }: Rule): Kind => {
  const text = ruleContent ? `${toolName}(${ruleContent})` : toolName;
  return { key: JSON.stringify(["rule", text]), text };
};
const rulesOf = (suggestions: PermissionUpdate[] | undefined): Rule[] =>
  (suggestions ?? []).flatMap((s) => (s.type === "addRules" && s.behavior === "allow" ? s.rules : []));

/**
 * What a command of `gh` or `az` can be given and still be the same kind of call. Any other option may send elsewhere,
 * post a file or skip what protects a branch, so a command that has one is remembered as itself.
 */
type Line = {
  /** Options followed by text that Claude writes, which may come from a command: it says nothing of what the call does. */
  text: string[];
  /** Options followed by another value. */
  value?: string[];
  flags?: string[];
  /** Options that make it another kind of call, each with its name. */
  more?: Record<string, string>;
  /** Whether it can name a pull request or an issue by its number. */
  numbered?: boolean;
};

const WRITES = ["-t", "--title", "-b", "--body"];
const LISTS = ["-l", "--label", "-a", "--assignee"];
const EDITS_LISTS = ["--add-label", "--remove-label", "--add-assignee", "--remove-assignee"];
const DELETES = { "-d": "--delete-branch", "--delete-branch": "--delete-branch" };
const CLOSES = { text: ["-c", "--comment"], numbered: true };

const LINES: Record<string, Line> = {
  "gh pr create": {
    text: WRITES,
    value: [...LISTS, "-B", "--base", "-H", "--head", "-r", "--reviewer"],
    flags: ["-d", "--draft", "-f", "--fill"],
  },
  "gh pr comment": { text: ["-b", "--body"], numbered: true },
  "gh pr edit": { text: WRITES, value: [...EDITS_LISTS, "--add-reviewer", "--remove-reviewer"], numbered: true },
  "gh pr review": {
    text: ["-b", "--body"],
    flags: ["-c", "--comment"],
    more: {
      ...{ "-a": "--approve", "--approve": "--approve" },
      ...{ "-r": "--request-changes", "--request-changes": "--request-changes" },
    },
    numbered: true,
  },
  "gh pr ready": { text: [], more: { "--undo": "--undo" }, numbered: true },
  "gh pr merge": {
    text: ["-t", "--subject", "-b", "--body"],
    value: ["--match-head-commit"],
    flags: ["-s", "--squash", "-m", "--merge", "-r", "--rebase", "--auto"],
    more: DELETES,
    numbered: true,
  },
  "gh pr close": { ...CLOSES, more: DELETES },
  "gh pr reopen": CLOSES,
  "gh issue create": { text: WRITES, value: LISTS },
  "gh issue comment": { text: ["-b", "--body"], numbered: true },
  "gh issue edit": { text: WRITES, value: EDITS_LISTS, numbered: true },
  "gh issue close": { ...CLOSES, value: ["-r", "--reason"] },
  "gh issue reopen": CLOSES,
  "az repos pr create": {
    text: ["--title", "--description"],
    value: ["--source-branch", "-s", "--target-branch", "-t", "--draft", "--work-items", "--reviewers"],
  },
  "az boards work-item create": { text: ["--title", "--description", "-d"], value: ["--type"] },
  "az boards work-item update": {
    text: ["--title", "--description", "-d", "--discussion"],
    value: ["--id", "--state"],
  },
};

/** `--title=x` as two words, and short options that stand together, as in `-sd`, as one each. */
function apart(arg: string): string[] {
  if (/^-\w{2,}$/.test(arg)) return [...arg.slice(1)].map((letter) => `-${letter}`);
  const [, name, value] = /^(--[\w-]+)=([\s\S]*)$/.exec(arg) ?? [];
  return name === undefined || value === undefined ? [arg] : [name, value];
}

/** `args` without the options that take a value; null when a value that counts can't be told. */
function bareOf(args: string[], { text, value = [], numbered }: Line): string[] | null {
  const bare: string[] = [];
  const words = args.flatMap(apart).values();
  for (const word of words) {
    if (text.includes(word)) words.next();
    else if (value.includes(word)) {
      if (words.next().value?.includes(UNKNOWN)) return null;
    } else if (!numbered || !/^#?\d+$/.test(word)) bare.push(word);
  }
  return bare;
}

/** The options among `args` that make it another kind of call; null when one of `args` isn't known. */
function moreOf(args: string[], line: Line): string[] | null {
  const { flags = [], more = {} } = line;
  const options = bareOf(args, line)?.filter((one) => !flags.includes(one));
  if (!options?.every((one) => Object.hasOwn(more, one))) return null;
  return [...new Set(options.map((one) => more[one] ?? one))].sort();
}

/** What a command of `gh` or `az` does, for those whose words say it whole; null for any other. */
function toolLine(words: string[], cwd: string): Kind | null {
  const length = [3, 4].find((count) => Object.hasOwn(LINES, words.slice(0, count).join(" ")));
  const named = words.slice(0, length).join(" ");
  const line = length === undefined ? undefined : LINES[named];
  const more = line && moreOf(words.slice(length), line);
  // They work in the repository that the folder's remotes say.
  const at = more && remotesIn(cwd);
  if (!at) return null;
  const text = [named, ...more].join(" ");
  return { key: JSON.stringify([text, at.key]), text: `${text} on ${at.text}` };
}

function sendKinds({ words }: ShellCommand, cwd: string): Kind[] | null {
  if (words[0] === "git" && words[1] === "push") return pushKinds(words.slice(2), cwd);
  const kind = toolLine(words, cwd);
  return kind && [kind];
}

/** Whether what it is redirected to or from is no file. */
const noFiles = ({ files }: ShellCommand): boolean => files.every((file) => /^&[\d-]$|^\/dev\/null$/.test(file));

const LOOKS = /^git (diff|log|rev-parse|show|status)$/;
const COMMITS = /^git (add|commit)$/;

/**
 * What a command beside the one that sends is: nothing for one that only looks, null for any that could change what is
 * sent or where, since that is read before the line runs.
 */
function besides({ words }: ShellCommand): Kind[] | null {
  const [program = "", ...args] = words;
  const named = words.slice(0, 2).join(" ");
  if (/^(echo|true|pwd)$/.test(program)) return [];
  if (COMMITS.test(named)) return [ruleKind({ toolName: "Bash", ruleContent: `${named} *` })];
  if (words.some((word) => word.includes(UNKNOWN))) return null;
  // At the end of a pipe, where they read no file.
  if (/^(cat|head|tail|wc)$/.test(program)) return args.every((arg) => /^-|^\d+$/.test(arg)) ? [] : null;
  // Git takes `--output` cut short too.
  return LOOKS.test(named) && !args.some((arg) => /^--ou/.test(arg)) ? [] : null;
}

const staysIn = ({ words }: ShellCommand, cwd: string): boolean =>
  words.length === 2 && words[0] === "cd" && realOf(resolve(cwd, words[1] ?? "")) === realOf(cwd);

/** The kinds of a command line that sends; null when one of its commands can't be told. */
function lineKinds({ input, cwd }: Asked): Kind[] | null {
  const source = String(input.command);
  const kindsIn = (command: ShellCommand): Kind[] | null => {
    if (!noFiles(command)) return null;
    if (sends(command, source)) return sendKinds(command, cwd);
    return staysIn(command, cwd) ? [] : besides(command);
  };
  const each = commandsIn(source)?.map(kindsIn) ?? [null];
  return each.includes(null) ? null : each.flatMap((one) => one ?? []);
}

/** What an MCP tool is given that says only what the text is, or which pull request or issue: not where or how it sends. */
const SAYS =
  /^(title|body|description|comment|message|commit_?(title|message)|(pull|issue)?_?number|(pullRequest|workItem)Id)$/i;

function mcpKind(asked: Asked): Kind {
  const { tool, input } = asked;
  if (!toolNamesHost(tool)) return itself(asked, true);
  const told = Object.entries(input).filter(([name]) => !SAYS.test(name));
  told.sort(([a], [b]) => (a < b ? -1 : 1));
  const where = told.map(([name, value]) => `${name} ${JSON.stringify(value)}`).join(", ");
  return { key: JSON.stringify(["mcp", tool, told]), text: where ? `${tool} (${where})` : tool };
}

/** The kinds of call `asked` is, each once. */
export function kindsOf(asked: Asked): Kind[] {
  const { tool, input, suggestions, odd } = asked;
  const kinds = (): Kind[] => {
    if (EDITS.has(tool)) return [editKind(asked)];
    if (callSends(tool, input)) {
      if (tool.startsWith("mcp__")) return [mcpKind(asked)];
      return (tool === "Bash" && !odd && lineKinds(asked)) || [itself(asked, true)];
    }
    // Beside a rule it can want a folder or another mode, which the rule doesn't cover.
    const whole = !odd && suggestions?.every((one) => one.type === "addRules");
    const rules = whole ? rulesOf(suggestions) : [];
    return rules.length > 0 ? rules.map(ruleKind) : [itself(asked, false)];
  };
  return [...new Map(kinds().map((kind) => [kind.key, kind])).values()];
}
