import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const hook = resolve(import.meta.dirname, "../../scripts/hooks/check-before-stop.mjs");
const repos: string[] = [];

/** A repo with an uncommitted file whose typecheck and lint are the given scripts, and a copy of the hook in it. */
function repo(scripts: { typecheck: string; lint: string }) {
  const root = mkdtempSync(join(tmpdir(), "stop-hook-"));
  repos.push(root);
  mkdirSync(join(root, "scripts", "hooks"), { recursive: true });
  copyFileSync(hook, join(root, "scripts", "hooks", "check-before-stop.mjs"));
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "fixture", private: true, scripts }));
  writeFileSync(join(root, "changed.ts"), "export {};\n");
  spawnSync("git", ["init", "-q"], { cwd: root });
  return root;
}

function stop(root: string) {
  return spawnSync("node", [join(root, "scripts", "hooks", "check-before-stop.mjs")], {
    cwd: root,
    input: "{}",
    encoding: "utf8",
  });
}

afterEach(() => {
  for (const root of repos.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("check-before-stop", () => {
  // Issue 2140: Biome's warnings outgrew execSync's 1 MB buffer, and the overflow read as a failed lint.
  it("lets the turn end when typecheck and lint pass with more than a megabyte of output", () => {
    const loud = "node -e \"process.stdout.write('w'.repeat(2e6))\"";
    const result = stop(repo({ typecheck: "node -e 0", lint: loud }));
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
  });

  it("stops the turn and shows the output when lint fails", () => {
    const failing = "node -e \"console.log('lint/style/useConst at changed.ts'); process.exit(1)\"";
    const result = stop(repo({ typecheck: "node -e 0", lint: failing }));
    expect(result.status).toBe(2);
    expect(result.stderr).toContain("lint/style/useConst at changed.ts");
  });
});
