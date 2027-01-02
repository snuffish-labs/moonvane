import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { installOf, keptModels } from "../../../src/main/settings/kept-models.js";

const HOUR = 3_600_000;
const OPUS = { value: "opus", resolvedModel: "claude-opus-5-6", displayName: "Opus", description: "" };

/** Launches of MoonVane that share a profile. */
function profile() {
  const file = join(mkdtempSync(join(tmpdir(), "moonvane-models-")), "models.json");
  const at: { now: number; install: string | null } = { now: 1_000_000, install: "claude 1" };
  const ask = vi.fn(async () => [OPUS]);
  const warn = vi.fn();
  const launch = () => keptModels({ file, install: () => at.install, ask, warn, now: () => at.now });
  return { file, at, ask, warn, launch };
}

describe("keptModels", () => {
  it("asks a Claude Code once, also over launches, until a day has passed", async () => {
    const { file, at, ask, launch } = profile();
    const first = launch();
    expect(await Promise.all([first.get(), first.get()])).toEqual([[OPUS], [OPUS]]);
    // The file is written behind the answer.
    await vi.waitFor(() => expect(existsSync(file)).toBe(true));
    at.now += 23 * HOUR;
    const later = launch();
    expect(await later.get()).toEqual([OPUS]);
    expect(ask).toHaveBeenCalledTimes(1);
    at.now += 2 * HOUR;
    await later.get();
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it("asks again for another Claude Code, and once who pays changed", async () => {
    const { file, at, ask, launch } = profile();
    await launch().get();
    await vi.waitFor(() => expect(existsSync(file)).toBe(true));
    at.install = "claude 2";
    const updated = launch();
    await updated.get();
    expect(ask).toHaveBeenCalledTimes(2);
    updated.forget();
    await updated.get();
    expect(ask).toHaveBeenCalledTimes(3);
  });

  it("keeps nothing for the next launch when it can't tell whose list it is", async () => {
    const { file, at, ask, launch } = profile();
    at.install = null;
    const models = launch();
    await models.get();
    await models.get();
    expect(ask).toHaveBeenCalledTimes(1);
    await launch().get();
    expect(ask).toHaveBeenCalledTimes(2);
    expect(existsSync(file)).toBe(false);
  });

  it("asks when the file can't be read, says so, and doesn't keep a failure", async () => {
    const { file, ask, warn, launch } = profile();
    writeFileSync(file, "{");
    ask.mockRejectedValueOnce(new Error("no answer"));
    const models = launch();
    await expect(models.get()).rejects.toThrow("no answer");
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("models.json"));
    expect(await models.get()).toEqual([OPUS]);
  });

  it("scopes cached model lists by provider and reads legacy claude entries", async () => {
    const { file, at, warn } = profile();
    const GEMINI = { value: "gemini-neon", resolvedModel: "gemini-neon", displayName: "Gemini Neon", description: "" };
    writeFileSync(file, JSON.stringify({ at: at.now, claude: "claude 1", models: [OPUS] }));
    const askClaude = vi.fn(async () => [OPUS]);
    const claude = keptModels({
      file,
      provider: "claude",
      install: () => "claude 1",
      ask: askClaude,
      warn,
      now: () => at.now,
    });
    expect(await claude.get()).toEqual([OPUS]);
    expect(askClaude).not.toHaveBeenCalled();

    const askAgy = vi.fn(async () => [GEMINI]);
    const agy = keptModels({
      file,
      provider: "antigravity",
      install: () => "claude 1",
      ask: askAgy,
      warn,
      now: () => at.now,
    });
    expect(await agy.get()).toEqual([GEMINI]);
    expect(askAgy).toHaveBeenCalledTimes(1);
  });
});

it("tells one install of Claude Code from the next by its file", () => {
  const folder = mkdtempSync(join(tmpdir(), "moonvane-install-"));
  // A script needs no permission to run: the SDK starts it with Node.
  writeFileSync(join(folder, "claude"), "", { mode: 0o644 });
  expect(installOf("claude", folder)).toBe(installOf(join(folder, "claude")));
  expect(installOf("claude", join(folder, "none"))).toBeNull();
});
