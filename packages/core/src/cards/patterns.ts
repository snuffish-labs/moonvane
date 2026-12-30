// A pattern of commands that Always can cover, such as `gh api graphql *` (plan WR2): the
// words a command starts with, and whether anything may come after them. The user picks one on a card or types it in
// Settings, and it then counts for what the pattern says, also for calls that change something.

import type { Kind } from "../protocol.js";
import { commandsIn, type ShellCommand, UNKNOWN } from "./shell-commands.js";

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

type Pattern = { words: string[]; more: boolean };

/** What a pattern's kind is kept and shown as. */
const kindOf = ({ words, more }: Pattern): Kind => ({
  key: JSON.stringify(["pattern", words, more]),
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
  const [, words, more] = JSON.parse(key) as [string, string[], boolean];
  return { words, more };
}

const covers = ({ words, more }: Pattern, { words: given, files }: ShellCommand): boolean =>
  (more ? given.length >= words.length : given.length === words.length) &&
  words.every((word, i) => word === given[i]) &&
  // It says nothing of a file that is written over.
  files.every((file) => /^&[\d-]$|^\/dev\/null$/.test(file));

/** Whether each command of `source` is one that a pattern covers, or that `harmless` lets stand beside one. */
export function patternsCover(
  patterns: readonly Pattern[],
  source: string,
  harmless: (command: ShellCommand) => boolean,
): boolean {
  if (patterns.length === 0) return false;
  const commands = commandsIn(source);
  return commands?.every((one) => patterns.some((pattern) => covers(pattern, one)) || harmless(one)) ?? false;
}

/**
 * The patterns a card offers for the one command of `source` that isn't harmless, the narrowest first: its first words, up
 * to three, and the same with one less. A program alone is never offered, since `git *` says too little.
 */
export function patternsFor(source: string, harmless: (command: ShellCommand) => boolean): Kind[] {
  const [command, another] = commandsIn(source)?.filter((one) => !harmless(one)) ?? [];
  const program = command?.words[0] ?? "";
  if (!command || another || !patternKind(program) || TAKES_TARGET.test(program.replace(/^.*\//, ""))) return [];
  const ends = command.words.findIndex((word, i) => i === 3 || !NAMES.test(word) || word.includes(UNKNOWN));
  const names = ends < 0 ? command.words : command.words.slice(0, ends);
  return [names, names.slice(0, -1)]
    .filter((words) => words.length > 1)
    .map((words) => kindOf({ words, more: true }))
    .filter((kind) => covers(patternOf(kind) as Pattern, command));
}
