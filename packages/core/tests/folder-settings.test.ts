import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { folderSettings } from "../src/folder-settings.js";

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

  it("says which settings file it could not read, instead of showing it as empty", () => {
    const s = folderSettings(folder({ ".claude/settings.json": "{ not json" }));
    expect(s.files).toEqual([".claude/settings.json"]);
    expect(s.unreadable).toEqual([expect.stringMatching(/^\.claude\/settings\.json: /)]);
  });
});
