// A file in the profile that no session can write for MoonVane to believe: encrypted with a key from the system's
// keychain. No Electron import: main passes `safeStorage` in, and tests a fake.

import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import type { TokenCrypt } from "./claude-token.js";

export type SealedFile = {
  file: string;
  crypt: Pick<TokenCrypt, "encryptStringAsync" | "decryptStringAsync">;
  /** Whether `crypt` works on this computer. */
  canKeep: () => Promise<boolean>;
  /** Whether this was encrypted so that no other program could have written it. */
  isSafe: (encrypted: Buffer) => boolean;
};

/**
 * Whether the system's keychain encrypted this. On Linux decrypting also takes what a key that anybody knows encrypted
 * (`v10`), also when there is a password store, and a session can write that. Encrypting uses that key too when no store
 * answers, whichever one Electron names.
 */
export const byKeychain = (encrypted: Buffer, platform: NodeJS.Platform): boolean =>
  platform !== "linux" || /^v1[12]/.test(encrypted.toString("latin1", 0, 3));

/** Whether what is written on this computer is safe there. */
export const canSeal = async ({ canKeep, crypt, isSafe }: SealedFile): Promise<boolean> =>
  (await canKeep()) && isSafe(await crypt.encryptStringAsync("{}"));

/** What the file holds under `name`; undefined when it isn't there. Throws when something else wrote it. */
export async function readSealed({ file, crypt, isSafe }: SealedFile, name: string): Promise<unknown> {
  const data = await readJsonFile(file);
  if (data === undefined) return undefined;
  const sealed = isObject(data) ? data[name] : undefined;
  if (typeof sealed !== "string") throw new Error("It isn't a file of MoonVane's.");
  const encrypted = Buffer.from(sealed, "base64");
  if (!isSafe(encrypted)) throw new Error("The keychain didn't encrypt it, so something else wrote it.");
  const { result } = await crypt.decryptStringAsync(encrypted);
  return JSON.parse(result);
}

export async function writeSealed({ file, crypt }: SealedFile, name: string, value: unknown): Promise<void> {
  const sealed = (await crypt.encryptStringAsync(JSON.stringify(value))).toString("base64");
  await writeJsonAtomic(file, { [name]: sealed }, 0o600);
}
