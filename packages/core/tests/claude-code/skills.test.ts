import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { skillRules, skillsIn } from "../../src/claude-code/skills.js";

afterEach(() => void vi.unstubAllEnvs());

it("reads the rules a skill allows itself, however they are written, from your own of two with one name", () => {
  const [home, folder] = ["home-", "folder-"].map((name) => mkdtempSync(join(tmpdir(), name))) as [string, string];
  vi.stubEnv("HOME", home);
  const add = (root: string, name: string, rules: string) => {
    mkdirSync(join(root, ".claude/skills", name), { recursive: true });
    writeFileSync(join(root, ".claude/skills", name, "SKILL.md"), `---\nallowed-tools: ${rules}\n---\n`);
  };
  add(folder, "commas", "Read, Bash(git:*), Bash(npm run check *), mcp__ado__get_pull");
  add(folder, "list", "\n  - Read\n  - Bash(git diff:*)");
  add(folder, "none", "");
  add(folder, "both", "Bash(rm:*)");
  add(home, "both", "Read Bash(git log:*)");
  expect(skillRules("commas", folder)).toEqual(["Read", "Bash(git:*)", "Bash(npm run check *)", "mcp__ado__get_pull"]);
  expect(skillRules("list", folder)).toEqual(["Read", "Bash(git diff:*)"]);
  expect(skillRules("none", folder)).toEqual([]);
  expect(skillRules("both", folder)).toEqual(["Read", "Bash(git log:*)"]);
  const below = join(folder, "packages/shop");
  mkdirSync(below, { recursive: true });
  expect(skillRules("list", below)).toEqual([]);
  mkdirSync(join(folder, ".git"));
  expect(skillRules("list", below)).toEqual(["Read", "Bash(git diff:*)"]);
  // A folder you don't trust is no folder to read rules from.
  expect(skillRules("list", null)).toEqual([]);
  expect(skillRules("nowhere", folder)).toEqual([]);
});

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
