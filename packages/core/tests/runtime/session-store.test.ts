import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  appSessionDirs,
  contractFile,
  isContractFile,
  RESULTS_LOG,
  readJsonl,
  SCREENS_LOG,
  VC_DIR,
  vcDir,
} from "../../src/runtime/session-store.js";

const temps: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "core-session-store-"));
  temps.push(dir);
  return dir;
}

afterEach(() => {
  while (temps.length) rmSync(temps.pop()!, { recursive: true, force: true });
});

describe("session-store", () => {
  it("exposes layout constants and resolves vcDir", () => {
    const root = tempDir();
    expect(VC_DIR).toBe(".visual-companion");
    expect(SCREENS_LOG).toBe("screens.jsonl");
    expect(RESULTS_LOG).toBe("results.jsonl");
    expect(vcDir(root)).toBe(resolve(root, ".visual-companion"));
  });

  it("reads a jsonl file oldest first, skipping blank, torn and non-object lines", () => {
    const file = join(tempDir(), "log.jsonl");
    writeFileSync(file, '{"a":1}\n\n[1,2]\n"text"\nnull\n{"b":2}\n{"torn":');
    expect(readJsonl(file)).toEqual([{ a: 1 }, { b: 2 }]);
  });

  it("reads a missing jsonl file as empty", () => {
    expect(readJsonl(join(tempDir(), "none.jsonl"))).toEqual([]);
  });

  it("lists app-session folders under each unique root once, ignoring files and missing roots", () => {
    const root = tempDir();
    mkdirSync(join(root, VC_DIR, "run-a"), { recursive: true });
    mkdirSync(join(root, VC_DIR, "run-b"));
    writeFileSync(join(root, VC_DIR, "last-session.json"), "{}");
    expect(appSessionDirs([root, root, join(root, "missing")]).sort()).toEqual([
      join(root, VC_DIR, "run-a"),
      join(root, VC_DIR, "run-b"),
    ]);
  });

  it("names a mockup's contract file and recognises contract filenames", () => {
    expect(contractFile("layout-v2.html")).toBe("contract-layout-v2.json");
    expect(contractFile("layout-v2")).toBe("contract-layout-v2.json");
    expect(isContractFile(contractFile("layout.html"))).toBe(true);
    expect(isContractFile("contract-layout-1.html")).toBe(false);
    expect(isContractFile("contract-.json")).toBe(false);
  });
});
