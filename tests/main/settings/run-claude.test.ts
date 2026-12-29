import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runClaude } from "../../../src/main/settings/run-claude.js";

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "run-claude-"));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(folder, { recursive: true, force: true });
});

/** Has a small script stand in for Claude Code. */
function claudeIs(script: string) {
  const file = join(folder, "claude");
  writeFileSync(file, `#!${process.execPath}\n${script}`);
  chmodSync(file, 0o755);
  vi.stubEnv("MOONVANE_CLAUDE", file);
}

const run = runClaude(() => process.env);

describe("runClaude", () => {
  it("gives all it wrote, also a long list of plugins, and hands it what comes on stdin", async () => {
    claudeIs('process.stdin.on("data", (d) => process.stdout.write(String(d).repeat(3_000_000)));');
    expect((await run([], folder, "ab")).length).toBe(6_000_000);
  });

  it("rejects with what Claude Code said, also when it ended before it read its input", async () => {
    claudeIs('process.stderr.write("\\u00d7 Not there\\n"); process.exit(1);');
    await expect(run([], folder, "x".repeat(1_000_000))).rejects.toThrow(/^Not there$/);
  });
});
