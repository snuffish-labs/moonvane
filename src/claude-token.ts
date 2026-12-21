// MoonVane's Claude subscription token: kept encrypted in the profile via Electron's `safeStorage`, falling back to
// `~/.claude/settings.api-key.json`. Main holds it and never sends the token back to a page. No Electron import:
// main passes `safeStorage` and `checkClaudeAccount` in, and tests pass fakes.

import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { AuthError, type ClaudeAccount, DEFAULT_TOKEN_FILE, loadToken } from "@moonvane/core/env";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";

/** Where MoonVane's active Claude subscription token came from. */
export type ClaudeTokenSource = "keychain" | "file";

/** What Settings › Accounts shows for Claude: signed in (and via what), signed out, or why it failed. */
export type ClaudeAccountState =
  | { state: "signed-in"; via: ClaudeTokenSource; account: ClaudeAccount }
  | { state: "signed-out" }
  | { state: "error"; via: ClaudeTokenSource | null; error: string };

/** The part of Electron's `safeStorage` the token file uses. */
export type TokenCrypt = {
  isAsyncEncryptionAvailable(): Promise<boolean>;
  encryptStringAsync(text: string): Promise<Buffer>;
  decryptStringAsync(data: Buffer): Promise<{ shouldReEncrypt: boolean; result: string }>;
};

export type TokenFile = {
  read(): Promise<string | null>;
  write(token: string): Promise<void>;
  clear(): Promise<void>;
};

/** Checks a token pasted in Settings › Accounts at the IPC edge. */
export function claudeTokenOf(value: unknown): string {
  if (typeof value !== "string" || value.trim().length < 20) {
    throw new Error("Paste the subscription token printed by `claude setup-token`.");
  }
  return value.trim();
}

/** The subscription token kept in `file`, encrypted with `crypt` (mode 600). Refuses to save without a keychain. */
export function claudeTokenFile(file: string, crypt: TokenCrypt): TokenFile {
  return {
    async read(): Promise<string | null> {
      const data = await readJsonFile(file);
      if (data === undefined) return null;
      if (!isObject(data) || typeof data.token !== "string") {
        throw new Error(`${file} is not a MoonVane Claude token file`);
      }
      // The keychain key is named after the app, so a token kept before the rename to MoonVane may not decrypt.
      const { result } = await crypt.decryptStringAsync(Buffer.from(data.token, "base64")).catch((err: unknown) => {
        throw new Error(
          `The saved Claude token can't be decrypted (${err instanceof Error ? err.message : String(err)}). Paste it again in Settings › Accounts.`,
        );
      });
      return claudeTokenOf(result);
    },
    async write(token: string): Promise<void> {
      if (!(await crypt.isAsyncEncryptionAvailable())) {
        throw new Error(
          "This system has no keychain MoonVane can keep a token in. Put the token in ~/.claude/settings.api-key.json (chmod 600) instead.",
        );
      }
      const encrypted = (await crypt.encryptStringAsync(token)).toString("base64");
      await writeJsonAtomic(file, { token: encrypted }, 0o600);
    },
    clear: () => rm(file, { force: true }),
  };
}

export interface ClaudeAccountStoreDeps {
  file: TokenFile;
  verify: (token: string) => Promise<ClaudeAccount>;
  loadFileToken?: () => string;
  hasFileToken?: () => boolean;
  onChange?: () => void;
}

const MISSING_TOKEN_MSG =
  "No Claude subscription token saved. Paste one from `claude setup-token` in Settings › Accounts, or put it in ~/.claude/settings.api-key.json.";

/**
 * Owns MoonVane's encrypted Claude subscription token (`claude-token.json`) with fallback to
 * `~/.claude/settings.api-key.json`, keeping the decrypted token in memory for synchronous session/host starts.
 */
export class ClaudeAccountStore {
  private readonly file: TokenFile;
  private readonly verify: (token: string) => Promise<ClaudeAccount>;
  private readonly loadFileToken: () => string;
  private readonly hasFileToken: () => boolean;
  private readonly onChange: (() => void) | undefined;
  private keptToken: string | null = null;
  private loadError: string | null = null;
  // Serialize save/clear so concurrent Settings actions never overwrite each other.
  private queue: Promise<unknown> = Promise.resolve();

  constructor(deps: ClaudeAccountStoreDeps) {
    this.file = deps.file;
    this.verify = deps.verify;
    this.loadFileToken = deps.loadFileToken ?? (() => loadToken());
    this.hasFileToken = deps.hasFileToken ?? (() => existsSync(DEFAULT_TOKEN_FILE));
    this.onChange = deps.onChange;
  }

  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const done = this.queue.then(work);
    this.queue = done.catch(() => undefined);
    return done;
  }

  /** Reads and decrypts `claude-token.json` once at launch (or again when retrying an error). */
  async load(): Promise<void> {
    try {
      this.keptToken = await this.file.read();
      this.loadError = null;
    } catch (err) {
      this.keptToken = null;
      this.loadError = err instanceof Error ? err.message : String(err);
    }
  }

  /**
   * Synchronously resolves the active subscription token for session starts, read-only hosts and setup checks:
   * keychain token first, then `~/.claude/settings.api-key.json`. Throws `AuthError` if corrupt or missing.
   */
  token(): string {
    if (this.loadError !== null) throw new AuthError(this.loadError);
    if (this.keptToken !== null) return this.keptToken;
    if (!this.hasFileToken()) throw new AuthError(MISSING_TOKEN_MSG);
    return this.loadFileToken();
  }

  /** Checks the active token live with Claude Code for Settings › Accounts. */
  async account(): Promise<ClaudeAccountState> {
    if (this.loadError !== null) await this.load();
    if (this.loadError !== null) return { state: "error", via: "keychain", error: this.loadError };

    let resolved: { token: string; via: ClaudeTokenSource };
    if (this.keptToken !== null) {
      resolved = { token: this.keptToken, via: "keychain" };
    } else if (this.hasFileToken()) {
      try {
        resolved = { token: this.loadFileToken(), via: "file" };
      } catch (err) {
        return { state: "error", via: "file", error: err instanceof Error ? err.message : String(err) };
      }
    } else {
      return { state: "signed-out" };
    }

    try {
      const account = await this.verify(resolved.token);
      return { state: "signed-in", via: resolved.via, account };
    } catch (err) {
      return { state: "error", via: resolved.via, error: err instanceof Error ? err.message : String(err) };
    }
  }

  /** Verifies a pasted `claude setup-token` live with Claude Code, then keeps it encrypted in the profile. */
  setToken(raw: unknown): Promise<ClaudeAccountState> {
    const token = claudeTokenOf(raw);
    return this.inTurn(async () => {
      const account = await this.verify(token);
      await this.file.write(token);
      this.keptToken = token;
      this.loadError = null;
      this.onChange?.();
      return { state: "signed-in", via: "keychain", account };
    });
  }

  /** Removes the kept keychain token, falling back to `~/.claude/settings.api-key.json` if present. */
  clearToken(): Promise<ClaudeAccountState> {
    return this.inTurn(async () => {
      await this.file.clear();
      this.keptToken = null;
      this.loadError = null;
      this.onChange?.();
      return this.account();
    });
  }
}
