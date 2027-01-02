// Which kinds of call Always on an approval card covers (decision 2264): a later call goes without a card when every kind
// it is was allowed. What sends something is told apart more finely than by Claude Code's own rules, where `git push *`
// covers a force push too. A call that can't be told is remembered as itself alone.

import { readlinkSync, realpathSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { type Kind, START_APP_TOOL } from "../protocol.js";
import { otherAppKind } from "./other-app.js";
import { patternOf, patternsCover, patternsFor } from "./patterns.js";
import { branchIn, NoAnswer, pushKinds, remotesIn, repositoryIn } from "./push-kinds.js";
import { callSends, sends, toolNamesHost } from "./sends.js";
import { commandsIn, hasVariable, type ShellCommand, UNKNOWN } from "./shell-commands.js";

/** One allow-rule suggested by a provider for an approval card's Always option. */
export type SuggestedRule = { toolName: string; ruleContent?: string | undefined };

/** A tool call that asks, and what its provider says of why. */
export type Asked = {
  tool: string;
  input: Record<string, unknown>;
  /** Where the tool runs now, which a `cd` can have changed. */
  cwd: string;
  /** The session's folder. */
  folder: string;
  suggestedRules?: readonly SuggestedRule[] | undefined;
  /** Claude Code says that it isn't only this kind of call: a path outside the folder, or a rule too wide to remember. */
  odd?: boolean;
  /** Remember it as itself alone: something other than the kind of call it is made Claude Code ask. */
  alone?: boolean;
  /**
   * It is odd or alone only for a path outside the folder: the one Claude Code names, or null where it names none, as for
   * a longer command line.
   */
  path?: string | null;
};

const EDITS = new Set(["Edit", "MultiEdit", "Write", "NotebookEdit"]);
/** Folders and files that decide what runs or is allowed, so an edit there is never just an edit. */
const GUARDED =
  /(^|\/)(\.git|\.claude|\.husky|\.vscode|\.idea)(\/|$)|(^|\/)\.(mcp\.json|claude\.json|git(config|modules)|envrc|npmrc|profile|(ba|z)sh(rc|env|_profile|_login)|zprofile|zlogin)$/i;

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

/** Whether a kind is one call as it stands. */
export const isItself = ({ key }: Kind): boolean => key.startsWith('["itself",');

/** A call as itself alone, in the folder it runs in. One that sends also depends on the branch and the remotes there. */
function itself({ tool, input, cwd, folder }: Asked, sending: boolean): Kind {
  const { description: _said, timeout: _long, ...ran } = input;
  // Only a command's own are a remark and a time limit.
  const given = tool === "Bash" || tool === "PowerShell" ? ran : input;
  const branch = sending ? branchIn(cwd) : null;
  const remotes = sending ? remotesIn(cwd)?.key : null;
  // From the session's folder, since the next session can have another worktree.
  const inside = relative(realOf(folder), realOf(cwd));
  const place = /^\.\.(\/|$)/.test(inside) ? realOf(cwd) : inside;
  const text = typeof input.command === "string" ? input.command : `${tool} ${JSON.stringify(given)}`;
  const where = [branch && `on ${branch}`, place && `in ${place}`].filter(Boolean).join(" ");
  return {
    key: JSON.stringify(["itself", tool, given, place, branch, remotes]),
    text: where ? `${text} (${where})` : text,
  };
}

const EDIT_KEY = JSON.stringify(["edit"]);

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
  return { key: EDIT_KEY, text: "file edits" };
}

/** Whether a tool call is an ordinary file edit inside `folder` (not guarded and not outside the workspace). */
export function isWorkspaceEdit(tool: string, input: Record<string, unknown>, folder: string): boolean {
  if (!EDITS.has(tool)) return false;
  return editKind({ tool, input, cwd: folder, folder }).key === EDIT_KEY;
}

const ruleKind = ({ toolName, ruleContent }: SuggestedRule): Kind => {
  const text = ruleContent ? `${toolName}(${ruleContent})` : toolName;
  return { key: JSON.stringify(["rule", text]), text };
};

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

