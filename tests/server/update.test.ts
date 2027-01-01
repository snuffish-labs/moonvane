// The server's update against a GitHub that stands in for the real one, with a real package.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { haveFinished } from "../../src/server/look-after.js";
import { newestPackage, withPackage } from "../../src/server/update.js";
import { server } from "./host.js";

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

const atOnce = async () => undefined;

it("unpacks the newest release's package for as long as it is used", async () => {
  const get = gitHub();
  const newest = await newestPackage(get);
  expect(newest.version).toBe("0.2.0");
  let there = "";
  await withPackage(newest, get, atOnce, async (folder) => {
    there = folder;
    expect(readFileSync(join(folder, "hello"), "utf8")).toBe("hi");
  });
  expect(there).not.toBe("");
  expect(existsSync(there)).toBe(false);
});

it("uses no package that isn't the one that was published", async () => {
  const get = gitHub("something else");
  const used = withPackage(await newestPackage(get), get, atOnce, async () => expect.unreachable());
  await expect(used).rejects.toThrow("didn't arrive as it was published");
});

it("says when the newest release has nothing for a server", async () => {
  const get = async () => Response.json({ tag_name: "v0.1.0", assets: [{ name: "MoonVane-0.1.0.AppImage" }] });
  await expect(newestPackage(get)).rejects.toThrow("The newest release, 0.1.0, has no moonvane-server-0.1.0-linux-");
  await expect(newestPackage(async () => new Response("", { status: 403 }))).rejects.toThrow("GitHub answered 403");
});

it("waits with the package until it is time, and uses none when that fails", async () => {
  const get = gitHub();
  const newest = await newestPackage(get);
  const fails = () => Promise.reject(new Error("It waits for your answer"));
  await expect(withPackage(newest, get, fails, async () => expect.unreachable())).rejects.toThrow("for your answer");
});

it("lets the sessions that work finish first, and begins no other until the update is over", async () => {
  const printed = vi.spyOn(process.stdout, "write").mockReturnValue(true);
  onTestFinished(() => printed.mockRestore());
  const tasks = ["A", "B"].map((first, i) => ({
    ...{ type: "spawn", id: `s${i + 1}`, cwd: tmpdir(), args: [], trusted: "{}", first },
  }));
  const { runs, says, command } = server({ sessions: tasks, paused: null, limits: { atOnce: 1 } });
  await vi.waitFor(() => expect(runs[0]?.told).toHaveLength(1));
  let isOver = false;
  // It was told what to do, and hasn't said that it does it.
  const over = haveFinished(command, 20).then(() => (isOver = true));
  await vi.waitFor(async () => expect(await says("status")).toMatch(/s2 .*waits for the server's update/));
  expect(isOver).toBe(false);
  runs[0]?.say({ type: "turn" });
  runs[0]?.say({ type: "idle" });
  await over;
  expect(runs[1]?.told).toEqual([]);
  expect(printed.mock.calls.map(([text]) => String(text))).toEqual([
    expect.stringMatching(/^1 session works\. The update waits until they are done/),
  ]);
});

it("waits for no session that needs you, which would lose its question", async () => {
  const { starts, command } = server();
  const run = await starts("1", "Fix the cart");
  run.say({ type: "turn" });
  run.say({ type: "card", card: { id: "c", kind: "question", questions: [] } });
  await expect(haveFinished(command, 20)).rejects.toThrow('"Fix the cart" waits for your answer');
});
