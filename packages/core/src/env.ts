import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import type { AccountInfo, Options } from "@anthropic-ai/claude-agent-sdk";

/** Credentials that outrank CLAUDE_CODE_OAUTH_TOKEN in Claude Code's auth precedence. */
export const STRIPPED_CREDENTIALS = [
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "CLAUDE_CODE_USE_BEDROCK",
  "CLAUDE_CODE_USE_VERTEX",
  "CLAUDE_CODE_USE_FOUNDRY",
] as const;

export const DEFAULT_TOKEN_FILE = join(homedir(), ".claude", "settings.api-key.json");

/** Homebrew's folders on Apple silicon and Intel: an app started from the Dock or Finder has no shell PATH. */
const HOMEBREW = ["/opt/homebrew/bin", "/usr/local/bin"];

type Computer = { env: NodeJS.ProcessEnv; home: string; exists: (path: string) => boolean };

export const isOnPath = (name: string, { env, exists }: Pick<Computer, "env" | "exists">): boolean =>
  (env.PATH ?? "").split(delimiter).some((dir) => dir !== "" && exists(join(dir, name)));

/**
 * The Claude Code the sessions use: where MOONVANE_CLAUDE or VC_CLAUDE points, else the user's own install, in its
 * installer's folder, on PATH or in Homebrew's. `claude` where there is none.
 */
export function claudePath(
  { env, home, exists }: Computer = { env: process.env, home: homedir(), exists: existsSync },
): string {
  const named = env.MOONVANE_CLAUDE || env.VC_CLAUDE;
  if (named) return named;
  const local = join(home, ".local", "bin", "claude");
  if (exists(local)) return local;
  if (isOnPath("claude", { env, exists })) return "claude";
  return HOMEBREW.map((dir) => join(dir, "claude")).find(exists) ?? "claude";
}

export class AuthError extends Error {}

/**
 * Reads the subscription token from a settings file's `env.CLAUDE_CODE_OAUTH_TOKEN`.
 * Claude Code never passes the token to Bash, so the app cannot take it from its own env.
 */
export function loadToken(file = DEFAULT_TOKEN_FILE): string {
  let mode: number;
  try {
    mode = statSync(file).mode & 0o777;
  } catch {
    throw new AuthError(
      `Token file ${file} not found. Run \`claude setup-token\` and put the token in its env.CLAUDE_CODE_OAUTH_TOKEN.`,
    );
  }
  if (mode & 0o077) throw new AuthError(`Token file ${file} must be private: run chmod 600 ${file}`);
  let token: unknown;
  try {
    token = JSON.parse(readFileSync(file, "utf8"))?.env?.CLAUDE_CODE_OAUTH_TOKEN;
  } catch {
    throw new AuthError(`Token file ${file} is not valid JSON.`);
  }
  if (typeof token !== "string" || token.trim().length < 20) {
    throw new AuthError(`Token file ${file} has no env.CLAUDE_CODE_OAUTH_TOKEN.`);
  }
  return token.trim();
}

/**
 * Env for the SDK child: the parent env minus higher-ranked credentials, plus the token. A `claude` in one of Homebrew's
 * folders gets that folder on PATH: installed with npm it is a script, and the node it runs on is there too.
 */
export function buildSdkEnv(
  parent: NodeJS.ProcessEnv,
  token: string,
  claude = claudePath(),
): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...parent };
  for (const key of STRIPPED_CREDENTIALS) delete env[key];
  env.CLAUDE_CODE_OAUTH_TOKEN = token;
  const folder = dirname(claude);
  const path = (parent.PATH ?? "").split(delimiter).filter(Boolean);
  if (HOMEBREW.includes(folder) && !path.includes(folder)) env.PATH = [...path, folder].join(delimiter);
  return env;
}

/**
 * Pre-flight billing guard, before any prompt is sent: `accountInfo()` answers without a
 * model call and names the token as the credential (spike P1c).
 */
export function assertAccount(info: { tokenSource?: unknown; apiKeySource?: unknown; apiProvider?: unknown }): void {
  const keyOk = info.apiKeySource === undefined || info.apiKeySource === "none";
  if (
    info.tokenSource !== "CLAUDE_CODE_OAUTH_TOKEN" ||
    !keyOk ||
    (info.apiProvider !== undefined && info.apiProvider !== "firstParty")
  ) {
    throw new AuthError(
      `Refusing to run: Claude Code would not use your subscription token (token source ${String(info.tokenSource)}, API key source ${String(info.apiKeySource)}).`,
    );
  }
}

/**
 * Billing guard at init. The SDK reports `apiKeySource: "none"` for a working OAuth token (spike P1);
 * any other value means an API key is paying.
 */