/** What is left to tell of one word: nothing of `--title=x`, and each of the short options that stand together in `-sd`. */
function apart(word: string, line: Line): string[] {
  if (/^-\w{2,}$/.test(word)) return [...word.slice(1)].map((letter) => `-${letter}`);
  const [, name, value] = /^(--[\w-]+)=([\s\S]*)$/.exec(word) ?? [];
  return name !== undefined && value !== undefined && takes(name, value, line) ? [] : [word];
}

/** Whether the option `name` takes a value and `value` says enough. The commands in a text are read by themselves. */
const takes = (name: string, value: string, { text, value: others = [] }: Line): boolean =>
  text.includes(name) ? !hasVariable(value) : others.includes(name) && !value.includes(UNKNOWN);

/** `args` without the options that take a value. */
function bareOf(args: string[], line: Line): string[] {
  const bare: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const word = args[i] ?? "";
    if (takes(word, args[i + 1] ?? UNKNOWN, line)) i += 1;
    else if (!line.numbered || !/^#?\d+$/.test(word)) bare.push(...apart(word, line));
  }
  return bare;
}

/** The options among `args` that make it another kind of call; null when one of `args` isn't known. */
function moreOf(args: string[], line: Line): string[] | null {
  const { flags = [], more = {} } = line;
  const options = bareOf(args, line).filter((one) => !flags.includes(one));
  if (!options.every((one) => Object.hasOwn(more, one))) return null;
  return [...new Set(options.map((one) => more[one] ?? one))].sort();
}

/** Whether `named`, given to `gh` as the repository, is `only`, which it works in here anyway. */
function isHere(named: string, only: string | null): boolean {
  if (only === null) return false;
  // Without a host `gh` takes its default one, which is GitHub's own unless it was told otherwise.
  const whole = named.split("/").length === 2 && !process.env.GH_HOST ? `github.com/${named}` : named;
  return whole.toLowerCase() === only.toLowerCase();
}

/** `args` without the options that name the repository `gh` works in anyway. What follows an option of text is its text. */
function withoutHere(args: string[], line: Line, only: string | null): string[] {
  const left: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const word = args[i] ?? "";
    const next = args[i + 1] ?? "";
    if (takes(word, next, line)) {
      left.push(word, next);
      i += 1;
    } else if (/^(-R|--repo)$/.test(word) && isHere(next, only)) i += 1;
    else if (!(word.startsWith("--repo=") && isHere(word.slice("--repo=".length), only))) left.push(word);
  }
  return left;
}

/** What a command of `gh` or `az` does, for those whose words say it whole; null for any other. */
function toolLine(words: string[], cwd: string): Kind | null {
  const length = [3, 4].find((count) => Object.hasOwn(LINES, words.slice(0, count).join(" ")));
  const named = words.slice(0, length).join(" ");
  const line = length === undefined ? undefined : LINES[named];
  // They work in the repository that the folder's remotes say.
  const at = line && remotesIn(cwd);
  if (!line || !at) return null;
  const args = words.slice(length);
  const more = moreOf(words[0] === "gh" ? withoutHere(args, line, at.only) : args, line);
  if (!more) return null;
  const text = [named, ...more].join(" ");
  return { key: JSON.stringify([text, at.key]), text: `${text} on ${at.text}` };
}

function sendKinds({ words, grows }: ShellCommand, cwd: string): Kind[] | null {
  if (grows) return null;
  const [program, option, folder = ""] = words;
  // `-C` with the folder it runs in changes nothing. Another folder's branch isn't this session's own.
  const from = option === "-C" && staysIn({ words: ["cd", folder] }, cwd) ? 3 : 1;
  if (program === "git" && words[from] === "push") return pushKinds(words.slice(from + 1), cwd);
  const kind = toolLine(words, cwd);
  return kind && [kind];
}

/** Whether what it is redirected to or from is no file. */
const noFiles = ({ files }: ShellCommand): boolean => files.every((file) => /^&[\d-]$|^\/dev\/null$/.test(file));

