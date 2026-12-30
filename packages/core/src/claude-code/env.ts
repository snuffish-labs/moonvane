import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import type { Options, Query } from "@anthropic-ai/claude-agent-sdk";
import type { SignIn } from "../protocol.js";

/** Credentials that outrank CLAUDE_CODE_OAUTH_TOKEN in Claude Code's auth precedence. */
export const STRIPPED_CREDENTIALS = [
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "CLAUDE_CODE_USE_BEDROCK",
  "CLAUDE_CODE_USE_VERTEX",
  "CLAUDE_CODE_USE_FOUNDRY",
] as const;

/** What more outranks Claude Code's own login: a token, and a profile or a federation rule named in the environment. */
export const STRIPPED_FOR_LOGIN = [
  "CLAUDE_CODE_OAUTH_TOKEN",
  "ANTHROPIC_PROFILE",
  "ANTHROPIC_FEDERATION_RULE_ID",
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
 * Claude Code's own login. When that is signed out, Claude Code goes on with a profile saved in `~/.config/anthropic`
 * without a word, and another account pays. So it looks for one in `folder`, which has to be empty.
 */
export function ownLogin(folder: string): SignIn {
  mkdirSync(folder, { recursive: true });
  // A session's commands look here too, and an `ant auth login` in one would otherwise save its login here.
  chmodSync(folder, 0o500);
  if (readdirSync(folder).length > 0) {
    throw new AuthError(`${folder} has to be empty, so that no other saved login pays. Empty it, then try again.`);
  }
  return { noProfiles: folder };
}

/**
 * Env for the SDK child: the parent env minus higher-ranked credentials, plus the token, or minus every token for Claude
 * Code's own login. `assertAccount` tells the two apart by it. A `claude` in one of Homebrew's folders gets that folder on PATH: installed with npm it is a script, and the node it runs on is there too.
 */
export function buildSdkEnv(
  parent: NodeJS.ProcessEnv,
  signIn: SignIn,
  claude = claudePath(),
): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...parent };
  for (const key of STRIPPED_CREDENTIALS) delete env[key];
  if ("token" in signIn) env.CLAUDE_CODE_OAUTH_TOKEN = signIn.token;
  else {
    for (const key of STRIPPED_FOR_LOGIN) delete env[key];
    env.ANTHROPIC_CONFIG_DIR = signIn.noProfiles;
  }
  const folder = dirname(claude);
  const path = (parent.PATH ?? "").split(delimiter).filter(Boolean);
  if (HOMEBREW.includes(folder) && !path.includes(folder)) env.PATH = [...path, folder].join(delimiter);
  return env;
}

type AccountFacts = {
  subscriptionType?: unknown;
  tokenSource?: unknown;
  apiKeySource?: unknown;
  apiProvider?: unknown;
};

/** Whether `env`, from `buildSdkEnv`, has Claude Code sign in with its own login. */
export const onOwnLogin = (env: Record<string, string | undefined>): boolean =>
  env.CLAUDE_CODE_OAUTH_TOKEN === undefined;

/**
 * Pre-flight billing guard, before any prompt is sent: `accountInfo()` answers without a model call. With a token it
 * names that as the credential (spike P1c). With Claude Code's own login it names no credential, only the plan (#2369).
 */
