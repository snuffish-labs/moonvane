import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseStartArg } from "../../../src/main/sessions/main-sessions.js";
import { providersStatus } from "../../../src/main/settings/provider-status.js";
import { changeOf, DEFAULT_SETTINGS, readSettings } from "../../../src/shared/settings.js";

describe("providersStatus", () => {
  it("reports both Claude and Antigravity as installed and signed in when ready", async () => {
    const status = await providersStatus({
      env: { PATH: "/usr/local/bin", MOONVANE_CLAUDE: "/usr/local/bin/claude" },
      home: "/home/sam",
      exists: (p) => p === "/usr/local/bin/claude",
      signIn: () => ({ token: "sk-ant-oat01-example-token-value" }),
      checkAgy: async () => ({
        installed: true,
        path: "/home/sam/.local/bin/agy",
        version: "0.4.2",
        signedIn: true,
        detail: "Signed in via Antigravity CLI",
      }),
    });
    expect(status).toEqual([
      { id: "claude", name: "Claude", installed: true, signedIn: true },
      { id: "antigravity", name: "Antigravity", installed: true, signedIn: true, version: "0.4.2" },
    ]);
  });

  it("reports missing CLIs and signed-out states with actionable errors", async () => {
    const missing = await providersStatus({
      env: { PATH: "" },
      home: "/home/sam",
      exists: () => false,
      signIn: () => {
        throw new Error("No Claude subscription token saved.");
      },
      checkAgy: async () => ({
        installed: false,
        path: null,
        version: null,
        signedIn: false,
        detail: "Antigravity CLI (`agy`) is not installed.",
      }),
    });
    expect(missing).toEqual([
      { id: "claude", name: "Claude", installed: false, signedIn: false, error: "Claude Code is not installed." },
      {
        id: "antigravity",
        name: "Antigravity",
        installed: false,
        signedIn: false,
        error: "Antigravity CLI (`agy`) is not installed.",
      },
    ]);

    const signedOut = await providersStatus({
      env: { MOONVANE_CLAUDE: "/bin/claude" },
      home: "/home/sam",
      exists: (p) => p === "/bin/claude",
      signIn: () => {
        throw new Error("No Claude subscription token saved.");
      },
      checkAgy: async () => ({
        installed: true,
        path: "/usr/local/bin/agy",
        version: "0.4.2",
        signedIn: false,
        detail: "Run `agy auth login` in a terminal to sign in.",
      }),
    });
    expect(signedOut).toEqual([
      {
        id: "claude",
        name: "Claude",
        installed: true,
        signedIn: false,
        error: "No Claude subscription token saved.",
      },
      {
        id: "antigravity",
        name: "Antigravity",
        installed: true,
        signedIn: false,
        version: "0.4.2",
        error: "Run `agy auth login` in a terminal to sign in.",
      },
    ]);
  });

  it("captures unexpected errors from checkAgy without throwing", async () => {
    const status = await providersStatus({
      env: { MOONVANE_CLAUDE: "/bin/claude" },
      home: "/home/sam",
      exists: (p) => p === "/bin/claude",
      signIn: () => ({ token: "sk-ant-oat01-example-token-value" }),
      checkAgy: async () => {
        throw new Error("spawn EACCES");
      },
    });
    expect(status[1]).toEqual({
      id: "antigravity",
      name: "Antigravity",
      installed: false,
      signedIn: false,
      error: "spawn EACCES",
    });
  });
});

describe("defaultProvider setting and session:start provider validation", () => {
  it("defaults to claude, persists antigravity, and rejects unknown providers", async () => {
    const dir = mkdtempSync(join(tmpdir(), "moonvane-provider-settings-"));
    const file = join(dir, "settings.json");

    expect((await readSettings(file)).defaultProvider).toBe("claude");

    writeFileSync(file, JSON.stringify({ defaultProvider: "antigravity" }));
    expect((await readSettings(file)).defaultProvider).toBe("antigravity");

    writeFileSync(file, JSON.stringify({ defaultProvider: "codex" }));
    await expect(readSettings(file)).rejects.toThrow("Default provider must be one of claude, antigravity");

    expect(changeOf("defaultProvider", "antigravity", DEFAULT_SETTINGS)).toEqual({ defaultProvider: "antigravity" });
    expect(changeOf("defaultProvider", "claude", DEFAULT_SETTINGS)).toEqual({ defaultProvider: "claude" });
    expect(() => changeOf("defaultProvider", "invalid", DEFAULT_SETTINGS)).toThrow(
      "Default provider must be one of claude, antigravity",
    );
  });

  it("validates optional provider on session:start arguments", () => {
    expect(parseStartArg({ cwd: "/repo" }).provider).toBeUndefined();
    expect(parseStartArg({ cwd: "/repo", provider: null }).provider).toBeUndefined();
    expect(parseStartArg({ cwd: "/repo", provider: "claude" }).provider).toBe("claude");
    expect(parseStartArg({ cwd: "/repo", provider: "antigravity" }).provider).toBe("antigravity");
    expect(() => parseStartArg({ cwd: "/repo", provider: "codex" })).toThrow(
      "A session's provider must be claude or antigravity",
    );
  });
});
