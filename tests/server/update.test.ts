// The server's update against a GitHub that stands in for the real one, with a real package.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { newestPackage, withPackage } from "../../src/server/update.js";

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true });
});

const NAME = `moonvane-server-0.2.0-linux-${process.arch}.tar.gz`;

/** GitHub with a release 0.2.0. `sent`: what it sends in place of its package. */
function gitHub(sent?: string) {
  const folder = mkdtempSync(join(tmpdir(), "moonvane-release-"));
  folders.push(folder);
  mkdirSync(join(folder, "moonvane-server"));
  writeFileSync(join(folder, "moonvane-server/hello"), "hi");
  execFileSync("tar", ["-czf", join(folder, NAME), "-C", folder, "moonvane-server"]);
  const file = readFileSync(join(folder, NAME));
  const digest = `sha256:${createHash("sha256").update(file).digest("hex")}`;
  const assets = [
    { name: "MoonVane-0.2.0.AppImage" },
    { name: NAME, digest, browser_download_url: "https://files/it" },
  ];
  return async (url: string) =>
    url === "https://files/it" ? new Response(sent ?? file) : Response.json({ tag_name: "v0.2.0", assets });
}

it("unpacks the newest release's package for as long as it is used", async () => {
  const get = gitHub();
  const newest = await newestPackage(get);
  expect(newest.version).toBe("0.2.0");
  let there = "";
  await withPackage(newest, get, async (folder) => {
    there = folder;
    expect(readFileSync(join(folder, "hello"), "utf8")).toBe("hi");
  });
  expect(there).not.toBe("");
  expect(existsSync(there)).toBe(false);
});

it("uses no package that isn't the one that was published", async () => {
  const get = gitHub("something else");
  const used = withPackage(await newestPackage(get), get, async () => expect.unreachable());
  await expect(used).rejects.toThrow("didn't arrive as it was published");
});

it("says when the newest release has nothing for a server", async () => {
  const get = async () => Response.json({ tag_name: "v0.1.0", assets: [{ name: "MoonVane-0.1.0.AppImage" }] });
  await expect(newestPackage(get)).rejects.toThrow("The newest release, 0.1.0, has no moonvane-server-0.1.0-linux-");
  await expect(newestPackage(async () => new Response("", { status: 403 }))).rejects.toThrow("GitHub answered 403");
});
