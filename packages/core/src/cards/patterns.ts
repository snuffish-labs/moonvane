// A pattern of commands that Always can cover, such as `gh api graphql *` (plan WR2): the
// words a command starts with, and whether anything may come after them. The user picks one on a card or types it in
// Settings, and it then counts for what the pattern says, also for calls that change something.

import type { Kind } from "../protocol.js";
import { type ShellCommand, UNKNOWN } from "./shell-commands.js";

/** Characters in a pattern. */
const MOST = 200;
/** Words that run what follows them, or change what the next command is: a pattern of one could cover any command. */
const RUNS_OTHERS =
  /^(alias|case|declare|export|for|function|readonly|select|set|trap|typeset|until|while|builtin|busybox|command|coproc|doas|env|eval|exec|nice|nocorrect|noglob|nohup|parallel|setsid|source|stdbuf|sudo|time|timeout|watch|xargs|\.|pwsh|(a|ba|c|da|fi|k|tc|z)?sh)$/;
/** Programs whose first word says what they act on, not what they do: `rm dist *` would cover any other file too. */
const TAKES_TARGET =
  /^(awk|cat|chgrp|chmod|chown|code|cp|crontab|curl|dd|find|grep|install|kill|killall|less|ln|ls|mkdir|mongosh|mount|mv|mysql|nc|ncat|open|osascript|perl|pkill|psql|redis-cli|rg|rm|rmdir|rsync|scp|sed|sftp|shred|sqlite3|ssh|tar|tee|telnet|touch|truncate|umount|unzip|wget|xdg-open|zip)$/;
/** A word that names what a command does, rather than what it does it to. */
const NAMES = /^[a-z][\w.:-]*$/i;

/** `looks`: only for as long as git just looks, or makes something new. */
type Pattern = { words: string[]; more: boolean; looks?: true | undefined };

/** What a pattern's kind is kept and shown as. */
const kindOf = ({ words, more, looks }: Pattern): Kind => ({
  key: JSON.stringify(["pattern", words, more, ...(looks ? [looks] : [])]),
  text: [...words, ...(more ? ["*"] : [])].join(" "),
});

/** What a pattern the user typed covers; null when it says no command, or what runs any command at all. */
export function patternKind(typed: string): Kind | null {
  const text = typed.trim().replace(/\s+/g, " ");
  const more = / \*$/.test(text);
  const words = (more ? text.slice(0, -2) : text).split(" ");
  // A star elsewhere, a quote or a sign of the shell's would say something else to the shell than it does here.
  if (text === "" || text.length > MOST || !words.every((word) => /^[\w./:@=,+%^~-]+$/.test(word))) return null;
  // A setting before a command can change what it does, and the first word is what runs.
  if (words[0]?.includes("=") || RUNS_OTHERS.test(words[0]?.replace(/^.*\//, "") ?? "")) return null;
  return kindOf({ words, more });
}

/** The pattern a kind is; null for any other kind. */
export function patternOf({ key }: Kind): Pattern | null {
  if (!key.startsWith('["pattern",')) return null;
  const [, words, more, looks] = JSON.parse(key) as [string, string[], boolean, true?];
  return { words, more, looks };
}

/** Options that have git run a program, write a file or read any other one, cut short or not. */
const DOES_MORE = /^-\w*O|^--(op|ou|upl|ext|no-i)|^--e(x(ec?)?)?(=|$)/;
/**
 * Whether git only looks, or makes something new. A fetch can also write over a branch, when it says which, and
 * `ls-remote` ask any address, so neither takes a word with a colon.
 */
const onlyLooks = ({ words, grows }: ShellCommand): boolean =>
  !grows &&
  !words.some((word) => word.startsWith(UNKNOWN) || DOES_MORE.test(word)) &&
  !(/^(fetch|ls-remote)$/.test(words[1] ?? "") && words.some((word) => /^\+|:/.test(word)));

const startsWith = (words: string[], more: boolean, { words: given, files }: ShellCommand): boolean =>
  (more ? given.length >= words.length : given.length === words.length) &&
  words.every((word, i) => word === given[i]) &&
  // It says nothing of a file that is written over.
  files.every((file) => /^&[\d-]$|^\/dev\/null$/.test(file));

const covers = ({ words, more, looks }: Pattern, command: ShellCommand): boolean =>
  (!looks || onlyLooks(command)) && startsWith(words, more, command);

/** Whether each of `commands` is one that a pattern covers, or that `harmless` lets stand beside one. */
export function patternsCover(
  patterns: readonly Pattern[],
  commands: readonly ShellCommand[],
  harmless: (command: ShellCommand) => boolean,
): boolean {
  if (patterns.length === 0) return false;
  return commands.every((one) => patterns.some((pattern) => covers(pattern, one)) || harmless(one));
}

/** What git does that only looks, or makes something new: all that a skill's rule for the whole of git covers here. */
const GIT_LOOKS = [
  ...[
    "blame",
    "cat-file",
    "describe",
    "diff",
    "diff-tree",
    "fetch",
    "for-each-ref",
    "grep",
    "log",
    "ls-files",
    "ls-remote",
  ],
  ...["ls-tree", "merge-base", "range-diff", "rev-list", "rev-parse", "shortlog", "show", "show-ref", "status"],
  ...["worktree add", "worktree list"],
].map((does) => kindOf({ words: ["git", ...does.split(" ")], more: true, looks: true }));

/**
 * The commands that a rule in a skill's `allowed-tools` covers, such as `Bash(npm test:*)`. One for a program alone says
 * too little of what it lets through, so git's counts for what looks, and one of a program that takes a target for nothing.
 */
export function ruleKinds(rule: string): Kind[] {
  const kind = patternKind(/^Bash\((.+)\)$/.exec(rule)?.[1]?.replace(/:\*$/, " *") ?? "");
  const pattern = kind && patternOf(kind);
  if (!pattern) return [];
  const [program = ""] = pattern.words;
  if (!pattern.more) return [kind];
  if (/^git( -C)?$/.test(pattern.words.join(" "))) return GIT_LOOKS;
  return TAKES_TARGET.test(program.replace(/^.*\//, "")) ? [] : [kind];
}

/**
 * The patterns a card offers for the one of `commands` that isn't harmless, the narrowest first: its first words, up
 * to three, and the same with one less. A program alone is never offered, since `git *` says too little.
 */
export function patternsFor(commands: readonly ShellCommand[], harmless: (command: ShellCommand) => boolean): Kind[] {
  const [command, another] = commands.filter((one) => !harmless(one));
  const program = command?.words[0] ?? "";
  if (!command || another || !patternKind(program) || TAKES_TARGET.test(program.replace(/^.*\//, ""))) return [];
  const ends = command.words.findIndex((word, i) => i === 3 || !NAMES.test(word) || word.includes(UNKNOWN));
  const names = ends < 0 ? command.words : command.words.slice(0, ends);
  return [names, names.slice(0, -1)]
    .filter((words) => words.length > 1)
    .map((words) => kindOf({ words, more: true }))
    .filter((kind) => covers(patternOf(kind) as Pattern, command));
}
