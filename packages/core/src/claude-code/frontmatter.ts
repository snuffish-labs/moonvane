// The frontmatter of Claude Code's own files: rules, skills, agents and commands.

import { parse } from "yaml";

/** What is between the `---` lines. One that isn't closed as it should be goes on to the last `---` there is. */
export function frontmatterOf(words: string): string {
  const [opening] = /^\s*---[^\S\n]*\n/.exec(words) ?? [];
  if (opening === undefined) return "";
  const rest = words.slice(opening.length);
  const end = rest.search(/^---[^\S\n]*$/m);
  return rest.slice(0, end === -1 ? Math.max(rest.lastIndexOf("---"), 0) : end);
}

/**
 * The fields of a rule's or a skill's frontmatter. A pattern is often written without quotes, and a star or a brace first
 * is then no YAML; nor is a description with a colon in it.
 */
export function fieldsOf(text: string): unknown {
  const front = frontmatterOf(text);
  try {
    return parse(front);
  } catch {
    const quoted = front.replace(/^(\s*(?:-|[\w-]+:)[^\S\n]+)([^\s"'[#].*)$/gm, (_, field: string, value: string) =>
      field.concat(JSON.stringify(value.trim())),
    );
    try {
      return parse(quoted);
    } catch {
      // Claude Code too takes a rule whose frontmatter it can't read as one without any.
      return null;
    }
  }
}
