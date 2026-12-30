import { chmodSync, mkdtempSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  AuthError,
  assertAccount,
  assertSubscription,
  buildSdkEnv,
  checkClaudeAccount,
  claudePath,
  countConnectors,
  loadToken,
  ownLogin,
  promptWithSubscription,
  STRIPPED_CREDENTIALS,
  STRIPPED_FOR_LOGIN,
} from "../../src/claude-code/env.js";

const tempDir = () => mkdtempSync(join(tmpdir(), "core-env-"));

const TOKEN = `sk-ant-oat01-${"t".repeat(60)}`;

function tokenFile(mode: number, body: unknown = { env: { CLAUDE_CODE_OAUTH_TOKEN: TOKEN } }): string {
  const f = join(tempDir(), "settings.api-key.json");
  writeFileSync(f, typeof body === "string" ? body : JSON.stringify(body));
  chmodSync(f, mode);
  return f;
}

describe("claudePath", () => {
  /** What sessions run in `env`, on a computer that has only `files`. */
  const found = (env: NodeJS.ProcessEnv, ...files: string[]) =>
    claudePath({ env, home: "/home/me", exists: (path) => files.includes(path) });
  // What macOS gives an app started from the Dock or Finder.
  const BARE = { PATH: "/usr/bin:/bin:/usr/sbin:/sbin" };
  const LOCAL = "/home/me/.local/bin/claude";
  const BREW = "/opt/homebrew/bin/claude";

  it("finds Homebrew's Claude Code when the app has no shell PATH", () => {
    expect(found(BARE, BREW)).toBe(BREW);
    expect(found(BARE, "/usr/local/bin/claude")).toBe("/usr/local/bin/claude");
  });

  it("goes by the variables first, then its own installer's folder, then PATH", () => {
    const env = { PATH: "/work/bin" };
    expect(found({ ...env, MOONVANE_CLAUDE: "/a", VC_CLAUDE: "/b" }, LOCAL)).toBe("/a");
    expect(found({ ...env, VC_CLAUDE: "/b" }, LOCAL)).toBe("/b");
    expect(found(env, LOCAL, "/work/bin/claude", BREW)).toBe(LOCAL);
    expect(found(env, "/work/bin/claude", BREW)).toBe("claude");
    // Nowhere: the name, which the error then says.
    expect(found(env)).toBe("claude");
  });
});

describe("server/env.ts buildSdkEnv", () => {
  it("drops the 5 credentials that outrank the OAuth token and adds the token", () => {
    const parent = Object.fromEntries([...STRIPPED_CREDENTIALS.map((k) => [k, "x"]), ["PATH", "/bin"]]);
    const env = buildSdkEnv(parent, { token: TOKEN });
    for (const k of STRIPPED_CREDENTIALS) expect(env).not.toHaveProperty(k);
    expect(env.CLAUDE_CODE_OAUTH_TOKEN).toBe(TOKEN);
    expect(env.PATH).toBe("/bin");
  });

  it("leaves Claude Code's own login alone to pay: no other credential, and no saved profile", () => {
    const outrank = [...STRIPPED_CREDENTIALS, ...STRIPPED_FOR_LOGIN];
    const parent = Object.fromEntries([...outrank, "ANTHROPIC_CONFIG_DIR", "HOME"].map((k) => [k, "x"]));
    expect(buildSdkEnv(parent, { noProfiles: "/empty" })).toEqual({ HOME: "x", ANTHROPIC_CONFIG_DIR: "/empty" });
  });

  it("puts Homebrew's folder on PATH for a Claude Code found there, which may be a script that needs its node", () => {
    const pathFor = (claude: string, PATH: string) => buildSdkEnv({ PATH }, { token: TOKEN }, claude).PATH;
    expect(pathFor("/opt/homebrew/bin/claude", "/usr/bin:/bin")).toBe("/usr/bin:/bin:/opt/homebrew/bin");
    expect(pathFor("/opt/homebrew/bin/claude", "/opt/homebrew/bin:/bin")).toBe("/opt/homebrew/bin:/bin");
    expect(pathFor("claude", "/usr/bin:/bin")).toBe("/usr/bin:/bin");
  });
});

