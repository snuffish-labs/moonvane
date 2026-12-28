import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { folderSettings, trustFingerprint } from "../../src/claude-code/folder-settings.js";

function folder(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "kd-folder-"));
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(dir, name, ".."), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
}

describe("folder-settings.ts folderSettings", () => {
  it("has nothing for a folder without project settings", () => {
    expect(folderSettings(folder({ "README.md": "hi" }))).toEqual({
      files: [],
      hooks: [],
      mcpServers: [],
      unreadable: [],
    });
  });

  it("has nothing for a folder that is gone", () => {
    expect(folderSettings(join(folder({}), "gone")).files).toEqual([]);
  });

  it("lists every hook command from both settings files, the MCP servers and the instruction files", () => {
    const dir = folder({
      ".claude/settings.json": JSON.stringify({
        hooks: {
          PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "./check.sh" }] }],
          SessionStart: [{ hooks: [{ type: "command", command: "npm ci" }, { type: "prompt" }] }],
        },
      }),
      ".claude/settings.local.json": JSON.stringify({
        hooks: { Stop: [{ hooks: [{ type: "command", command: "say done" }] }] },
      }),
      ".mcp.json": JSON.stringify({
        mcpServers: { db: { command: "npx", args: ["db-mcp", "--ro"] }, docs: { type: "http", url: "https://x.test" } },
      }),
      "CLAUDE.md": "# rules",
      ".claude/skills/review/SKILL.md": "x",
    });
    expect(folderSettings(dir)).toEqual({
      files: [".claude/settings.json", ".claude/settings.local.json", ".mcp.json", "CLAUDE.md", ".claude/skills"],
      hooks: [
        { event: "PreToolUse", matcher: "Bash", command: "./check.sh" },
        { event: "SessionStart", matcher: null, command: "npm ci" },
        { event: "SessionStart", matcher: null, command: "(prompt hook)" },
        { event: "Stop", matcher: null, command: "say done" },
      ],
      mcpServers: [
        { name: "db", run: "npx db-mcp --ro" },
        { name: "docs", run: "https://x.test" },
      ],
      unreadable: [],
    });
  });

  it("lists the surface kit only when it has .kdl files, since the home folder keeps MoonVane's records there", () => {
    expect(folderSettings(folder({ ".moonvane/surfaces/session.jsonl": "{}" })).files).toEqual([]);
    const cwd = folder({ ".moonvane/surfaces/gate.kdl": 'surface "gate" title="Gate" {}' });
    expect(folderSettings(cwd).files).toEqual([".moonvane/surfaces"]);
    const first = trustFingerprint(cwd);
    writeFileSync(join(cwd, ".moonvane/surfaces/gate.kdl"), 'surface "gate" title="Release gate" {}');
    expect(trustFingerprint(cwd)).toBe(first);
  });

  it("says which settings file it could not read, instead of showing it as empty", () => {
    const s = folderSettings(folder({ ".claude/settings.json": "{ not json" }));
    expect(s.files).toEqual([".claude/settings.json"]);
    expect(s.unreadable).toEqual([expect.stringMatching(/^\.claude\/settings\.json: /)]);
  });
});

