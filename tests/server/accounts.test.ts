// Who a server is signed in as, asked of tools that stand in for `claude`, `gh` and `az`, and of the real git.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { accountsHere, signOutHere } from "../../src/server/accounts.js";
import { accountParts, partsText } from "../../src/server/look-after.js";

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), "moonvane-accounts-"));
  // Only git from this computer: a real `gh` or `az` here could be signed in or slow, so each test stands in for both.
  symlinkSync(execFileSync("which", ["git"], { encoding: "utf8" }).trim(), join(folder, "git"));
  vi.stubEnv("PATH", folder);
  vi.stubEnv("GIT_CONFIG_GLOBAL", join(folder, "gitconfig"));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(folder, { recursive: true, force: true });
});

const tool = (name: string, script: string) =>
  writeFileSync(join(folder, name), `#!/bin/sh\n${script}\n`, { mode: 0o755 });

const said = async (
  claude = join(folder, "claude"),
  agy = join(folder, "agy"),
  defaultProvider?: "claude" | "antigravity",
) => partsText(accountParts(await accountsHere(claude, agy), defaultProvider));

it("says who each account is", async () => {
  tool("claude", `echo '{"loggedIn": true, "subscriptionType": "max"}'`);
  tool("agy", 'if [ "$1" = "--version" ]; then echo "0.14"; else echo "sam@gmail.com"; fi');
  tool("gh", "echo sam");
  tool("az", "echo sam@example.com");
  writeFileSync(join(folder, "gitconfig"), "[user]\n\temail = sam@example.com\n");
  expect(await said()).toBe(
    [
      "✓ Claude        Signed in as the max plan",
      "✓ Antigravity   Signed in as sam@gmail.com · agy 0.14",
      "✓ GitHub        Signed in as sam",
      "✓ Azure DevOps  Signed in as sam@example.com",
      "✓ Commits       Made as sam@example.com",
    ].join("\n"),
  );
});

it("says how to mend what sessions can't work without, and what is only left out", async () => {
  // As the real one does, with an exit code beside its answer.
  tool("claude", `echo '{"loggedIn": false}'; exit 1`);
  tool("gh", "echo 'To get started with GitHub CLI, please run:  gh auth login' >&2; exit 4");
  tool("az", "exit 1");
  expect((await said()).split("\n")).toEqual([
    "✗ Claude        Not signed in. `moonvane --remote-control sign-in claude` does it",
    "– Antigravity   agy isn't installed",
    "– GitHub        Not signed in. `moonvane --remote-control sign-in github` does it",
    "– Azure DevOps  Not signed in. `moonvane --remote-control sign-in azure` does it",
    "✗ Commits       git doesn't know who makes them. `moonvane --remote-control commits-as <name> <email>` does it",
  ]);
  expect(await said(join(folder, "nowhere"))).toContain("✗ Claude        claude isn't installed");
});

it("treats Claude and Antigravity as peers so an Antigravity-only server passes check", async () => {
  tool("claude", `echo '{"loggedIn": false}'; exit 1`);
  tool("agy", 'if [ "$1" = "--version" ]; then echo "0.14"; else echo "sam@gmail.com"; fi');
  tool("gh", "exit 1");
  tool("az", "exit 1");
  writeFileSync(join(folder, "gitconfig"), "[user]\n\temail = sam@example.com\n");
  const lines = (await said()).split("\n");
  expect(lines[0]).toBe("– Claude        Not signed in. `moonvane --remote-control sign-in claude` does it");
  expect(lines[1]).toBe("✓ Antigravity   Signed in as sam@gmail.com · agy 0.14");
  // When neither provider is signed in, the chosen default is the required one.
  tool("agy", 'if [ "$1" = "--version" ]; then echo "0.14"; else echo "Not signed in"; exit 1; fi');
  const agyDefault = (await said(join(folder, "claude"), join(folder, "agy"), "antigravity")).split("\n");
  expect(agyDefault[0]).toBe("– Claude        Not signed in. `moonvane --remote-control sign-in claude` does it");
  expect(agyDefault[1]).toBe("✗ Antigravity   Not signed in. `moonvane --remote-control sign-in antigravity` does it");
});

it("keeps the others' answers when one tool breaks, and doesn't take one that was ended for signed in", async () => {
  tool("claude", "echo oh no");
  tool("gh", "echo sam");
  tool("az", "kill -9 $$");
  const [claude, , github, azure] = (await said()).split("\n");
  expect(claude).toMatch(/^✗ Claude {8}Can't tell\. /);
  expect(github).toBe("✓ GitHub        Signed in as sam");
  expect(azure).toBe("– Azure DevOps  Can't tell. It was ended by SIGKILL");
});

it("doesn't take GitHub for signed out when it can't be reached", async () => {
  tool("claude", `echo '{"loggedIn": true}'`);
  tool("gh", "echo 'error connecting to api.github.com' >&2; exit 1");
  tool("az", "exit 1");
  expect(await said()).toContain("– GitHub        Can't tell. error connecting to api.github.com");
});

it("signs out with the tool that signed in, and says what that says when it can't", async () => {
  tool("claude", `echo "$@" > ${folder}/said`);
  tool("agy", `echo "$@" > ${folder}/agy-said`);
  tool("gh", "echo 'not logged in to any hosts' >&2; exit 1");
  await signOutHere("claude", join(folder, "claude"), join(folder, "agy"));
  expect(readFileSync(join(folder, "said"), "utf8")).toBe("auth logout\n");
  await signOutHere("antigravity", join(folder, "claude"), join(folder, "agy"));
  expect(readFileSync(join(folder, "agy-said"), "utf8")).toBe("logout\n");
  await expect(signOutHere("github", "claude", join(folder, "agy"))).rejects.toThrow("not logged in to any hosts");
  await expect(signOutHere("azure", "claude", join(folder, "agy"))).rejects.toThrow(
    "az isn't installed on the server.",
  );
});