describe("ownLogin", () => {
  it("makes a folder nothing can be saved in, and refuses one that has something in it", () => {
    const folder = join(tempDir(), "none");
    expect(ownLogin(folder)).toEqual({ noProfiles: folder });
    expect(ownLogin(folder)).toEqual({ noProfiles: folder });
    expect(statSync(folder).mode & 0o777).toBe(0o500);
    chmodSync(folder, 0o700);
    writeFileSync(join(folder, "active_config"), "default");
    expect(() => ownLogin(folder)).toThrow(/has to be empty/);
  });
});

describe("server/env.ts loadToken", () => {
  it("reads env.CLAUDE_CODE_OAUTH_TOKEN from a 0600 file", () => {
    expect(loadToken(tokenFile(0o600))).toBe(TOKEN);
  });
  it("refuses a file others can read", () => {
    expect(() => loadToken(tokenFile(0o644))).toThrow(/chmod 600/);
  });
  it("refuses a missing file, bad JSON and an empty token", () => {
    expect(() => loadToken(join(tempDir(), "nope.json"))).toThrow(AuthError);
    expect(() => loadToken(tokenFile(0o600, "{not json"))).toThrow(/not valid JSON/);
    expect(() => loadToken(tokenFile(0o600, { env: { CLAUDE_CODE_OAUTH_TOKEN: "" } }))).toThrow(/no env/);
  });
});

describe("server/env.ts billing guards", () => {
  it("assertSubscription: only apiKeySource none passes (spike P1)", () => {
    expect(() => assertSubscription({ apiKeySource: "none" })).not.toThrow();
    for (const s of ["ANTHROPIC_API_KEY", "apiKeyHelper", "oauth", "user", undefined]) {
      expect(() => assertSubscription({ apiKeySource: s })).toThrow(AuthError);
    }
  });
  it("assertAccount: the token must be the credential, first party, no API key (spike P1c)", () => {
    const onToken = buildSdkEnv({}, { token: TOKEN });
    expect(() =>
      assertAccount({ tokenSource: "CLAUDE_CODE_OAUTH_TOKEN", apiProvider: "firstParty" }, onToken),
    ).not.toThrow();
    expect(() =>
      assertAccount({ tokenSource: "CLAUDE_CODE_OAUTH_TOKEN", apiKeySource: "ANTHROPIC_API_KEY" }, onToken),
    ).toThrow(AuthError);
    expect(() => assertAccount({ tokenSource: "claude.ai" }, onToken)).toThrow(AuthError);
    expect(() => assertAccount({ tokenSource: "CLAUDE_CODE_OAUTH_TOKEN", apiProvider: "bedrock" }, onToken)).toThrow(
      AuthError,
    );
  });

  it("assertAccount: Claude Code's own login only when the plan pays and nothing else is named", () => {
    const onLogin = buildSdkEnv({}, { noProfiles: "/empty" });
    const plan = { subscriptionType: "Claude Max", apiProvider: "firstParty" };
    expect(() => assertAccount(plan, onLogin)).not.toThrow();
    expect(() => assertAccount({ ...plan, apiKeySource: "none" }, onLogin)).not.toThrow();
    for (const other of [
      // What Claude Code 2.1.358 says when it is signed out.
      { tokenSource: "none", apiProvider: "firstParty" },
      { apiProvider: "firstParty" },
      { ...plan, subscriptionType: " " },
      { ...plan, tokenSource: "CLAUDE_CODE_OAUTH_TOKEN" },
      { ...plan, apiKeySource: "/login managed key" },
      { ...plan, apiProvider: "gateway" },
      { subscriptionType: "Claude Max" },
    ]) {
      expect(() => assertAccount(other, onLogin), JSON.stringify(other)).toThrow(/claude auth login/);
    }
    expect(() => assertAccount({ ...plan, apiKeySource: "apiKeyHelper" }, onLogin)).toThrow(
      "isn't signed in with your subscription, but with another API key (apiKeyHelper). Run",
    );
    // The login never stands in for a token that isn't used.
    expect(() => assertAccount(plan, buildSdkEnv({}, { token: TOKEN }))).toThrow(AuthError);
  });
});

