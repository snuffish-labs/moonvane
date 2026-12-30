import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClaudePlugins } from "../../../src/main/settings/claude-plugins.js";
import type { RunClaude } from "../../../src/main/settings/run-claude.js";

let home: string;
const run = vi.fn<RunClaude>();
let plugins: ClaudePlugins;

const offered = (name: string, installCount: number, description = "") => ({
  pluginId: `${name}@official`,
  description,
  installCount,
});

function write(file: string, text: string) {
  mkdirSync(dirname(join(home, file)), { recursive: true });
  writeFileSync(join(home, file), text);
}

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "plugins-"));
  mkdirSync(join(home, "shop"));
  write("git/commands/commit.md", "");
  write("git/commands/push.md", "");
  write("git/skills/tidy/SKILL.md", "");
  write("git/.mcp.json", '{"mcpServers":{"a":{}}}');
  write("ts/.claude-plugin/plugin.json", '{"lspServers":{"typescript":{}}}');
  const installed = [
    { id: "git@official", scope: "user", enabled: true, installPath: join(home, "git") },
    {
      id: "ts@official",
      scope: "local",
      enabled: false,
      installPath: join(home, "ts"),
      projectPath: join(home, "shop"),
    },
    { id: "(suppressed)", scope: "user", enabled: false },
    { id: "old@official", scope: "local", enabled: true, projectPath: join(home, "gone") },
  ];
  const available = [
    offered("lint", 5, "Checks code"),
    offered("browser", 90, "Lints pages in a browser"),
    offered("code-lint", 70),
    offered("git", 99),
    { ...offered("maps", 1), marketplaceName: "directory" },
  ];
  run.mockReset().mockImplementation(async (args) => {
    if (args[1] === "list") return JSON.stringify({ installed, available });
    return args[2] === "list" ? '[{"name":"official"}]' : "";
  });
  plugins = new ClaudePlugins(run, home);
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

/** The changes asked of Claude Code, without the lists around them. */
const changes = () => run.mock.calls.filter(([args]) => !args.includes("list"));

describe("ClaudePlugins", () => {
  it("lists what Claude Code has, with what is in each", async () => {
    expect(await plugins.list()).toEqual({
      plugins: [
        { id: "git@official", scope: "user", folder: null, on: true, has: ["2 commands", "1 skill", "1 MCP server"] },
        { id: "ts@official", scope: "local", folder: join(home, "shop"), on: false, has: ["1 language server"] },
      ],
      marketplaces: ["official", "directory"],
      available: 4,
    });
  });

  it("keeps the row of a plugin whose file is broken", async () => {
    write("git/.mcp.json", "{");
    expect((await plugins.list()).plugins[0]).toMatchObject({ id: "git@official", has: ["can't be read"] });
  });

  it("finds by every word, the names first and then the most used, without those you have", async () => {
    await plugins.list();
    expect(plugins.find("LINT").map((p) => p.id)).toEqual(["code-lint@official", "lint@official", "browser@official"]);
    expect(plugins.find("lints browser").map((p) => p.id)).toEqual(["browser@official"]);
    expect(plugins.find("git")).toEqual([]);
    expect(plugins.find("  ")).toEqual([]);
  });

  it("installs only what a marketplace offered", async () => {
    await plugins.list();
    await plugins.add("lint@official");
    expect(changes()).toEqual([[["plugin", "install", "--scope", "user", "--", "lint@official"], home]]);
    await expect(plugins.add("--evil")).rejects.toThrow("No marketplace has --evil");
  });

  it("turns one off and removes it where it is, and keeps what it saved", async () => {
    const git = { id: "git@official", scope: "user", folder: null };
    const ts = { id: "ts@official", scope: "local", folder: join(home, "shop") };
    await plugins.turn(git, false);
    await plugins.turn(ts, true);
    await plugins.remove(ts);
    expect(changes()).toEqual([
      [["plugin", "disable", "--scope", "user", "--", "git@official"], home],
      [["plugin", "enable", "--scope", "local", "--", "ts@official"], join(home, "shop")],
      [["plugin", "uninstall", "--scope", "local", "--keep-data", "--", "ts@official"], join(home, "shop")],
    ]);
    await expect(plugins.remove({ ...ts, folder: "/etc" })).rejects.toThrow("no longer there");
  });

  it("adds a marketplace by its repository, address or folder, and nothing else", async () => {
    await plugins.addMarketplace("acme/plugins");
    await plugins.addMarketplace("https://git.acme.dev/plugins.git");
    await plugins.addMarketplace("/work/my plugins");
    expect(changes().map(([args]) => args.at(-1))).toEqual([
      "acme/plugins",
      "https://git.acme.dev/plugins.git",
      "/work/my plugins",
    ]);
    for (const source of ["--scope", "/", "../up", "two words", "a/b/c", 4])
      await expect(plugins.addMarketplace(source), String(source)).rejects.toThrow("A marketplace is");
  });

  it("says in one line that a marketplace isn't there, and gives any other reason as it is", async () => {
    run.mockRejectedValueOnce(new Error("SSH authentication failed. Add a key.\nremote: Repository not found.\nfatal"));
    await expect(plugins.addMarketplace("acme/none")).rejects.toThrow(/^There is no repository at acme\/none, or git/);
    run.mockRejectedValueOnce(new Error("Path does not exist: /none"));
    await expect(plugins.addMarketplace("/none")).rejects.toThrow("Path does not exist: /none");
  });
});
