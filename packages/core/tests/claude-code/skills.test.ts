import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { skillsIn } from "../../src/claude-code/skills.js";

it("lists the skills you can start by their folders, with what each says it does", () => {
  const dir = mkdtempSync(join(tmpdir(), "skills-"));
  const add = (name: string, text: string) => {
    mkdirSync(join(dir, name));
    writeFileSync(join(dir, name, "SKILL.md"), text);
  };
  add("team-review", "---\r\nname: review\r\ndescription: >-\r\n  The team's\r\n  rules\r\n---\r\n");
  add("colon", "---\ndescription: Use it: always\n---\n");
  add("plain", "No frontmatter");
  add("for-claude", "---\nuser-invocable: false\n---\n");
  mkdirSync(join(dir, "empty"));
  expect(skillsIn(dir)).toEqual([
    { name: "colon", description: "Use it: always" },
    { name: "plain", description: "" },
    { name: "team-review", description: "The team's rules" },
  ]);
  expect(skillsIn(join(dir, "nowhere"))).toEqual([]);
});
