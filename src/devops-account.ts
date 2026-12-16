// Klådler's Azure DevOps sign-in (plan M3, R1): a personal access token, kept encrypted in the profile, or the Azure
// CLI's own sign-in. Main holds it and never hands it to a page. No Electron import: main passes `safeStorage` and
// `fetch` in, and tests fakes of both.

import { execFile } from "node:child_process";
import { readFile, rename, rm, writeFile } from "node:fs/promises";

/** How Klådler signs in to Azure DevOps. */
export type DevOpsSignIn = { kind: "token"; token: string } | { kind: "cli" };

/** Who the sign-in is, and the organizations it reaches. */
export type DevOpsAccount = { id: string; name: string; email: string; organizations: string[] };

/** The part of Electron's `safeStorage` the file uses. */
export type Crypt = {
  isEncryptionAvailable(): boolean;
  encryptString(text: string): Buffer;
  decryptString(data: Buffer): string;
};

/** The sign-in kept in `file`: the token encrypted with `crypt`, so the file alone gives nothing away. */
export function signInFile(file: string, crypt: Crypt) {
  return {
    /** The kept sign-in, or null when there is none. Throws on a file that isn't one. */
    async read(): Promise<DevOpsSignIn | null> {
      let text: string;
      try {
        text = await readFile(file, "utf8");
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw err;
      }
      const data: unknown = JSON.parse(text);
      if (typeof data !== "object" || data === null) throw new Error(`${file} is not an Azure DevOps sign-in`);
      const { kind, token } = data as Record<string, unknown>;
      if (kind === "cli") return { kind };
      if (kind === "token" && typeof token === "string") {
        return { kind, token: crypt.decryptString(Buffer.from(token, "base64")) };
      }
      throw new Error(`${file} is not an Azure DevOps sign-in`);
    },
    async write(signIn: DevOpsSignIn): Promise<void> {
      if (signIn.kind === "token" && !crypt.isEncryptionAvailable()) {
        throw new Error("This system has no keychain Klådler can keep a token in. Sign in with the Azure CLI instead.");
      }
      const data =
        signIn.kind === "token"
          ? { kind: "token", token: crypt.encryptString(signIn.token).toString("base64") }
          : { kind: "cli" };
      // Written whole, then renamed, so a crash never leaves half a file; readable by this user only.
      await writeFile(`${file}.tmp`, `${JSON.stringify(data)}\n`, { mode: 0o600 });
      await rename(`${file}.tmp`, file);
    },
    clear: () => rm(file, { force: true }),
  };
}

/** A sign-in from the Settings page, checked where it enters main. */
export function signInOf(value: unknown): DevOpsSignIn {
  if (typeof value === "object" && value !== null) {
    const { kind, token } = value as Record<string, unknown>;
    if (kind === "cli") return { kind };
    if (kind === "token" && typeof token === "string" && token.trim() !== "") return { kind, token: token.trim() };
  }
  throw new Error("A sign-in is a personal access token or the Azure CLI's sign-in");
}

/** Azure DevOps' own resource id: the CLI's token for it is the one its REST API takes. */
const DEVOPS_RESOURCE = "499b84ac-1321-427f-aa17-267ca6975798";
/** `az` from a Dock or Finder launch, which has no shell PATH: Homebrew's folders on Apple silicon and Intel. */
const AZ_PATHS = ["az", "/opt/homebrew/bin/az", "/usr/local/bin/az"];

type Run = (file: string, args: string[]) => Promise<string>;

const run: Run = (file, args) =>
  new Promise((resolve, reject) => {
    execFile(file, args, { timeout: 30_000 }, (err, stdout, stderr) => {
      if (err) reject(Object.assign(err, { stderr }));
      else resolve(stdout);
    });
  });

/** A token from the Azure CLI's sign-in (`az login`), which lasts about an hour; ask again for each use. */
export async function cliToken(runAz: Run = run): Promise<string> {
  for (const az of AZ_PATHS) {
    try {
      const out = await runAz(az, [
        "account",
        "get-access-token",
        "--resource",
        DEVOPS_RESOURCE,
        "--query",
        "accessToken",
        "--output",
        "tsv",
      ]);
      return out.trim();
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") continue;
      const said = String((err as { stderr?: unknown }).stderr ?? "").trim();
      throw new Error(`The Azure CLI has no sign-in Klådler can use. Run az login, then try again. ${said}`.trim());
    }
  }
  throw new Error("Klådler can't find the Azure CLI (az). Install it and run az login, or sign in with a token.");
}

/** The Authorization header for a sign-in. */
export async function authHeader(signIn: DevOpsSignIn, runAz?: Run): Promise<string> {
  if (signIn.kind === "token") return `Basic ${Buffer.from(`:${signIn.token}`).toString("base64")}`;
  return `Bearer ${await cliToken(runAz)}`;
}

const PROFILE = "https://app.vssps.visualstudio.com/_apis/profile/profiles/me?api-version=7.1";
const ACCOUNTS = "https://app.vssps.visualstudio.com/_apis/accounts";

/** One GET to Azure DevOps, as JSON. It answers a refused sign-in with a sign-in page, not a 401, so that is checked. */
async function getJson(url: string, auth: string, get: typeof fetch): Promise<Record<string, unknown>> {
  // Main waits on this before each sync, so a stalled connection must end.
  const res = await get(url, {
    headers: { Authorization: auth, Accept: "application/json" },
    signal: AbortSignal.timeout(60_000),
  });
  const json = res.headers.get("content-type")?.includes("application/json");
  if (res.status === 401 || res.status === 203 || (res.ok && !json)) {
    throw new Error(
      "Azure DevOps refused the sign-in. A token needs All accessible organizations, with Code (Read & write), Build (Read) and Identity (Read).",
    );
  }
  if (!res.ok) throw new Error(`Azure DevOps answered ${res.status} ${res.statusText} for ${new URL(url).pathname}`);
  const data: unknown = await res.json();
  if (typeof data !== "object" || data === null) throw new Error(`Azure DevOps sent no object for ${url}`);
  return data as Record<string, unknown>;
}

/** Who `auth` signs in as, and the organizations they are a member of, A to Z. */
export async function whoAmI(auth: string, get: typeof fetch = fetch): Promise<DevOpsAccount> {
  const { id, displayName, emailAddress, publicAlias } = await getJson(PROFILE, auth, get);
  if (typeof id !== "string" || typeof displayName !== "string" || typeof publicAlias !== "string") {
    throw new Error("Azure DevOps sent a profile without a name");
  }
  const { value } = await getJson(`${ACCOUNTS}?memberId=${encodeURIComponent(publicAlias)}&api-version=7.1`, auth, get);
  if (!Array.isArray(value)) throw new Error("Azure DevOps sent no list of organizations");
  const organizations = value
    .map((a: unknown) => (typeof a === "object" && a !== null ? (a as Record<string, unknown>).accountName : null))
    .filter((n): n is string => typeof n === "string")
    .sort((a, b) => a.localeCompare(b));
  return { id, name: displayName, email: typeof emailAddress === "string" ? emailAddress : "", organizations };
}
