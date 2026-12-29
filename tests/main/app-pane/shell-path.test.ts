import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { shellPath } from "../../../src/main/app-pane/shell-path.js";

/** A shell whose own files do `first` as it starts. */
function shell(first: string): string {
  const file = join(mkdtempSync(join(tmpdir(), "shell-path-")), "shell");
  writeFileSync(file, `#!/bin/sh\n${first}\nPATH=/opt/tools/bin:$PATH\neval "$2"\n`);
  chmodSync(file, 0o755);
  return file;
}

it("reads the PATH past what the shell prints, and doesn't wait for what it leaves running", async () => {
  expect(await shellPath(shell("echo Welcome; sleep 30 &"))).toBe(`/opt/tools/bin:${process.env.PATH}`);
});

it("says when the shell gives none", async () => {
  await expect(shellPath(shell("exit 1"))).rejects.toThrow("didn't say its PATH");
  await expect(shellPath("/no/such/shell")).rejects.toThrow("ENOENT");
});
