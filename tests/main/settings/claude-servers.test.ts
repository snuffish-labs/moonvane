import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClaudeServers } from "../../../src/main/settings/claude-servers.js";
import type { RunClaude } from "../../../src/main/settings/run-claude.js";

let home: string;
let shop: string;
let api: string;
const run = vi.fn<RunClaude>();
let servers: ClaudeServers;
const shellPath = vi.fn<() => Promise<string>>();

const write = (file: string, data: unknown) => writeFileSync(file, JSON.stringify(data));

beforeEach(() => {
  vi.stubEnv("CLAUDE_CONFIG_DIR", "");
  home = mkdtempSync(join(tmpdir(), "servers-"));
  shop = join(home, "shop");
  api = join(home, "api");
  mkdirSync(shop);
  mkdirSync(api);
  run.mockReset().mockResolvedValue("");
  shellPath.mockReset().mockResolvedValue("/nowhere");
  const folders = async () => [
    { path: shop, name: "shop" },
    { path: api, name: "api" },
  ];
  servers = new ClaudeServers({ run, shellPath, folders, open: () => ["/tmp/tree"], home });
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true, force: true });
});

const keep = () => {
  write(join(home, ".claude.json"), {
    mcpServers: { sentry: { type: "http", url: "https://me:pass@mcp.sentry.dev/mcp?key=s3cret" } },
    projects: {
      [shop]: { mcpServers: { postgres: { command: "npx", args: ["postgres-mcp"], env: { DB: "s3cret" } } } },
      [join(home, "gone")]: { mcpServers: { old: { command: "old" } } },
      [api]: {},
    },
  });
  write(join(api, ".mcp.json"), {
    mcpServers: { docs: { type: "http", url: "https://docs.dev/mcp", headers: { Authorization: "s3cret" } } },
  });
};

describe("ClaudeServers", () => {
  it("lists the servers of every folder, of one and of a project, without a key", async () => {
    keep();
    const { servers: all, folder, problems } = await servers.list();
    expect(all).toEqual([
      { name: "sentry", scope: "user", folder: null, runs: "https://mcp.sentry.dev/mcp" },
      { name: "postgres", scope: "local", folder: shop, runs: "npx postgres-mcp" },
      { name: "docs", scope: "project", folder: api, runs: "https://docs.dev/mcp" },
    ]);
    expect(folder?.name).toBe("shop");
    expect(problems).toEqual([]);
  });

  it("reads where CLAUDE_CONFIG_DIR has Claude Code keep them", async () => {
    keep();
    write(join(shop, ".claude.json"), { mcpServers: { moved: { command: "a" } } });
    vi.stubEnv("CLAUDE_CONFIG_DIR", shop);
    expect((await servers.list()).servers.map((s) => s.name)).toEqual(["moved", "docs"]);
  });

  it("has none before Claude Code wrote a file, and names a file it can't read", async () => {
    expect((await servers.list()).servers).toEqual([]);
    writeFileSync(join(api, ".mcp.json"), "{");
    write(join(shop, ".mcp.json"), { mcpServers: { a: { command: "a" } } });
    expect(await servers.list()).toMatchObject({
      servers: [{ name: "a" }],
      problems: [`${join(api, ".mcp.json")} isn't valid JSON.`],
    });
    writeFileSync(join(home, ".claude.json"), "{");
    await expect(servers.list()).rejects.toThrow(".claude.json isn't valid JSON");
  });

  it("has Claude Code add a pasted server where it holds, with its keys on stdin only", async () => {
    const text = 'claude mcp add -t http docs https://docs.dev/mcp -H "Authorization: s3cret"';
    await servers.add({ text, scope: "local", folder: shop });
    const [args, cwd, input] = run.mock.calls[0] ?? [];
    expect(args).toEqual(["mcp", "add-json", "--scope", "local", "--", "docs", "-"]);
    expect(cwd).toBe(shop);
    expect(JSON.parse(input ?? "")).toEqual({
      type: "http",
      url: "https://docs.dev/mcp",
      headers: { Authorization: "s3cret" },
    });
    await servers.add({ text: "npx a-mcp", scope: "user", folder: shop });
    expect(run.mock.calls[1]?.[1]).toBe(home);
    await servers.add({ text: "npx a-mcp", scope: "local", folder: "/tmp/tree" });
    expect(run.mock.calls[2]?.[1]).toBe("/tmp/tree");
  });

  it("finds a program on your shell's PATH too, and refuses none when that can't be read", async () => {
    const bin = join(home, "bin");
    mkdirSync(bin);
    writeFileSync(join(bin, "my-mcp"), "", { mode: 0o755 });
    const add = () => servers.add({ text: "my-mcp", scope: "user" });
    await expect(add()).rejects.toThrow("no program called my-mcp");
    shellPath.mockResolvedValue(bin);
    await add();
    shellPath.mockRejectedValue(new Error("No shell"));
    await add();
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("adds nothing in a folder that isn't a project, or from no server", async () => {
    const add = (arg: unknown) => servers.add(arg);
    await expect(add({ text: "npx a", scope: "project", folder: "/etc" })).rejects.toThrow("not one of your projects");
    await expect(add({ text: " ", scope: "user" })).rejects.toThrow("Paste a server first");
    await expect(add({ text: "npx a", scope: "managed" })).rejects.toThrow("somewhere it holds");
    await expect(add({ text: "whatisthis now", scope: "user" })).rejects.toThrow("no program called whatisthis");
    expect(run).not.toHaveBeenCalled();
    run.mockRejectedValue(new Error("MCP server a already exists in user config"));
    await expect(add({ text: "npx a", scope: "user" })).rejects.toThrow("already exists");
  });

  it("removes only a server that is there, from its own folder", async () => {
    keep();
    await servers.remove({ name: "postgres", scope: "local", folder: shop });
    expect(run).toHaveBeenCalledWith(["mcp", "remove", "--scope", "local", "--", "postgres"], shop);
    run.mockClear();
    await expect(servers.remove({ name: "postgres", scope: "local", folder: api })).rejects.toThrow("no longer there");
    expect(run).not.toHaveBeenCalled();
  });
});
