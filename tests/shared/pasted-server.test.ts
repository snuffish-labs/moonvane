import { describe, expect, it } from "vitest";
import { pastedServer } from "../../src/shared/pasted-server.js";

describe("pastedServer", () => {
  it("names a server on the web by its address", () => {
    expect(pastedServer(" https://mcp.linear.app/mcp ")).toEqual({
      name: "linear",
      config: { type: "http", url: "https://mcp.linear.app/mcp" },
    });
    const names = [
      "https://example.com/mcp",
      "http://localhost:3000/mcp",
      "http://127.0.0.1:8080/",
      "https://api.x.dev/",
    ];
    expect(names.map((n) => pastedServer(n)?.name)).toEqual(["example", "localhost", "127-0-0-1", "x"]);
    expect(pastedServer("https://mcp.asana.com/sse")?.config).toMatchObject({ type: "sse" });
  });

  it("names one that runs here by its package or its file", () => {
    const names = {
      "npx @playwright/mcp@latest": "playwright",
      "npx -y postgres-mcp": "postgres",
      "npx -y @modelcontextprotocol/server-filesystem /work": "filesystem",
      "uvx mcp-server-git": "git",
      "pnpm dlx figma-mcp-server": "figma",
      "node ./tools/my server.js": "my",
      "/usr/local/bin/weather": "weather",
    };
    expect(Object.keys(names).map((line) => pastedServer(line)?.name)).toEqual(Object.values(names));
  });

  it("takes a command with its quotes and the variables before it", () => {
    expect(pastedServer(`$ DB_URL="postgres://me@db/a b" npx postgres-mcp --schema 'a "b"'`)).toEqual({
      name: "postgres",
      config: {
        type: "stdio",
        command: "npx",
        args: ["postgres-mcp", "--schema", 'a "b"'],
        env: { DB_URL: "postgres://me@db/a b" },
      },
    });
  });

  it("reads the claude mcp add line of a server's page as Claude Code does", () => {
    expect(
      pastedServer('claude mcp add --transport http corridor https://x.dev/mcp --header "Authorization: Bearer a:b"'),
    ).toEqual({
      name: "corridor",
      config: { type: "http", url: "https://x.dev/mcp", headers: { Authorization: "Bearer a:b" } },
    });
    expect(pastedServer("claude mcp add my-db -s user -e A=1 B=2 \\\n  -- npx -y db-mcp --port=5")).toEqual({
      name: "my-db",
      scope: "user",
      config: { type: "stdio", command: "npx", args: ["-y", "db-mcp", "--port=5"], env: { A: "1", B: "2" } },
    });
    // Without --, what follows the command is the command's.
    expect(pastedServer("claude mcp add --scope=project db npx -y db-mcp -e x")).toEqual({
      name: "db",
      scope: "project",
      config: { type: "stdio", command: "npx", args: ["-y", "db-mcp", "-e", "x"] },
    });
  });

  it("reads a line that goes on below, also once a field made one line of it", () => {
    const line = "claude mcp add --transport http sentry \\\n  https://mcp.sentry.dev/mcp";
    const sentry = { name: "sentry", config: { type: "http", url: "https://mcp.sentry.dev/mcp" } };
    expect(pastedServer(line)).toEqual(sentry);
    expect(pastedServer(line.replace("\n", " "))).toEqual(sentry);
    expect(pastedServer("/my\\ tools/notes-mcp x")?.config).toMatchObject({ command: "/my tools/notes-mcp" });
  });

  it("reads the JSON block of a server's page, whole or in part", () => {
    const db = { command: "npx", args: ["-y", "db-mcp"], env: { KEY: "1" } };
    const added = { name: "my-db", config: { type: "stdio", ...db } };
    const one = JSON.stringify({ "my db": db }, null, 2);
    expect(pastedServer(`{"mcpServers": ${one}}`)).toEqual(added);
    expect(pastedServer(one)).toEqual(added);
    expect(pastedServer(`${one.slice(1, -1)},`)).toEqual(added);
    expect(pastedServer(JSON.stringify(db))).toEqual({ ...added, name: "db" });
    expect(
      pastedServer('{"servers":{"docs":{"type":"streamable-http","url":"https://a.dev/mcp","headers":{"A":"b"}}}}'),
    ).toEqual({ name: "docs", config: { type: "http", url: "https://a.dev/mcp", headers: { A: "b" } } });
    const wrong = {
      '{"mcpServers": {"a"': "can't be read",
      '{"mcpServers":{}}': "names no server",
      '{"a":{"args":[]}}': "names no server",
      '{"a":{"command":"a"},"b":{"command":"b"}}': "has 2 servers",
      '{"a":{"command":"a","args":[1]}}': "aren't a list of texts",
      '{"a":{"command":"a","env":{"B":1}}}': "env in that block",
      '{"a":{"url":"https://a.dev","type":"ws"}}': "of type ws",
      '{"a":{"url":"https://a.dev","headersHelper":"./run"}}': 'with "headersHelper"',
    };
    for (const [block, why] of Object.entries(wrong)) expect(() => pastedServer(block), block).toThrow(why);
  });

  it("is nothing for no text, and says what is wrong with what it can't take", () => {
    expect(pastedServer("  ")).toBeNull();
    const wrong = {
      "npx a && rm -rf b": "needs a terminal",
      "npx 'a": "has no end",
      "claude mcp list": "only claude mcp add",
      "claude mcp add x": "names no server",
      "claude mcp add -- -x https://a.dev": "can't be a name",
      "claude mcp add --client-secret x https://a.dev": "can't add one with --client-secret",
      "claude mcp add -s team x https://a.dev": "not team",
      "https://a.dev and more": "the address alone",
      "A=1": "no command",
      "https://": "isn't an address",
    };
    for (const [line, why] of Object.entries(wrong)) expect(() => pastedServer(line), line).toThrow(why);
  });
});