export function assertSubscription(init: { apiKeySource?: unknown }): void {
  if (init.apiKeySource !== "none") {
    throw new AuthError(
      `Refusing to run: Claude Code is using an API key (${String(init.apiKeySource)}), not your subscription.`,
    );
  }
}

/** The subscription account Claude Code reports for an OAuth token. */
export type ClaudeAccount = {
  email: string | null;
  organization: string | null;
  subscriptionType: string | null;
};

type AccountQuery = {
  accountInfo(): Promise<AccountInfo>;
  close(): void;
};

/** Options for testing `checkClaudeAccount` without spawning Claude Code. */
type CheckAccountOpts = {
  timeoutMs?: number;
  claude?: string;
  cwd?: string;
  queryFn?: (params: { prompt: AsyncIterable<never>; options: Options }) => AccountQuery;
};

/** How long Claude Code gets to answer `accountInfo()` before verification times out. */
const ACCOUNT_CHECK_MS = 15_000;

/**
 * Checks a subscription token live against Claude Code (`accountInfo()`, no model call) and enforces the same
 * subscription billing guard (`assertAccount`) a session runs.
 */
export async function checkClaudeAccount(
  env: Record<string, string | undefined>,
  opts: CheckAccountOpts = {},
): Promise<ClaudeAccount> {
  const queryFn =
    opts.queryFn ??
    ((await import("@anthropic-ai/claude-agent-sdk")).query as unknown as NonNullable<CheckAccountOpts["queryFn"]>);
  const timeoutMs = opts.timeoutMs ?? ACCOUNT_CHECK_MS;
  let done: () => void = () => undefined;
  const idle = (async function* (): AsyncGenerator<never> {
    await new Promise<void>((resolve) => {
      done = resolve;
    });
  })();
  const q = queryFn({
    prompt: idle,
    options: {
      pathToClaudeCodeExecutable: opts.claude ?? claudePath(),
      env,
      cwd: opts.cwd ?? homedir(),
      settingSources: ["user"],
    },
  });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    q.close();
  }, timeoutMs);
  try {
    const info = await q.accountInfo();
    assertAccount(info);
    return {
      email: typeof info.email === "string" && info.email.trim() !== "" ? info.email : null,
      organization: typeof info.organization === "string" && info.organization.trim() !== "" ? info.organization : null,
      subscriptionType:
        typeof info.subscriptionType === "string" && info.subscriptionType.trim() !== "" ? info.subscriptionType : null,
    };
  } catch (err) {
    if (timedOut) throw new Error("Claude Code didn't answer in time while checking the token.");
    throw err;
  } finally {
    clearTimeout(timer);
    done();
    q.close();
  }
}

/** Options for a single-turn, tool-free Agent SDK prompt billed strictly to a subscription OAuth token. */
export type SubscriptionPromptOpts = {
  prompt: string;
  systemPrompt?: string;
  model?: string;
  token?: string;
  timeoutMs?: number;
  claude?: string;
};

const PROMPT_TIMEOUT_MS = 90_000;

function subscriptionPromptOptions(
  opts: SubscriptionPromptOpts,
  token: string,
  abortController: AbortController,
): Options {
  return {
    ...(opts.claude ? { pathToClaudeCodeExecutable: opts.claude } : {}),
    env: buildSdkEnv(process.env, token),
    persistSession: false,
    settingSources: [],
    tools: [],
    allowedTools: [],
    permissionMode: "dontAsk",
    maxTurns: 1,
    ...(opts.model ? { model: opts.model } : {}),
    ...(opts.systemPrompt ? { systemPrompt: opts.systemPrompt } : {}),
    abortController,
  };
}

/**
 * Sends one tool-free prompt through `@anthropic-ai/claude-agent-sdk` using `CLAUDE_CODE_OAUTH_TOKEN` (or `loadToken()`),
 * enforcing `buildSdkEnv` and `assertSubscription` so an API key is never billed.
 */
export async function promptWithSubscription(opts: SubscriptionPromptOpts): Promise<string> {
  const token = opts.token?.trim() || process.env.CLAUDE_CODE_OAUTH_TOKEN?.trim() || loadToken();
  const { query } = await import("@anthropic-ai/claude-agent-sdk");
  const abortController = new AbortController();
  const timer = setTimeout(() => abortController.abort(), opts.timeoutMs ?? PROMPT_TIMEOUT_MS);
  try {
    const q = query({ prompt: opts.prompt, options: subscriptionPromptOptions(opts, token, abortController) });
    for await (const msg of q) {
      if (msg.type === "system" && msg.subtype === "init") assertSubscription(msg);
      if (msg.type !== "result") continue;
      if (msg.subtype !== "success") throw new Error(`Claude Code stopped: ${msg.subtype}`);
      return typeof msg.result === "string" ? msg.result : "";
    }
    throw new Error("Claude Code ended without a result");
  } finally {
    clearTimeout(timer);
  }
}