describe("server/env.ts checkClaudeAccount", () => {
  it("returns account details when Claude Code confirms the OAuth token", async () => {
    let closed = false;
    const account = await checkClaudeAccount(buildSdkEnv({ PATH: "/bin" }, { token: TOKEN }), {
      claude: "/bin/claude",
      cwd: "/tmp",
      queryFn: ({ options }) => {
        expect(options.pathToClaudeCodeExecutable).toBe("/bin/claude");
        expect(options.cwd).toBe("/tmp");
        expect(options.env?.CLAUDE_CODE_OAUTH_TOKEN).toBe(TOKEN);
        expect(options.settingSources).toEqual(["user"]);
        return {
          accountInfo: async () => ({
            email: "sam@example.com",
            organization: "Acme",
            subscriptionType: "max",
            tokenSource: "CLAUDE_CODE_OAUTH_TOKEN",
            apiKeySource: "none",
            apiProvider: "firstParty",
          }),
          close: () => {
            closed = true;
          },
        };
      },
    });
    expect(account).toEqual({ email: "sam@example.com", organization: "Acme", subscriptionType: "max" });
    expect(closed).toBe(true);
  });

  it("rejects when Claude Code would not bill the subscription token", async () => {
    let closed = false;
    await expect(
      checkClaudeAccount(buildSdkEnv({}, { token: TOKEN }), {
        queryFn: () => ({
          accountInfo: async () => ({ tokenSource: "claude.ai", apiKeySource: "ANTHROPIC_API_KEY" }),
          close: () => {
            closed = true;
          },
        }),
      }),
    ).rejects.toThrow(AuthError);
    expect(closed).toBe(true);
  });

  it("times out and closes the query when Claude Code stalls", async () => {
    let closed = false;
    await expect(
      checkClaudeAccount(buildSdkEnv({}, { token: TOKEN }), {
        timeoutMs: 20,
        queryFn: () => ({
          accountInfo: () =>
            new Promise((_resolve, reject) => {
              setTimeout(() => reject(new Error("aborted")), 50);
            }),
          close: () => {
            closed = true;
          },
        }),
      }),
    ).rejects.toThrow(/didn't answer in time/);
    expect(closed).toBe(true);
  });
});

describe("countConnectors", () => {
  /** A Claude Code that lists these servers one look after another, and goes on with the last. */
  const lists = (...looks: { name: string; status: "pending" | "connected"; scope: string }[][]) => {
    const asked = { times: 0 };
    const queryFn = () => ({
      mcpServerStatus: async () => looks[Math.min(asked.times++, looks.length - 1)] ?? [],
      close: () => undefined,
    });
    return { asked, queryFn };
  };
  const env = buildSdkEnv({}, { noProfiles: "/empty" });
  const own = { name: "db", status: "connected" as const, scope: "user" };
  const connector = (name: string) => ({ name, status: "pending" as const, scope: "claudeai" });

  it("waits for claude.ai's to come in, and counts those alone", async () => {
    const { queryFn } = lists([own], [own, connector("a"), connector("b")]);
    expect(await countConnectors(env, { queryFn })).toBe(2);
  });

  it("says none once it has waited", async () => {
    const { queryFn } = lists([own]);
    expect(await countConnectors(env, { queryFn, waitMs: 0 })).toBe(0);
  });
});

it("says what one prompt cost, also when Claude Code stopped before it answered", async () => {
  const claude = join(mkdtempSync(join(tmpdir(), "moonvane-prompt-")), "claude.mjs");
  const script = `#!${process.execPath}
import { createInterface } from "node:readline";
const say = (msg) => process.stdout.write(JSON.stringify({ session_id: "s", uuid: "u", ...msg }) + "\\n");
createInterface({ input: process.stdin }).on("line", (line) => {
  const heard = JSON.parse(line);
  if (heard.type === "control_request")
    say({ type: "control_response", response: { subtype: "success", request_id: heard.request_id, response: {} } });
  if (heard.type !== "user") return;
  say({ type: "result", subtype: "error_max_turns", is_error: false, total_cost_usd: 0.25, usage: {}, modelUsage: {} });
}).on("close", () => process.exit());
`;
  writeFileSync(claude, script, { mode: 0o755 });
  const costs: number[] = [];
  const asked = promptWithSubscription({ prompt: "Hi", token: "stand-in", claude, onCost: (usd) => costs.push(usd) });
  await expect(asked).rejects.toThrow("Claude Code stopped: error_max_turns");
  expect(costs).toEqual([0.25]);
});
