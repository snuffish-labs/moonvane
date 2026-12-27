import { lstatSync, mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  claudeChangeOf,
  readClaudeDefaults,
  readDefaultMode,
  readProjectModelSettings,
  readProjectOverrides,
  writeClaudeDefault,
} from "../../../src/main/settings/claude-settings.js";

const file = () => join(mkdtempSync(join(tmpdir(), "claude-settings-")), ".claude", "settings.json");
const home = () => mkdtempSync(join(tmpdir(), "claude-settings-"));

describe("Claude Code's defaults", () => {
  it("are unset when Claude Code has no settings file, and writing one makes its folder", async () => {
    const f = file();
    expect(await readClaudeDefaults(f)).toEqual({
      model: null,
      defaultMode: null,
      rules: { allow: [], ask: [], deny: [] },
    });
    await writeClaudeDefault(f, { model: "opus" });
    expect(JSON.parse(readFileSync(f, "utf8"))).toEqual({ model: "opus" });
    expect(statSync(f).mode & 0o777).toBe(0o600);
  });

  it("change only their own keys, keeping the rest of the file and its permissions", async () => {
    const f = join(home(), "settings.json");
    const before = {
      env: { ANTHROPIC_API_KEY: "placeholder" },
      model: "claude-opus-5-5",
      permissions: { allow: ["Bash(npm test)"], defaultMode: "bypassPermissions" },
    };
    writeFileSync(f, JSON.stringify(before), { mode: 0o600 });
    expect(await readClaudeDefaults(f)).toMatchObject({
      model: "claude-opus-5-5",
      defaultMode: "bypassPermissions",
      rules: { allow: ["Bash(npm test)"], ask: [], deny: [] },
    });
    await writeClaudeDefault(f, { defaultMode: "plan" });
    await writeClaudeDefault(f, { model: null });
    expect(JSON.parse(readFileSync(f, "utf8"))).toEqual({
      env: { ANTHROPIC_API_KEY: "placeholder" },
      permissions: { allow: ["Bash(npm test)"], defaultMode: "plan" },
    });
    expect(statSync(f).mode & 0o777).toBe(0o600);
    await writeClaudeDefault(f, { defaultMode: null });
    expect(await readClaudeDefaults(f)).toMatchObject({ model: null, defaultMode: null });
    await writeClaudeDefault(f, { removeRule: { list: "allow", rule: "Bash(npm test)" } });
    expect(JSON.parse(readFileSync(f, "utf8")).permissions).toEqual({ allow: [] });
    await expect(writeClaudeDefault(f, { removeRule: { list: "allow", rule: "Bash(npm test)" } })).rejects.toThrow(
      /is not in .* permissions.allow any more/,
    );
  });

  it("never write over a file that isn't valid settings", async () => {
    const f = join(home(), "settings.json");
    writeFileSync(f, '{"model": ');
    await expect(readClaudeDefaults(f)).rejects.toThrow(`${f}: Unexpected end of JSON input`);
    await expect(writeClaudeDefault(f, { model: "opus" })).rejects.toThrow(/JSON/);
    expect(readFileSync(f, "utf8")).toBe('{"model": ');
    writeFileSync(f, '{"permissions": ["Bash"]}');
    await expect(writeClaudeDefault(f, { defaultMode: "plan" })).rejects.toThrow('"permissions" is not an object');
    expect(readFileSync(f, "utf8")).toBe('{"permissions": ["Bash"]}');
    writeFileSync(f, '{"permissions": {"allow": "Bash"}}');
    await expect(readClaudeDefaults(f)).rejects.toThrow('"permissions.allow" is not a list of rules');
    writeFileSync(f, '{"permissions": {"defaultMode": 3}}');
    await expect(readClaudeDefaults(f)).rejects.toThrow('"permissions.defaultMode" is not a string');
  });

  it("write through a dotfiles symlink, keeping the link", async () => {
    const dir = home();
    writeFileSync(join(dir, "dotfiles.json"), '{"theme": "dark"}');
    const link = join(dir, "settings.json");
    symlinkSync(join(dir, "dotfiles.json"), link);
    await writeClaudeDefault(link, { model: "haiku" });
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
    expect(JSON.parse(readFileSync(join(dir, "dotfiles.json"), "utf8"))).toEqual({ theme: "dark", model: "haiku" });
  });

  it("check a change from the Settings window, leaving MoonVane's own keys alone", () => {
    expect(claudeChangeOf("model", "sonnet")).toEqual({ model: "sonnet" });
    expect(claudeChangeOf("defaultMode", null)).toEqual({ defaultMode: null });
    expect(() => claudeChangeOf("model", "gpt")).toThrow(/must be one of opus, sonnet, haiku/);
    // MoonVane never offers it: a session started in it would skip every approval card.
    expect(() => claudeChangeOf("defaultMode", "bypassPermissions")).toThrow(/must be one of/);
    expect(claudeChangeOf("removeRule", { list: "deny", rule: "Bash(rm:*)" })).toEqual({
      removeRule: { list: "deny", rule: "Bash(rm:*)" },
    });
    expect(() => claudeChangeOf("removeRule", { list: "defaultMode", rule: "x" })).toThrow(/needs its list/);
    expect(claudeChangeOf("theme", "latte")).toBeNull();
  });
});