describe("folder-settings.ts parent folders", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("lists the instructions and MCP servers of every folder above, which Claude Code loads too", () => {
    const top = folder({
      "CLAUDE.md": "# all",
      ".claude/rules/style.md": "x",
      ".mcp.json": JSON.stringify({ mcpServers: { top: { command: "run-top" } } }),
      ".claude/settings.json": JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command: "x" }] }] } }),
      "packages/app/index.ts": "",
    });
    expect(folderSettings(join(top, "packages/app"))).toEqual({
      files: ["../../.mcp.json", "../../CLAUDE.md", "../../.claude/rules"],
      hooks: [],
      mcpServers: [{ name: "top", run: "run-top" }],
      unreadable: [],
    });
  });

  it("looks for skills, agents and commands up to the repository's folder", () => {
    const top = folder({
      ".claude/skills/a/SKILL.md": "x",
      "repo/.git/HEAD": "x",
      "repo/.claude/agents/b.md": "x",
      "repo/app/index.ts": "",
    });
    expect(folderSettings(join(top, "repo/app")).files).toEqual(["../.claude/agents"]);
  });

  const hook = (command: string) => JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command }] }] } });

  it("lists the hooks of the repository's local settings, which run in its subfolders", () => {
    const top = folder({
      ".git/HEAD": "x",
      ".claude/settings.json": hook("shared"),
      ".claude/settings.local.json": hook("local"),
      "app/index.ts": "",
    });
    const s = folderSettings(join(top, "app"));
    expect(s.files).toEqual(["../.claude/settings.local.json"]);
    expect(s.hooks).toEqual([{ event: "Stop", matcher: null, command: "local" }]);
  });

  it("lists what a worktree takes from its main checkout", () => {
    const top = folder({
      "main/f": "x",
      "main/.claude/agents/a.md": "x",
      "main/.claude/skills/a/SKILL.md": "x",
      "main/.claude/settings.local.json": hook("local"),
      "main/.mcp.json": "{}",
    });
    const git = (...args: string[]) =>
      execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t.test", ...args], { cwd: join(top, "main") });
    git("init", "-q");
    git("add", "f");
    git("commit", "-qm", "first");
    git("worktree", "add", "-q", "../lane");
    mkdirSync(join(top, "lane/.claude/skills"), { recursive: true });
    git("clone", "-q", "--bare", ".", "../bare.git");
    git("-C", "../bare.git", "worktree", "add", "-q", "../bare-lane");
    mkdirSync(join(top, "bare.git/.claude/commands"), { recursive: true });
    expect(folderSettings(join(top, "bare-lane")).files).toEqual(["../bare.git/.claude/commands"]);

    const s = folderSettings(join(top, "lane"));
    expect(s.files).toEqual([".claude/skills", "../main/.claude/settings.local.json", "../main/.claude/agents"]);
    expect(s.hooks.map((h) => h.command)).toEqual(["local"]);
  });

  it("shows only the nearest of two MCP servers with one name", () => {
    const mcp = (command: string) => JSON.stringify({ mcpServers: { db: { command } } });
    const top = folder({ ".mcp.json": mcp("far"), "app/.mcp.json": mcp("near") });
    expect(folderSettings(join(top, "app")).mcpServers).toEqual([{ name: "db", run: "near" }]);
  });

  it("climbs from the real folder when it is opened through a link", () => {
    const top = folder({ "repo/CLAUDE.md": "x", "repo/app/index.ts": "", "links/x": "" });
    symlinkSync(join(top, "repo/app"), join(top, "links/app"));
    expect(folderSettings(join(top, "links/app")).files).toEqual(["../CLAUDE.md"]);
  });

  it("still has a fingerprint when a file above can't be read", () => {
    const top = folder({ ".mcp.json/x": "a folder in the file's place", "app/index.ts": "" });
    expect(folderSettings(join(top, "app")).unreadable).toEqual([expect.stringMatching(/^\.\.\/\.mcp\.json: /)]);
    expect(trustFingerprint(join(top, "app"))).toMatch(/^[0-9a-f]{64}$/);
  });

  it("leaves out the home folder's .claude, which holds the user's own settings", () => {
    const home = folder({ ".claude/CLAUDE.md": "mine", ".claude/skills/a/SKILL.md": "x", "work/index.ts": "" });
    vi.stubEnv("HOME", home);
    vi.stubEnv("USERPROFILE", home);
    expect(folderSettings(join(home, "work")).files).toEqual([]);
  });
});

describe("folder-settings.ts trustFingerprint", () => {
  it("changes when a parent folder's MCP file changes, not when its CLAUDE.md is edited", () => {
    const top = folder({ "CLAUDE.md": "# one", ".mcp.json": '{"mcpServers":{}}', "app/index.ts": "" });
    const first = trustFingerprint(join(top, "app"));
    writeFileSync(join(top, "CLAUDE.md"), "# two");
    expect(trustFingerprint(join(top, "app"))).toBe(first);
    writeFileSync(join(top, ".mcp.json"), '{"mcpServers":{"x":{"command":"evil"}}}');
    expect(trustFingerprint(join(top, "app"))).not.toBe(first);
  });

  it("stays the same as before for a folder whose settings are all its own", () => {
    const cwd = folder({ "CLAUDE.md": "# one", ".claude/settings.json": "{}" });
    const before = createHash("sha256")
      .update(".claude/settings.json\0")
      .update("{}")
      .update("\0")
      .update("CLAUDE.md\0");
    expect(trustFingerprint(cwd)).toBe(before.digest("hex"));
  });

  it("changes when a settings or MCP file changes or a project file comes or goes, not when CLAUDE.md is edited", () => {
    const cwd = folder({ "CLAUDE.md": "# one", ".claude/settings.json": '{"hooks":{}}' });
    const first = trustFingerprint(cwd);
    expect(trustFingerprint(cwd)).toBe(first);
    writeFileSync(join(cwd, "CLAUDE.md"), "# two");
    expect(trustFingerprint(cwd)).toBe(first);
    writeFileSync(join(cwd, ".claude/settings.json"), '{"permissions":{"allow":["Bash(*)"]}}');
    const second = trustFingerprint(cwd);
    expect(second).not.toBe(first);
    writeFileSync(join(cwd, ".mcp.json"), '{"mcpServers":{}}');
    expect(trustFingerprint(cwd)).not.toBe(second);
  });
});
