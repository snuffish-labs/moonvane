// Which kinds of call Always on an approval card covers (decision 2264): a later call goes without a card when every kind
// it is was allowed. What sends something is told apart more finely than by Claude Code's own rules, where `git push *`
// covers a force push too. A call that can't be told is remembered as itself alone.

import { realpathSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import type { PermissionUpdate } from "@anthropic-ai/claude-agent-sdk";
import { branchIn, type Kind, pushKinds } from "./push-kinds.js";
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
/** Folders whose files decide what runs or is allowed, so an edit there is never just an edit. */
const GUARDED = /(^|\/)(\.git|\.claude|\.husky|\.vscode|\.idea)(\/|$)|(^|\/)(\.mcp\.json|\.gitconfig|\.gitmodules)$/i;

/** A call as itself alone. One that sends also depends on the branch it stands on. */
function itself({ tool, input, cwd }: Asked, sending: boolean): Kind {
  const { description: _said, timeout: _long, ...given } = input;
  const branch = sending ? branchIn(cwd) : null;
  const text = typeof input.command === "string" ? input.command : `${tool} ${JSON.stringify(given)}`;
  return { key: JSON.stringify(["itself", tool, given, branch]), text: branch ? `${text} (on ${branch})` : text };
}

/** Where `file` really is, also when it isn't there yet. */
function realOf(file: string): string {
  try {
    return realpathSync(file);
  } catch {
    const above = dirname(file);
    return above === file ? file : join(realOf(above), basename(file));
  }
}

function editKind(asked: Asked): Kind {
  const { input, cwd, folder } = asked;
  const given = input.file_path ?? input.notebook_path;
  if (typeof given !== "string") return itself(asked, false);
  const file = realOf(resolve(cwd, given));
  const inside = relative(realOf(folder), file);
  const outside = inside === "" || /^\.\.(\/|$)/.test(inside);
  // The folder itself can stand in one of them, as a worktree in `.claude/worktrees` does.
  const names = [outside ? file : inside, relative(folder, resolve(cwd, given))];
  if (names.some((name) => GUARDED.test(name))) return itself(asked, false);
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

/** Text that Claude writes there, which may come from a command: it says nothing of what the call does. */
const TEXT_AFTER = /^(-b|-t|-m|--body|--title|--message|--description)$/;
const hides = (words: string[]): boolean =>
  words.some((word, i) => word.includes(UNKNOWN) && !TEXT_AFTER.test(words[i - 1] ?? ""));

const GH = /^gh (pr (create|comment|edit|review|ready|merge|close|reopen)|issue (create|comment|edit|close|reopen))$/;
/** Options that make it another kind of call. */
const GH_MORE: Record<string, [RegExp, string][]> = {
  "gh pr merge": [[/^(--delete-branch|-[a-z]*d[a-z]*)$/, "--delete-branch"]],
  "gh pr close": [[/^(--delete-branch|-[a-z]*d[a-z]*)$/, "--delete-branch"]],
  "gh pr review": [
    [/^(--approve|-[a-z]*a[a-z]*)$/, "--approve"],
    [/^(--request-changes|-[a-z]*r[a-z]*)$/, "--request-changes"],
  ],
};
/** Another repository than the folder's, or past what protects it. */
const GH_ELSEWHERE = /^(-R|--repo|--admin|https?:\/\/)|^[\w.-]+\/[\w.-]+#\d+$/;

const AZ = /^az (repos pr create|boards work-item (create|update))$/;
/** Another organization or project, or a pull request that then merges by itself. */
const AZ_ELSEWHERE = /^(--org|--project|-p$|--auto-complete|--detect|--subscription)/;

/** What a command of `gh` or `az` does, for those whose words say it whole; null for any other. */
function toolLine(words: string[]): Kind | null {
  if (hides(words)) return null;
  const end = words.findIndex((word) => word.startsWith("-"));
  const plain = end < 0 ? words : words.slice(0, end);
  const gh = plain.slice(0, 3).join(" ");
  if (GH.test(gh) && !words.some((word) => GH_ELSEWHERE.test(word))) {
    const more = (GH_MORE[gh] ?? []).filter(([option]) => words.some((word) => option.test(word)));
    const text = [gh, ...more.map(([, name]) => name)].join(" ");
    return { key: JSON.stringify([text]), text };
  }
  const az = plain.join(" ");
  return AZ.test(az) && !words.some((word) => AZ_ELSEWHERE.test(word)) ? { key: JSON.stringify([az]), text: az } : null;
}

function sendKinds({ words }: ShellCommand, cwd: string): Kind[] | null {
  if (words[0] === "git" && words[1] === "push") return pushKinds(words.slice(2), cwd);
  const kind = toolLine(words);
  return kind && [kind];
}

/** Whether what it is redirected to or from is no file. */
const noFiles = ({ files }: ShellCommand): boolean => files.every((file) => /^&[\d-]$|^\/dev\/null$/.test(file));

/** Commands that can change where a push after them goes. */
const MOVES = /^(cd|pushd|popd|export|source|\.|eval)$|^git (?!(add|commit|diff|fetch|log|rev-parse|show|status)$)/;
const LOOKS = /^git (diff|log|rev-parse|show|status)$/;
const COMMITS = /^git (add|commit)$/;

/** What a command beside the one that sends is, when Claude Code didn't say: nothing for one that only looks, null when unsure. */
function besides({ words }: ShellCommand): Kind[] | null {
  const [program = "", ...args] = words;
  const named = words.slice(0, 2).join(" ");
  if (/^(echo|true|pwd)$/.test(program)) return [];
  if (COMMITS.test(named)) return [ruleKind({ toolName: "Bash", ruleContent: `${named} *` })];
  if (words.some((word) => word.includes(UNKNOWN))) return null;
  // At the end of a pipe, where they read no file.
  if (/^(cat|head|tail|wc)$/.test(program)) return args.every((arg) => /^-|^\d+$/.test(arg)) ? [] : null;
  return LOOKS.test(named) && !args.some((arg) => arg.startsWith("--output")) ? [] : null;
}

const staysIn = ({ words }: ShellCommand, cwd: string): boolean =>
  words.length === 2 && words[0] === "cd" && realOf(resolve(cwd, words[1] ?? "")) === realOf(cwd);

/** Claude Code names a rule for each part it would ask about, those that send too; null when it named none. */
function othersOf(suggestions: PermissionUpdate[] | undefined): Kind[] | null {
  const rules = rulesOf(suggestions);
  if (rules.length === 0) return null;
  return rules
    .filter((rule) => !callSends("Bash", { command: (rule.ruleContent ?? "").replace(/ \*$/, "") }))
    .map(ruleKind);
}

const moves = ({ words }: ShellCommand): boolean =>
  MOVES.test(words[0] ?? "") || MOVES.test(words.slice(0, 2).join(" "));

/** The kinds of a command line that sends; null when one of its commands can't be told. */
function lineKinds({ input, cwd, suggestions }: Asked): Kind[] | null {
  const source = String(input.command);
  const others = othersOf(suggestions);
  const kindsIn = (command: ShellCommand): Kind[] | null => {
    if (!noFiles(command)) return null;
    if (sends(command, source)) return sendKinds(command, cwd);
    if (staysIn(command, cwd)) return [];
    if (moves(command)) return null;
    return others ? [] : besides(command);
  };
  const each = commandsIn(source)?.map(kindsIn) ?? [null];
  const kinds = each.flatMap((one) => one ?? []);
  return each.includes(null) ? null : [...(others ?? []), ...kinds];
}

/** What an MCP tool is given that says where or how it sends. */
const TELLS =
  /^(owner|org|organization|project|projectId|repo|repository|repositoryId|method|action|event|state|status)$/;

function mcpKind(asked: Asked): Kind {
  const { tool, input } = asked;
  if (!toolNamesHost(tool)) return itself(asked, true);
  const told = Object.entries(input).filter(([name]) => TELLS.test(name));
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
    const rules = odd ? [] : rulesOf(suggestions);
    return rules.length > 0 ? rules.map(ruleKind) : [itself(asked, false)];
  };
  return [...new Map(kinds().map((kind) => [kind.key, kind])).values()];
}
