import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "../..");
const folders: string[] = [];

/** A git repository with the given files and this repository's own config file for the linter. */
function repo(config: string, files: Record<string, string>): string {
  const folder = mkdtempSync(join(tmpdir(), "lint-output-"));
  folders.push(folder);
  copyFileSync(join(root, config), join(folder, config));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), content);
  }
  execFileSync("git", ["init", "-q"], { cwd: folder });
  return folder;
}

/** Runs the part of the `lint:code` or `lint:docs` script that starts with `tool`, as npm would. */
function run(tool: string, script: "lint:code" | "lint:docs", cwd: string) {
  const { scripts } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const command = String(scripts[script])
    .split(" && ")
    .find((part) => part.startsWith(tool));
  const result = spawnSync(join(root, "node_modules/.bin", String(command)), { cwd, shell: true, encoding: "utf8" });
  return { status: result.status, output: result.stdout + result.stderr };
}

afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

describe("npm run lint", () => {
  // The Stop hook hands this output to an agent, which sees only its start: over 1 MB of warnings hid the error.
  it("shows the error that fails it, and none of the warnings", () => {
    const folder = repo("biome.json", {
      "src/warns.ts": 'export const greeting = (name: string) => "Hello " + name;\n',
      "src/fails.ts": "export const same = (value: any) => value;\n",
    });
    const { status, output } = run("biome", "lint:code", folder);
    expect(status).toBe(1);
    expect(output).toContain("noExplicitAny");
    expect(output).not.toContain("useTemplate");
  });

  it("leaves out the handoffs MoonVane writes, which git ignores", () => {
    const badPage = "# One\n\n# Two\n";
    const folder = repo(".markdownlint-cli2.jsonc", { "docs/handoffs/plan/1-to-2.md": badPage });
    expect(run("markdownlint-cli2", "lint:docs", folder).status).toBe(0);
    writeFileSync(join(folder, "docs/page.md"), badPage);
    expect(run("markdownlint-cli2", "lint:docs", folder).output).toContain("docs/page.md");
  });
});
