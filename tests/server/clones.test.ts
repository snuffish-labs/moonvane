// Putting repositories on the server and taking them off, with real git and the real host.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { expect, it, onTestFinished, vi } from "vitest";
import { clearHalves, sourceOf } from "../../src/server/clones.js";
import { server } from "./host.js";

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-C", cwd, "-c", "user.name=T", "-c", "user.email=t@t", ...args], { encoding: "utf8" }).trim();

/** A server beside a bare repository acme/api, which is somewhere else. */
function beside() {
  const on = server();
  const origin = join(on.folder, "there", "acme", "api.git");
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", origin]);
  const first = join(on.folder, "first");
  execFileSync("git", ["clone", "-q", origin, first], { stdio: "ignore" });
  git(first, "commit", "-q", "--allow-empty", "-m", "One");
  git(first, "push", "-q", "origin", "HEAD:main");
  return { ...on, origin, repos: join(on.folder, "repos") };
}

it("clones a repository, and a session starts in a worktree of it", async () => {
  const { origin, repos, runs, says } = beside();
  expect(await says("clone", origin)).toMatch(/^acme\/api is on the server\./);
  expect(git(join(repos, "acme/api"), "remote", "get-url", "origin")).toBe(origin);
  expect(readdirSync(repos)).toEqual(["acme"]);
  await says("start", "Acme/API", "Add order export");
  expect(git(runs[0]?.opts.cwd ?? "", "log", "-1", "--format=%s")).toBe("One");
  await expect(says("clone", origin)).rejects.toThrow("The server already has acme/api.");
});

it("leaves nothing of a clone that fails, and says what git said", async () => {
  const { folder, repos, says } = beside();
  await expect(says("clone", join(folder, "there", "acme", "gone"))).rejects.toThrow("does not exist");
  expect(readdirSync(repos)).toEqual([]);
  // The host ended during one.
  mkdirSync(join(repos, ".cloning-a1", ".git"), { recursive: true });
  mkdirSync(join(repos, "acme"));
  clearHalves(repos);
  expect(readdirSync(repos)).toEqual(["acme"]);
});

it("says how to sign in when GitHub asks who the server is", async () => {
  const { says } = server();
  const gitHub = createServer((_, answer) => answer.writeHead(401, { "WWW-Authenticate": "Basic" }).end());
  await new Promise<void>((done) => gitHub.listen(0, "127.0.0.1", done));
  onTestFinished(() => {
    vi.unstubAllEnvs();
    gitHub.close();
  });
  vi.stubEnv("GIT_CONFIG_COUNT", "1");
  vi.stubEnv("GIT_CONFIG_KEY_0", `url.http://127.0.0.1:${(gitHub.address() as AddressInfo).port}/.insteadOf`);
  vi.stubEnv("GIT_CONFIG_VALUE_0", "https://github.com/");
  vi.stubEnv("no_proxy", "127.0.0.1");
  await expect(says("clone", "acme/shop-web")).rejects.toThrow(
    "sign the server in: `moonvane --remote-control sign-in github`.",
  );
});

it("deletes a repository with its worktrees once you are sure, and says what was only there", async () => {
  const { folder, origin, repos, runs, says } = beside();
  await says("clone", origin);
  const repo = join(repos, "acme/api");
  await expect(says("delete", "api")).rejects.toThrow(
    "Nothing of acme/api is only on this server.\nNothing is deleted",
  );
  await says("start", "api", "Add order export");
  const tree = runs[0]?.opts.cwd ?? "";
  writeFileSync(join(tree, "export.ts"), "export {};");
  git(tree, "add", "export.ts");
  git(tree, "commit", "-q", "-m", "Two");
  writeFileSync(join(tree, "new.ts"), "");
  git(repo, "config", "user.name", "T");
  git(repo, "config", "user.email", "t@t");
  writeFileSync(join(repo, "later.ts"), "");
  git(repo, "stash", "--include-untracked");
  await expect(says("delete", "api", "--yes")).rejects.toThrow("A session works in acme/api. Stop that first.");

  await says("stop", "s1");
  const only = `  ${tree}: 1 commit isn't pushed, 1 file isn't committed\n  ${repo}: 1 stash`;
  await expect(says("delete", "api")).rejects.toThrow(
    `Only on this server:\n${only}\nNothing is deleted yet. \`moonvane --remote-control delete acme/api --yes\` does it.`,
  );
  expect(existsSync(tree)).toBe(true);
  expect(await says("delete", "api", "--yes")).toBe(
    `acme/api is deleted, with its worktrees.\nOnly on this server it was:\n${only}`,
  );
  expect([existsSync(tree), existsSync(repo), existsSync(join(folder, "repos"))]).toEqual([false, false, true]);
  await expect(says("delete", "api", "--yes")).rejects.toThrow("The server has no repository api.");
});

it("clones over HTTPS, where the server's sign-ins are, from any address of GitHub and Azure DevOps", () => {
  const shop = { url: "https://github.com/acme/shop-web.git", name: "acme/shop-web", signIn: "github" };
  for (const address of [
    "acme/shop-web",
    "https://github.com/Acme/shop-web",
    "git@github.com:acme/shop-web.git",
    "https://sam:secret@github.com/acme/shop-web.git",
  ])
    expect(sourceOf(address)).toEqual(shop);
  const azure = { url: "https://dev.azure.com/acme/web%20shop/_git/api", name: "web-shop/api", signIn: "azure" };
  for (const address of [
    "https://dev.azure.com/acme/Web%20Shop/_git/api",
    "https://acme@dev.azure.com/acme/Web%20Shop/_git/api",
    "git@ssh.dev.azure.com:v3/acme/Web%20Shop/api",
  ])
    expect(sourceOf(address)).toEqual(azure);
  const elsewhere = "ssh://git@git.acme.dev:2222/tools/api.git";
  expect(sourceOf(elsewhere)).toEqual({ url: elsewhere, name: "tools/api" });
  for (const none of ["", "api", "https://git.acme.dev/../..", "../.."])
    expect(() => sourceOf(none)).toThrow("isn't a repository's address");
});