const LOOKS = /^git (diff|log|rev-parse|show|status)$/;
const COMMITS = /^git (add|commit)$/;
/** What one that looks can be given: no file outside the repository, nor one to write to. Git takes options cut short. */
const LOOKS_AT = /^(?!--(ou|no-i))(?!.*\.\.\/)[\w.@:^-][\w.@:^~=,%/ -]*$/;

/**
 * What a command beside the one that sends is: nothing for one that only looks, null for any that could change what is
 * sent or where, since that is read before the line runs.
 */
function besides({ words, grows }: ShellCommand): Kind[] | null {
  const [program = "", ...args] = words;
  const named = words.slice(0, 2).join(" ");
  if (/^(echo|true|pwd)$/.test(program)) return [];
  if (COMMITS.test(named)) return [ruleKind({ toolName: "Bash", ruleContent: `${named} *` })];
  if (grows || words.some((word) => word.includes(UNKNOWN))) return null;
  // At the end of a pipe, where they read no file.
  if (/^(cat|head|tail|wc)$/.test(program)) return args.every((arg) => /^-[a-z]?\d*$|^\d+$/.test(arg)) ? [] : null;
  return LOOKS.test(named) && args.every((arg) => LOOKS_AT.test(arg)) ? [] : null;
}

const staysIn = ({ words }: Pick<ShellCommand, "words">, cwd: string): boolean =>
  words.length === 2 && words[0] === "cd" && realOf(resolve(cwd, words[1] ?? "")) === realOf(cwd);

/** The options of a filter that name no file, neither to read nor to write. */
const FILTERS: Record<string, RegExp> = {
  grep: /^-[EFPchinoqsvwx]*([ABCm]?\d+)?$/,
  jq: /^-[CMSRcejnrs]+$/,
  sort: /^-[Vbdfghnru]*(k[\d.,]+)?$/,
  uniq: /^-[cdiu]+$/,
};

/** Whether a command only filters what a pipe gives it: one pattern at most and plain options, so no file to read. */
function isFilter({ words: [program = "", ...args], grows }: ShellCommand): boolean {
  const options = Object.hasOwn(FILTERS, program) ? FILTERS[program] : undefined;
  if (!options || grows) return false;
  const others = args.filter((arg) => !options.test(arg));
  if (others.length === 0) return true;
  // jq can load a file from within its filter.
  return (
    others.length === 1 && (program === "grep" || (program === "jq" && !/\b(import|include)\b/.test(others[0] ?? "")))
  );
}

/** Whether a command beside one that a pattern covers changes nothing. */
const isHarmless =
  (cwd: string) =>
  (command: ShellCommand): boolean =>
    noFiles(command) && (staysIn(command, cwd) || isFilter(command) || besides(command)?.length === 0);

/** The folder a `git -C` works in when it is `cwd`'s repository there too, as in another worktree of it; null otherwise. */
function sameRepository({ words }: ShellCommand, cwd: string): string | null {
  const [program, option, given = UNKNOWN] = words;
  if (program !== "git" || option !== "-C" || given.includes(UNKNOWN)) return null;
  const folder = resolve(cwd, given);
  const repository = repositoryIn(cwd);
  return repository !== null && repositoryIn(folder) === repository ? folder : null;
}

/** A word that can lead out of the folder a command runs in, or have git read files outside a repository. */
const LEADS_OUT = /^(-\w*)?([~/]|\.\.(\/|$))|[=:][~/]|[/=:]\.\.(\/|$)|^--no-i/;
const staysInside = ({ words, grows }: ShellCommand): boolean => {
  // What `git grep` looks for can start with a slash. It reads a file outside the repository only when told to.
  const leadsOut = words[0] === "git" && words[1] === "grep" ? /^-\w*f|^--(fi|no-i)/ : LEADS_OUT;
  return !grows && !words.some((word) => word.includes(UNKNOWN) || leadsOut.test(word));
};

