import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { modelWindows } from "../../src/session/model-windows.js";

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "windows-"));
  vi.stubEnv("HOME", home);
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true, force: true });
});

describe("modelWindows", () => {
  it("gives the next process each model's window, and says when the file is broken", () => {
    const onError = vi.fn();
    const haiku = { max: 400_000, autoCompact: 367_000 };
    expect(modelWindows(onError).of("haiku")).toBeNull();
    modelWindows(onError).keep("haiku", haiku);
    modelWindows(onError).keep("opus", { max: 1_000_000, autoCompact: null });
    expect(modelWindows(onError).of("haiku")).toEqual(haiku);
    expect(onError).not.toHaveBeenCalled();
    const file = join(home, ".moonvane", "model-windows.json");
    writeFileSync(file, "{");
    expect(modelWindows(onError).of("haiku")).toBeNull();
    modelWindows(onError).keep("haiku", haiku);
    expect(onError).toHaveBeenCalledTimes(2);
    expect(readFileSync(file, "utf8")).toBe("{");
  });
});
