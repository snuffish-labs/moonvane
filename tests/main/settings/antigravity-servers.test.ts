import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AntigravityServers } from "../../../src/main/settings/antigravity-servers.js";

let home: string;
let shop: string;
let api: string;
let servers: AntigravityServers;
const shellPath = vi.fn<() => Promise<string>>();

const write = (file: string, data: unknown) => writeFileSync(file, JSON.stringify(data));

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "agy-servers-"));
  shop = join(home, "shop");
  api = join(home, "api");
  mkdirSync(join(home, ".gemini", "config"), { recursive: true });
  mkdirSync(join(shop, ".gemini"), { recursive: true });
  mkdirSync(join(api, ".gemini"), { recursive: true });
  shellPath.mockReset().mockResolvedValue("/nowhere");
  const folders = async () => [
    { path: shop, name: "shop" },
    { path: api, name: "api" },
  ];
  servers = new AntigravityServers({ shellPath, folders, open: () => [], home });
});

afterEach(() => {
  rmSync(home, { recursive: true, force: true });
});

describe("AntigravityServers", () => {
  it("lists global and project servers without leaking secrets, including legacy serverUrl", async () => {
    write(join(home, ".gemini", "config", "mcp_config.json"), {
      mcpServers: {
        sentry: { url: "https://me:pass@mcp.sentry.dev/mcp?key=s3cret", headers: { Authorization: "Bearer s3cret" } },
        legacy: { serverUrl: "https://legacy.dev/mcp?token=abc" },
      },
    });
    write(join(shop, ".gemini", "mcp.json"), {
      mcpServers: {
        postgres: { command: "npx", args: ["postgres-mcp"], env: { DB: "s3cret" } },
      },
    });
    write(join(api, ".gemini", "settings.json"), {
      mcpServers: {
        docs: { url: "https://docs.dev/mcp" },
      },
    });

    const { servers: all, folder, problems } = await servers.list();
    expect(all).toEqual([
      { name: "sentry", scope: "user", folder: null, runs: "https://mcp.sentry.dev/mcp" },
      { name: "legacy", scope: "user", folder: null, runs: "https://legacy.dev/mcp" },
      { name: "postgres", scope: "project", folder: shop, runs: "npx postgres-mcp" },
      { name: "docs", scope: "project", folder: api, runs: "https://docs.dev/mcp" },
    ]);
    expect(folder?.name).toBe("shop");
    expect(problems).toEqual([]);
  });

  it("reports unreadable project files without hiding other servers", async () => {
    writeFileSync(join(api, ".gemini", "mcp.json"), "{");
    write(join(shop, ".gemini", "mcp.json"), { mcpServers: { a: { command: "a" } } });
    expect(await servers.list()).toMatchObject({
      servers: [{ name: "a", scope: "project", folder: shop, runs: "a" }],
      problems: [`${join(api, ".gemini", "mcp.json")} isn't valid JSON.`],
    });
  });

  it("adds HTTP and stdio servers globally or to .gemini/mcp.json, preserving other keys", async () => {
    const bin = join(home, "bin");
    mkdirSync(bin);
    writeFileSync(join(bin, "sqlite-mcp"), "", { mode: 0o755 });
    shellPath.mockResolvedValue(bin);

    write(join(home, ".gemini", "config", "mcp_config.json"), { otherSetting: true });
    await servers.add({
      text: 'claude mcp add -t http docs https://docs.dev/mcp -H "Authorization: s3cret"',
      scope: "user",
      folder: null,
    });
    const globalJson = JSON.parse(readFileSync(join(home, ".gemini", "config", "mcp_config.json"), "utf8"));
    expect(globalJson).toEqual({
      otherSetting: true,
      mcpServers: {
        docs: { url: "https://docs.dev/mcp", headers: { Authorization: "s3cret" } },
      },
    });

    await servers.add({ text: "sqlite-mcp --db /tmp/a.db", scope: "project", folder: shop });
    const projJson = JSON.parse(readFileSync(join(shop, ".gemini", "mcp.json"), "utf8"));
    expect(projJson).toEqual({
      mcpServers: {
        a: { command: "sqlite-mcp", args: ["--db", "/tmp/a.db"] },
      },
    });
  });

  it("rejects local scope, legacy SSE, duplicates, unknown folders, and missing programs", async () => {
    await expect(servers.add({ text: "https://docs.dev/mcp", scope: "local", folder: shop })).rejects.toThrow(
      ".gemini/mcp.json",
    );
    await expect(servers.add({ text: "https://docs.dev/sse", scope: "user", folder: null })).rejects.toThrow(
      "not legacy SSE",
    );
    await expect(servers.add({ text: "https://docs.dev/mcp", scope: "project", folder: "/etc" })).rejects.toThrow(
      "not one of your projects",
    );
    await expect(servers.add({ text: "no-such-bin", scope: "user", folder: null })).rejects.toThrow(
      "no program called no-such-bin",
    );
    await servers.add({ text: "https://docs.dev/mcp", scope: "user", folder: null });
    await expect(servers.add({ text: "https://docs.dev/mcp", scope: "user", folder: null })).rejects.toThrow(
      "already exists",
    );
  });

  it("removes global and project servers from whichever file defines them", async () => {
    write(join(home, ".gemini", "config", "mcp_config.json"), {
      mcpServers: { sentry: { url: "https://mcp.sentry.dev/mcp" } },
    });
    write(join(api, ".gemini", "settings.json"), {
      theme: "dark",
      mcpServers: { docs: { url: "https://docs.dev/mcp" } },
    });

    const afterGlobal = await servers.remove({ name: "sentry", scope: "user", folder: null });
    expect(afterGlobal.servers.map((s) => s.name)).toEqual(["docs"]);

    const afterProject = await servers.remove({ name: "docs", scope: "project", folder: api });
    expect(afterProject.servers).toEqual([]);
    expect(JSON.parse(readFileSync(join(api, ".gemini", "settings.json"), "utf8"))).toEqual({
      theme: "dark",
      mcpServers: {},
    });

    await expect(servers.remove({ name: "docs", scope: "project", folder: api })).rejects.toThrow("no longer there");
  });
});
