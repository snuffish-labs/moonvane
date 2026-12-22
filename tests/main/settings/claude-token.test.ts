import { mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AuthError, type ClaudeAccount } from "@moonvane/core/env";
import { describe, expect, it, vi } from "vitest";
import {
  ClaudeAccountStore,
  claudeTokenFile,
  claudeTokenOf,
  type TokenCrypt,
} from "../../../src/main/settings/claude-token.js";

const tempDir = () => mkdtempSync(join(tmpdir(), "kladler-claude-token-"));
const TOKEN = `sk-ant-oat01-${"a".repeat(60)}`;
const FILE_TOKEN = `sk-ant-oat01-${"b".repeat(60)}`;
const ACCOUNT: ClaudeAccount = { email: "sam@example.com", organization: "Acme", subscriptionType: "max" };

function fakeCrypt(available = true): TokenCrypt {
  return {
    isAsyncEncryptionAvailable: async () => available,
    encryptStringAsync: async (text) => Buffer.from(`enc:${text}`, "utf8"),
    decryptStringAsync: async (data) => {
      const s = data.toString("utf8");
      if (!s.startsWith("enc:")) throw new Error("decryption failed");
      return { shouldReEncrypt: false, result: s.slice(4) };
    },
  };
}

describe("claudeTokenOf", () => {
  it("trims valid tokens and refuses short or non-string inputs", () => {
    expect(claudeTokenOf(`  ${TOKEN}\n`)).toBe(TOKEN);
    for (const bad of [null, undefined, 123, "", "   ", "too-short"]) {
      expect(() => claudeTokenOf(bad)).toThrow(/claude setup-token/);
    }
  });
});

describe("claudeTokenFile", () => {
  it("encrypts the token with safeStorage in a 0600 file and decrypts it back", async () => {
    const file = join(tempDir(), "claude-token.json");
    const store = claudeTokenFile(file, fakeCrypt(true));
    expect(await store.read()).toBeNull();

    await store.write(TOKEN);
    const raw = readFileSync(file, "utf8");
    expect(raw).not.toContain(TOKEN);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(await store.read()).toBe(TOKEN);

    await store.clear();
    expect(await store.read()).toBeNull();
  });

  it("refuses to write when the OS has no keychain", async () => {
    const file = join(tempDir(), "claude-token.json");
    const store = claudeTokenFile(file, fakeCrypt(false));
    await expect(store.write(TOKEN)).rejects.toThrow(/no keychain/);
    expect(await store.read()).toBeNull();
  });

  it("asks for the token again when the keychain can't decrypt it", async () => {
    const file = join(tempDir(), "claude-token.json");
    writeFileSync(file, JSON.stringify({ token: Buffer.from("kept under another app's key").toString("base64") }));
    const store = claudeTokenFile(file, fakeCrypt(true));
    await expect(store.read()).rejects.toThrow(
      "The saved Claude token can't be decrypted (decryption failed). Paste it again in Settings › Accounts.",
    );
  });

  it("rejects a malformed token file", async () => {
    const file = join(tempDir(), "claude-token.json");
    writeFileSync(file, JSON.stringify({ wrong: true }));
    const store = claudeTokenFile(file, fakeCrypt(true));
    await expect(store.read()).rejects.toThrow(/not a MoonVane Claude token file/);
  });
});

describe("ClaudeAccountStore", () => {
  it("verifies live before saving, prefers keychain over file fallback, and notifies on change", async () => {
    const file = join(tempDir(), "claude-token.json");
    const onChange = vi.fn();
    const verify = vi.fn(async () => ACCOUNT);
    const store = new ClaudeAccountStore({
      file: claudeTokenFile(file, fakeCrypt(true)),
      verify,
      loadFileToken: () => FILE_TOKEN,
      hasFileToken: () => true,
      onChange,
    });
    await store.load();
    // Before saving in keychain, falls back to ~/.claude/settings.api-key.json.
    expect(store.token()).toBe(FILE_TOKEN);
    expect(await store.account()).toEqual({ state: "signed-in", via: "file", account: ACCOUNT });

    // Saving verifies the new token and switches to keychain.
    const saved = await store.setToken(TOKEN);
    expect(saved).toEqual({ state: "signed-in", via: "keychain", account: ACCOUNT });
    expect(verify).toHaveBeenLastCalledWith(TOKEN);
    expect(store.token()).toBe(TOKEN);
    expect(onChange).toHaveBeenCalledTimes(1);

    // A fresh store loads the encrypted keychain token back.
    const reloaded = new ClaudeAccountStore({
      file: claudeTokenFile(file, fakeCrypt(true)),
      verify,
      loadFileToken: () => FILE_TOKEN,
      hasFileToken: () => false,
    });
    await reloaded.load();
    expect(reloaded.token()).toBe(TOKEN);

    // Clearing falls back to the file when present, or signed-out when absent.
    const afterClear = await store.clearToken();
    expect(afterClear).toEqual({ state: "signed-in", via: "file", account: ACCOUNT });
    expect(store.token()).toBe(FILE_TOKEN);
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("writes nothing when live verification fails", async () => {
    const file = join(tempDir(), "claude-token.json");
    const onChange = vi.fn();
    const store = new ClaudeAccountStore({
      file: claudeTokenFile(file, fakeCrypt(true)),
      verify: async () => {
        throw new AuthError("Refusing to run: invalid token");
      },
      hasFileToken: () => false,
      onChange,
    });
    await store.load();
    await expect(store.setToken(TOKEN)).rejects.toThrow(/invalid token/);
    expect(await store.account()).toEqual({ state: "signed-out" });
    expect(() => store.token()).toThrow(AuthError);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("surfaces a corrupt keychain file instead of silently falling back", async () => {
    const file = join(tempDir(), "claude-token.json");
    writeFileSync(file, "{not json");
    const store = new ClaudeAccountStore({
      file: claudeTokenFile(file, fakeCrypt(true)),
      verify: async () => ACCOUNT,
      loadFileToken: () => FILE_TOKEN,
      hasFileToken: () => true,
    });
    await store.load();
    expect(() => store.token()).toThrow(AuthError);
    const state = await store.account();
    expect(state.state).toBe("error");
    if (state.state === "error") expect(state.via).toBe("keychain");

    // Clearing recovers cleanly back to the fallback file.
    expect(await store.clearToken()).toEqual({ state: "signed-in", via: "file", account: ACCOUNT });
  });

  it("reports a broken fallback file as a file error, not signed-out", async () => {
    const file = join(tempDir(), "claude-token.json");
    const store = new ClaudeAccountStore({
      file: claudeTokenFile(file, fakeCrypt(true)),
      verify: async () => ACCOUNT,
      loadFileToken: () => {
        throw new AuthError("Token file must be private: run chmod 600");
      },
      hasFileToken: () => true,
    });
    await store.load();
    expect(await store.account()).toEqual({
      state: "error",
      via: "file",
      error: "Token file must be private: run chmod 600",
    });
  });
});