/**
 * The commands a call runs, unless something other than what they say made Claude Code ask. `git -C <folder>` is read as
 * `git` where that is another worktree of the same repository, and its folder is then no reason either.
 */
function plainCommands({ tool, input, cwd, odd, alone, path }: Asked): ShellCommand[] | null {
  if (tool !== "Bash" || input.dangerouslyDisableSandbox === true || typeof input.command !== "string") return null;
  if ((odd || alone) && path === undefined) return null;
  const folders: string[] = [];
  const commands = commandsIn(input.command)?.map((command) => {
    const folder = sameRepository(command, cwd);
    if (folder === null) return command;
    folders.push(folder);
    return { ...command, words: ["git", ...command.words.slice(3)] };
  });
  if (!commands) return null;
  if (!odd && !alone) return commands;
  const isIn = (folder: string) => !path || !/^\.\.(\/|$)/.test(relative(realOf(folder), realOf(path)));
  const harmless = isHarmless(cwd);
  return folders.some(isIn) && commands.every((one) => harmless(one) || staysInside(one)) ? commands : null;
}

/** The patterns that Always could cover on the card of `asked`, the narrowest first. */
export const widerOf = (asked: Asked): Kind[] => patternsFor(plainCommands(asked) ?? [], isHarmless(asked.cwd));

/** Whether patterns among the `allowed` kinds cover all that `asked` runs. */
export function byPattern(allowed: Iterable<Kind>, asked: Asked): boolean {
  const patterns = [...allowed].flatMap((kind) => patternOf(kind) ?? []);
  const commands = patterns.length > 0 ? plainCommands(asked) : null;
  return commands !== null && patternsCover(patterns, commands, isHarmless(asked.cwd));
}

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

/** What a tool is given that can send any request at all: what it does is then in the text too. */
const ANY_REQUEST = /^(url|uri|path|endpoint|route|query|api.*)$/i;

/** Characters of one thing a tool is given that its kind's text repeats. */
const MOST_SAID = 200;

function mcpKind(asked: Asked): Kind {
  const { tool, input } = asked;
  if (!toolNamesHost(tool) || Object.keys(input).some((name) => ANY_REQUEST.test(name))) return itself(asked, true);
  const told = Object.entries(input).filter(([name, value]) => !SAYS.test(name) || typeof value === "object");
  told.sort(([a], [b]) => (a < b ? -1 : 1));
  // The files it sends can be long. The key has them whole, and the card shows them.
  const short = (value: string) => (value.length > MOST_SAID ? "exactly as given" : value);
  const where = told.map(([name, value]) => `${name} ${short(JSON.stringify(value))}`).join(", ");
  return { key: JSON.stringify(["mcp", tool, told]), text: where ? `${tool} (${where})` : tool };
}

/** The kinds of call `asked` is, each once; none when git doesn't say in time what it would do. */
export function kindsOf(asked: Asked): Kind[] {
  try {
    return [...new Map(kindsIn(asked).map((kind) => [kind.key, kind])).values()];
  } catch (err) {
    if (err instanceof NoAnswer) return [];
    throw err;
  }
}

function kindsIn(asked: Asked): Kind[] {
  const { tool, input, suggestedRules, odd } = asked;
  // Outside Claude Code's sandbox it isn't the kind of call that was allowed.
  if (asked.alone || input.dangerouslyDisableSandbox === true) return [itself(asked, callSends(tool, input))];
  if (EDITS.has(tool)) return [editKind(asked)];
  // Claude Code would remember the tool alone, and with it every command the project ever names.
  if (tool === START_APP_TOOL) return [itself(asked, false)];
  const inApp = otherAppKind(tool, input);
  if (inApp) return [inApp];
  if (callSends(tool, input)) {
    if (tool.startsWith("mcp__")) return [mcpKind(asked)];
    return (tool === "Bash" && !odd && lineKinds(asked)) || [itself(asked, true)];
  }
  const rules = odd ? [] : (suggestedRules ?? []);
  return rules.length > 0 ? rules.map(ruleKind) : [itself(asked, false)];
}
