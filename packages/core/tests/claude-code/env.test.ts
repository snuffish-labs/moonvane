import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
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
  loadToken,
  STRIPPED_CREDENTIALS,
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
    const env = buildSdkEnv(parent, TOKEN);
    for (const k of STRIPPED_CREDENTIALS) expect(env).not.toHaveProperty(k);
    expect(env.CLAUDE_CODE_OAUTH_TOKEN).toBe(TOKEN);
    expect(env.PATH).toBe("/bin");
  });

  it("puts Homebrew's folder on PATH for a Claude Code found there, which may be a script that needs its node", () => {
    const pathFor = (claude: string, PATH: string) => buildSdkEnv({ PATH }, TOKEN, claude).PATH;
    expect(pathFor("/opt/homebrew/bin/claude", "/usr/bin:/bin")).toBe("/usr/bin:/bin:/opt/homebrew/bin");
    expect(pathFor("/opt/homebrew/bin/claude", "/opt/homebrew/bin:/bin")).toBe("/opt/homebrew/bin:/bin");
    expect(pathFor("claude", "/usr/bin:/bin")).toBe("/usr/bin:/bin");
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
    expect(() => assertAccount({ tokenSource: "CLAUDE_CODE_OAUTH_TOKEN", apiProvider: "firstParty" })).not.toThrow();
    expect(() => assertAccount({ tokenSource: "CLAUDE_CODE_OAUTH_TOKEN", apiKeySource: "ANTHROPIC_API_KEY" })).toThrow(
      AuthError,
    );
    expect(() => assertAccount({ tokenSource: "claude.ai" })).toThrow(AuthError);
    expect(() => assertAccount({ tokenSource: "CLAUDE_CODE_OAUTH_TOKEN", apiProvider: "bedrock" })).toThrow(AuthError);
  });
});

describe("server/env.ts checkClaudeAccount", () => {
  it("returns account details when Claude Code confirms the OAuth token", async () => {
    let closed = false;
    const account = await checkClaudeAccount(buildSdkEnv({ PATH: "/bin" }, TOKEN), {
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
      checkClaudeAccount(buildSdkEnv({}, TOKEN), {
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
      checkClaudeAccount(buildSdkEnv({}, TOKEN), {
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