describe("the mode a session starts in", () => {
  it("takes the project's local settings, then its shared ones, then the user's", async () => {
    const dir = home();
    const user = join(dir, "user.json");
    const project = join(dir, "project");
    mkdirSync(join(project, ".claude"), { recursive: true });
    expect(await readDefaultMode(user, project)).toBeNull();
    writeFileSync(user, JSON.stringify({ permissions: { defaultMode: "acceptEdits" } }));
    expect(await readDefaultMode(user, project)).toBe("acceptEdits");
    writeFileSync(join(project, ".claude", "settings.json"), JSON.stringify({ permissions: { defaultMode: "plan" } }));
    expect(await readDefaultMode(user, project)).toBe("plan");
    writeFileSync(
      join(project, ".claude", "settings.local.json"),
      JSON.stringify({ permissions: { defaultMode: "auto" } }),
    );
    expect(await readDefaultMode(user, project)).toBe("auto");
  });
});

describe("a project's own settings", () => {
  it("take each of model and mode from its local file first, then its shared one, saying which", async () => {
    const project = home();
    expect(await readProjectOverrides(project)).toEqual({ model: null, defaultMode: null });
    mkdirSync(join(project, ".claude"));
    writeFileSync(
      join(project, ".claude", "settings.json"),
      JSON.stringify({ model: "sonnet", permissions: { defaultMode: "plan" } }),
    );
    writeFileSync(join(project, ".claude", "settings.local.json"), JSON.stringify({ model: "opus" }));
    expect(await readProjectOverrides(project)).toEqual({
      model: { value: "opus", file: "settings.local.json" },
      defaultMode: { value: "plan", file: "settings.json" },
    });
  });

  it("refuse a file Claude Code couldn't read either", async () => {
    const project = home();
    mkdirSync(join(project, ".claude"));
    writeFileSync(join(project, ".claude", "settings.local.json"), "{ not json");
    await expect(readProjectOverrides(project)).rejects.toThrow("settings.local.json");
  });

  it("reads plain-JSON project model and effort overrides without executing hooks (PL15)", async () => {
    const project = home();
    expect(await readProjectModelSettings(project)).toBeNull();
    mkdirSync(join(project, ".claude"));
    writeFileSync(
      join(project, ".claude", "settings.json"),
      JSON.stringify({
        model: "sonnet",
        effortLevel: "medium",
        modelSettings: { "claude-sonnet-5-6": { effortLevel: "low" } },
      }),
    );
    writeFileSync(join(project, ".claude", "settings.local.json"), JSON.stringify({ model: "haiku" }));
    expect(await readProjectModelSettings(project)).toEqual({
      model: "haiku",
      effortLevel: "medium",
      modelSettings: { "claude-sonnet-5-6": { effortLevel: "low" } },
    });
  });
});