export function assertAccount(info: AccountFacts, env: Record<string, string | undefined>): void {
  const keyOk = info.apiKeySource === undefined || info.apiKeySource === "none";
  if (onOwnLogin(env)) {
    const planPays = typeof info.subscriptionType === "string" && info.subscriptionType.trim() !== "";
    if (planPays && info.tokenSource === undefined && keyOk && info.apiProvider === "firstParty") return;
    const named = Object.entries({ token: info.tokenSource, "API key": info.apiKeySource, provider: info.apiProvider })
      .filter(([, source]) => source !== undefined && source !== "none" && source !== "firstParty")
      .map(([what, source]) => `, but with another ${what} (${String(source)})`);
    throw new AuthError(
      `Refusing to run: Claude Code isn't signed in with your subscription${named.join("")}. Run \`claude auth login\` in a terminal, then try again.`,
    );
  }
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

/** The subscription account Claude Code reports. */
export type ClaudeAccount = {
  email: string | null;
  organization: string | null;
  subscriptionType: string | null;
};

type QuietQuery = Pick<Query, "accountInfo" | "supportedModels" | "mcpServerStatus" | "close">;

/** Options for asking a quiet Claude Code without spawning one. */
type QuietOpts = {
  timeoutMs?: number;
  claude?: string;
  cwd?: string;
  queryFn?: (params: { prompt: AsyncIterable<never>; options: Options }) => Partial<QuietQuery> & Pick<Query, "close">;
};

/** How long Claude Code gets to answer. */
const ANSWER_MS = 15_000;

/** Starts a Claude Code that is sent nothing, so no model answers, asks it what `ask` does and ends it. */
export async function askQuietClaude<T>(
  env: Record<string, string | undefined>,
  opts: QuietOpts,
  ask: (q: QuietQuery) => Promise<T>,
): Promise<T> {
  const queryFn =
    opts.queryFn ??
    ((await import("@anthropic-ai/claude-agent-sdk")).query as unknown as NonNullable<QuietOpts["queryFn"]>);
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
      // Never a project's settings: MoonVane's own folder isn't one the user trusted, and its hooks mustn't run for this.
      cwd: opts.cwd ?? homedir(),
      settingSources: ["user"],
    },
  });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    q.close();
  }, opts.timeoutMs ?? ANSWER_MS);
  try {
    return await ask(q as QuietQuery);
  } catch (err) {
    if (timedOut) throw new Error("Claude Code didn't answer in time.");
    throw err;
  } finally {
    clearTimeout(timer);
    done();
    q.close();
  }
}

const textOf = (value: string | undefined) => (value === undefined || value.trim() === "" ? null : value);

/**
 * Checks what `env` signs in with live against Claude Code (`accountInfo()`, no model call) and enforces the same
 * subscription billing guard (`assertAccount`) a session runs.
 */
export const checkClaudeAccount = (
  env: Record<string, string | undefined>,
  opts: QuietOpts = {},
): Promise<ClaudeAccount> =>
  askQuietClaude(env, opts, async (q) => {
    const info = await q.accountInfo();
    assertAccount(info, env);
    return {
      email: textOf(info.email),
      organization: textOf(info.organization),
      subscriptionType: textOf(info.subscriptionType),
    };
  });

/** Claude Code asks claude.ai for the connectors as it starts, and says nothing when they are in or when there are none. */
const CONNECTORS_MS = 8_000;
const LOOK_AGAIN_MS = 500;

/** How many claude.ai connectors come with what `env` signs in with, whether or not they work. */
export const countConnectors = (
  env: Record<string, string | undefined>,
  opts: QuietOpts & { waitMs?: number } = {},
): Promise<number> =>
  askQuietClaude(env, opts, async (q) => {
    const until = Date.now() + (opts.waitMs ?? CONNECTORS_MS);
    for (;;) {
      const servers = await q.mcpServerStatus();
      const count = servers.filter((s) => (s.source ?? s.scope) === "claudeai").length;
      if (count > 0 || Date.now() >= until) return count;
      await new Promise((resolve) => setTimeout(resolve, LOOK_AGAIN_MS));
    }
  });

/** Options for a single-turn, tool-free Agent SDK prompt billed strictly to a subscription OAuth token. */
export type SubscriptionPromptOpts = {
  prompt: string;
  systemPrompt?: string;
  model?: string;
  token?: string;
  timeoutMs?: number;
  claude?: string;
  /** Told what the prompt cost at API prices, also when Claude Code stopped before it answered. */
  onCost?: (usd: number) => void;
};

const PROMPT_TIMEOUT_MS = 90_000;

function subscriptionPromptOptions(
  opts: SubscriptionPromptOpts,
  token: string,
  abortController: AbortController,
): Options {
  return {
    ...(opts.claude ? { pathToClaudeCodeExecutable: opts.claude } : {}),
    env: buildSdkEnv(process.env, { token }),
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
      opts.onCost?.(msg.total_cost_usd);
      if (msg.subtype !== "success") throw new Error(`Claude Code stopped: ${msg.subtype}`);
      return typeof msg.result === "string" ? msg.result : "";
    }
    throw new Error("Claude Code ended without a result");
  } finally {
    clearTimeout(timer);
  }
}
