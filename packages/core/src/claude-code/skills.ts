// The skills in a folder's or your own `.claude/skills`, as the `/` menu has them. Claude Code follows links there too.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fieldsOf } from "./frontmatter.js";

/** `name`: its folder's, which starts it also where its frontmatter gives it another. */
export type SkillFile = { name: string; description: string };

/** The skills in `dir` that you can start with `/`, by name; none when there is no such folder. Throws what can't be read. */
export function skillsIn(dir: string): SkillFile[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .sort()
    .flatMap((name) => {
      const file = join(dir, name, "SKILL.md");
      if (!existsSync(file)) return [];
      const text = readFileSync(file, "utf8").replace(/\r\n?/g, "\n");
      const read = fieldsOf(text);
      const fields = typeof read === "object" && read !== null ? (read as Record<string, unknown>) : {};
      if (fields["user-invocable"] === false) return [];
      return [{ name, description: typeof fields.description === "string" ? fields.description.trim() : "" }];
    });
}
