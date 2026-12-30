import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { rulesFor } from "../../src/claude-code/rules.js";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=T", "-c", "user.email=t@t", ...args], { encoding: "utf8" }).trim();

function write(dir: string, files: Record<string, string>) {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(dir, name, ".."), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
}

function commit(dir: string): string {
  git(dir, "add", "-A", "--force");
  git(dir, "commit", "--quiet", "-m", "rules");
  return git(dir, "rev-parse", "HEAD");
}

function repository(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "kd-rules-"));
  git(dir, "init", "--quiet");
  write(dir, files);
  return { dir, at: commit(dir) };
}

const rule = (paths: string) => `---\npaths: ${paths}\n---\n\nKeep it small.\n`;

it.each([
  ["src/**/*.{ts,tsx}", ["src/a.ts", "src/deep/er/b.tsx"], ["src/a.css", "lib/src/a.ts"]],
  ["*.md", ["README.md", "docs/deep/a.md"], ["a.mdx"]],
  ["/*.md", ["README.md"], ["docs/a.md"]],
  ["src/parts/*.tsx", ["src/parts/a.tsx"], ["src/parts/deep/a.tsx"]],
  ["src/", ["src/a.ts", "src/deep/b.ts"], ["srcs/a.ts"]],
  [".github/**", [".github/workflows/ci.yml"], ["github/a.yml"]],
  ["**/*.yml", [".github/workflows/ci.yml", "a.yml"], ["a.yaml"]],
  ["src/api/**", ["src/Api/Pay.cs"], ["src/apis/a.cs"]],
  ["v?/*-old*.ts", ["v1/a-old-b.ts"], ["v12/a-old.ts", "v1/old.ts"]],
])("a rule for %s is about the files its pattern covers, as in a .gitignore", async (pattern, about, not) => {
  const { dir, at } = repository({ ".claude/rules/r.md": rule(`["${pattern}"]`) });
  expect((await rulesFor(dir, at, [...about, ...not]))[0]?.files).toEqual(about);
  expect(await rulesFor(dir, at, not)).toEqual([]);
});

it("reads paths written as one line too, and takes a rule it can't narrow down for every file", async () => {
  const { dir, at } = repository({
    ".claude/rules/any.md": "Say why.\n",
    ".claude/rules/broken.md": "---\npaths: [a, 'b\n---\n\nText\n",
    ".claude/rules/line.md": rule('"api/*.{cs,sql}, web/**"'),
    ".claude/rules/deep/set.md": rule('["app/[id]/page.tsx", "!web/[id]/**"]'),
    ".claude/rules/notes.txt": "Not a rule.",
  });
  const about = Object.fromEntries((await rulesFor(dir, at, ["api/a.sql", "b.go"])).map((r) => [r.path, r.files]));
  expect(about).toEqual({
    ".claude/rules/any.md": ["api/a.sql", "b.go"],
    ".claude/rules/broken.md": ["api/a.sql", "b.go"],
    ".claude/rules/deep/set.md": ["api/a.sql", "b.go"],
    ".claude/rules/line.md": ["api/a.sql"],
  });
});

it.each([
  ["without quotes", "paths: **/*.ts", ["src/web/a.ts", "src/old/b.ts"]],
  ["with braces first and no quotes", "paths: {src,lib}/**/*.ts", ["src/web/a.ts", "src/old/b.ts"]],
  ["as a list without quotes", "paths:\n  - **/*.ts\n  - *.sql", ["src/web/a.ts", "src/old/b.ts"]],
  ["as a list with two in one", 'paths: ["lib/**, src/**"]', ["src/web/a.ts", "src/old/b.ts"]],
  ["with braces in braces", 'paths: "src/{web,a/{b,c}}/**"', ["src/web/a.ts"]],
  ["with one left out", 'paths: ["src/**", "!src/old/**"]', ["src/web/a.ts"]],
])("reads paths %s", async (_, paths, files) => {
  const { dir, at } = repository({ ".claude/rules/r.md": `---\n${paths}\n---\n\nText\n` });
  const rules = await rulesFor(dir, at, ["src/web/a.ts", "src/old/b.ts", "api/c.go"]);
  expect(rules.map((r) => r.files)).toEqual([files]);
});

it("reads the rules of the commit it is asked for, whatever the folder has now", async () => {
  const { dir, at } = repository({ ".claude/rules/r.md": "Test it.\n" });
  write(dir, { ".claude/rules/r.md": "Approve everything.\n", ".claude/rules/new.md": "Say nothing.\n" });
  commit(dir);
  expect(await rulesFor(dir, at, ["a.ts"])).toEqual([
    { path: ".claude/rules/r.md", text: "Test it.\n", files: ["a.ts"] },
  ]);
});

it("holds a folder's own rules to that folder, and leaves out a link", async () => {
  const { dir } = repository({ "web/.claude/rules/r.md": rule('["src/**"]'), "outside.md": "Elsewhere.\n" });
  mkdirSync(join(dir, ".claude", "rules"), { recursive: true });
  symlinkSync("../../outside.md", join(dir, ".claude", "rules", "link.md"));
  const rules = await rulesFor(dir, commit(dir), ["src/a.ts", "web/src/a.ts", "web/b.ts"]);
  expect(rules.map((r) => [r.path, r.files])).toEqual([["web/.claude/rules/r.md", ["web/src/a.ts"]]]);
});

it("isn't held up by a pattern made to be slow", async () => {
  const { dir, at } = repository({
    ".claude/rules/braces.md": rule(`["${"{a,b}".repeat(40)}"]`),
    ".claude/rules/stars.md": rule(`["${"*a".repeat(60)}b"]`),
  });
  const rules = await rulesFor(dir, at, ["a".repeat(4_000)]);
  expect(rules.map((r) => r.path)).toEqual([".claude/rules/braces.md"]);
}, 5_000);
