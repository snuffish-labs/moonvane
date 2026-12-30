// What a folder's skills, agents and commands can run or allow by themselves: their frontmatter can hold hooks, MCP
// servers and tools Claude needn't ask for. The rest of such a file is instructions, which run under the user's own
// permissions (decision 0011).

import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { parse } from "yaml";

/**
 * The fields that neither run nor allow anything, as Claude Code 2.1.358 documents them for skills, commands and agents.
 * Any other one counts, also one that a later Claude Code adds.
 */
const HARMLESS = new Set([
  "name",
  "description",
  "when_to_use",
  "argument-hint",
  "arguments",
  "disable-model-invocation",
  "user-invocable",
  "model",
  "effort",
  "context",
  "agent",
  "background",
  "paths",
  "metadata",
  "license",
  "compatibility",
  "tools",
  "maxTurns",
  "autoCompactWindow",
  "skills",
  "memory",
  "omitClaudeMd",
  "isolation",
  "color",
]);

/**
 * A file that runs or allows something: its path from the folder it is in, and the text that does. With `failed` it
 * couldn't be read, and `text` says why: Claude Code may still load it.
 */
type SkillSettings = { file: string; text: string; failed?: true };

/** What is between the `---` lines. One that isn't closed as it should be goes on to the last `---` there is. */
export function frontmatterOf(words: string): string {
  const [opening] = /^\s*---[^\S\n]*\n/.exec(words) ?? [];
  if (opening === undefined) return "";
  const rest = words.slice(opening.length);
  const end = rest.search(/^---[^\S\n]*$/m);
  return rest.slice(0, end === -1 ? Math.max(rest.lastIndexOf("---"), 0) : end);
}

/**
 * The lines of a file's frontmatter but those of harmless fields; "" for none. They are read as text, so that nothing a
 * YAML parser reads another way than Claude Code's slips by: a line that isn't plainly a harmless field's counts.
 */
function countedLines(words: string): string {
  let counts = true;
  const counted = frontmatterOf(words.replace(/\r\n?/g, "\n"))
    .split("\n")
    .filter((line) => {
      if (line.trim() === "") return false;
      // An indented line, a list's item and a comment go on with the field above them.
      if (!/^(\s|- |-$|#)/.test(line)) counts = !HARMLESS.has(/^([\w-]+)\s*:(\s|$)/.exec(line)?.[1] ?? "");
      return counts;
    });
  return counted.join("\n");
}

const isJson = (file: string): boolean => /\.json$/i.test(file);
export const isFolder = (path: string): boolean => statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;

/** The files in `dir` that `kind` fits, through links too, by their paths from there. A link back up isn't followed. */
function filesIn(dir: string, kind: RegExp, above: readonly string[] = []): string[] {
  const real = realpathSync(dir);
  if (above.includes(real)) return [];
  return readdirSync(dir)
    .sort()
    .flatMap((name) => {
      const path = join(dir, name);
      if (isFolder(path)) return filesIn(path, kind, [...above, real]).map((file) => `${name}/${file}`);
      return kind.test(name) ? [name] : [];
    });
}

/**
 * The files that load from `dir`, a `.claude/skills`, `.claude/agents` or `.claude/commands`. A skill is its `SKILL.md`,
 * and what is beside it is only read, unless it is a plugin too: its hooks and servers are then in JSON files.
 */
function loadedFrom(dir: string): string[] {
  if (basename(dir) !== "skills") return filesIn(dir, /\.md$/i);
  return readdirSync(dir)
    .sort()
    .filter((name) => isFolder(join(dir, name)))
    .flatMap((name) => {
      const skill = join(dir, name);
      const files = existsSync(join(skill, ".claude-plugin"))
        ? filesIn(skill, /\.(md|json)$/i)
        : readdirSync(skill).filter((file) => /^skill\.md$/i.test(file));
      return files.map((file) => `${name}/${file}`);
    });
}

/** Those of `dir`'s files that run or allow something. */
export function skillSettingsIn(dir: string): SkillSettings[] {
  const failed = (file: string, err: unknown): SkillSettings[] => [
    { file, text: err instanceof Error ? err.message : String(err), failed: true },
  ];
  try {
    return loadedFrom(dir).flatMap((file) => {
      try {
        const words = readFileSync(join(dir, file), "utf8");
        const text = isJson(file) ? words : countedLines(words);
        return text === "" ? [] : [{ file, text }];
      } catch (err) {
        return failed(file, err);
      }
    });
  } catch (err) {
    return failed("", err);
  }
}

/** The fields in one's text, for the trust card. Throws when it couldn't be read, or they can't. */
export function fieldsOf({ file, text, failed }: SkillSettings): unknown {
  if (failed) throw new Error(text);
  return isJson(file) ? JSON.parse(text) : parse(text, { logLevel: "error" });
}
