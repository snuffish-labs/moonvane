// A newer MoonVane for the server: the package of the newest release, checked against what GitHub says it holds.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { isObject } from "@moonvane/core/json-file";

const LATEST = "https://api.github.com/repos/snuffish-labs/moonvane/releases/latest";

export type Get = (url: string) => Promise<Response>;

/** `fetch`, whose own error only says that it failed. */
export const fromGitHub: Get = (url) =>
  fetch(url).catch((err: Error) => {
    throw new Error(`GitHub can't be reached: ${err.cause instanceof Error ? err.cause.message : err.message}`);
  });

type Package = { version: string; url: string; sha256: string };

/** The version of the package that this runs from. */
export function versionHere(): string {
  const said: unknown = JSON.parse(readFileSync(join(dirname(dirname(process.execPath)), "package.json"), "utf8"));
  if (!isObject(said) || typeof said.version !== "string") throw new Error("This MoonVane doesn't say its version.");
  return said.version;
}

/** The newest release's package for a server. */
export async function newestPackage(get: Get): Promise<Package> {
  const res = await get(LATEST);
  if (!res.ok) throw new Error(`GitHub answered ${res.status} when asked for the newest release.`);
  const release: unknown = await res.json();
  const { tag_name: tag, assets } = isObject(release) ? release : {};
  if (typeof tag !== "string" || !Array.isArray(assets))
    throw new Error("GitHub's newest release has no tag or no files.");
  const version = tag.replace(/^v/, "");
  const name = `moonvane-server-${version}-linux-${process.arch}.tar.gz`;
  const file: unknown = assets.find((asset) => isObject(asset) && asset.name === name);
  if (!isObject(file)) throw new Error(`The newest release, ${version}, has no ${name}.`);
  const { browser_download_url: url, digest } = file;
  const sha256 = typeof digest === "string" ? /^sha256:([0-9a-f]{64})$/.exec(digest)?.[1] : undefined;
  if (typeof url !== "string" || !sha256) throw new Error(`GitHub doesn't say where ${name} is or what it holds.`);
  return { version, url, sha256 };
}

/** What ends the command: ⌃C, a connection to the server that is lost, and a kill. */
const ENDS = ["SIGINT", "SIGHUP", "SIGTERM"] as const;
const ignored = () => undefined;

/**
 * Has `use` work on the unpacked package, once `isTime`. The package goes again after that. Throws when it isn't what
 * GitHub said.
 */
export async function withPackage(
  { url, sha256 }: Package,
  get: Get,
  isTime: () => Promise<void>,
  use: (folder: string) => Promise<void>,
): Promise<void> {
  const folder = mkdtempSync(join(tmpdir(), "moonvane-update-"));
  const clears = () => rmSync(folder, { recursive: true, force: true });
  const stopped = () => {
    clears();
    process.exit(130);
  };
  for (const signal of ENDS) process.on(signal, stopped);
  try {
    const res = await get(url);
    if (!res.ok || !res.body) throw new Error(`GitHub answered ${res.status} when asked for the package.`);
    const file = join(folder, "package.tar.gz");
    const hash = createHash("sha256");
    const hashes = new Transform({
      transform: (chunk: Buffer, _, done) => {
        hash.update(chunk);
        done(null, chunk);
      },
    });
    await pipeline(
      Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]),
      hashes,
      createWriteStream(file),
    );
    if (hash.digest("hex") !== sha256) throw new Error("The package didn't arrive as it was published. Try again.");
    execFileSync("tar", ["-xzf", file, "-C", folder]);
    await isTime();
    // From here ⌃C and a lost connection end only what runs then, such as sudo, and `use` sets right what that leaves.
    for (const signal of ENDS) process.off(signal, stopped).on(signal, ignored);
    await use(join(folder, "moonvane-server"));
  } finally {
    for (const signal of ENDS) process.off(signal, stopped).off(signal, ignored);
    clears();
  }
}
