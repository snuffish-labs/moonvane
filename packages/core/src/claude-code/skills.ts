// The skills in a folder's or your own `.claude/skills`, as the `/` menu has them. Claude Code follows links there too.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fieldsOf } from "./frontmatter.js";

/** `name`: its folder's, which starts it also where its frontmatter gives it another. */
export type SkillFile = { name: string; description: string };

/** The fields of a skill's file. */
function skillFields(file: string): Record<string, unknown> {
  const read = fieldsOf(readFileSync(file, "utf8").replace(/\r\n?/g, "\n"));
  return typeof read === "object" && read !== null ? (read as Record<string, unknown>) : {};
}

/** `folder` and those above it up to the top of its checkout, where Claude Code looks for project skills. */
function upToCheckout(folder: string): string[] {
  const folders = [folder];
  for (let at = folder; !existsSync(join(at, ".git")); folders.push(at)) {
    if (dirname(at) === at) return [folder];
    at = dirname(at);
  }
  return folders;
}

/**
 * The rules in the `allowed-tools` of the skill `name`, such as `Bash(git:*)`: of your own one, which Claude Code runs of two
 * with one name, else of the one a session in `folder` has, unless that is null. Throws what can't be read.
 */
export function skillRules(name: string, folder: string | null): string[] {
  const file = [homedir(), ...(folder === null ? [] : upToCheckout(folder))]
    .map((root) => join(root, ".claude", "skills", name, "SKILL.md"))
    .find((one) => existsSync(one));
  const given = file === undefined ? [] : [skillFields(file)["allowed-tools"]].flat();
  return given.flatMap((one) => (typeof one === "string" ? (one.match(/[\w-]+(\([^)]*\))?/g) ?? []) : []));
}

/** The skills in `dir` that you can start with `/`, by name; none when there is no such folder. Throws what can't be read. */
export function skillsIn(dir: string): SkillFile[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .sort()
    .flatMap((name) => {
      const file = join(dir, name, "SKILL.md");
      if (!existsSync(file)) return [];
      const fields = skillFields(file);
      if (fields["user-invocable"] === false) return [];
      return [{ name, description: typeof fields.description === "string" ? fields.description.trim() : "" }];
    });
}
