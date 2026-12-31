// The setup as a list of steps: what each asks, and going through it against the server's real host.
import { expect, it, vi } from "vitest";
import type { Part } from "../../src/server/look-after.js";
import { setUpHere } from "../../src/server/view/set-up.js";
import { commitsWords, nextStep, type Setup, setupScreen } from "../../src/server/view/steps.js";
import { accounts, ends, server } from "./host.js";
import { terminal } from "./terminal.js";

// A computer that can be a server, whatever this one is.
vi.mock("node:fs", async (real) => {
  const fs = await real<typeof import("node:fs")>();
  return {
    ...fs,
    existsSync: (path: string) => path === "/run/systemd/system" || path.endsWith("bin/git") || fs.existsSync(path),
    statfsSync: () => ({ bavail: 40, bsize: 1e9 }),
  };
});
vi.stubGlobal("process", Object.create(process, { platform: { value: "linux" } }));

const part = (name: string, state: Part["state"], says: string, word?: string): Part => ({
  ...{ name, state, says },
  ...(word && { word }),
});
const RIGHT = [
  part("This server", "right", "systemd, git and 40 GB free"),
  part("MoonVane", "right", "Runs, and starts with the server"),
  part("Claude", "right", "Signed in as the max plan", "sign-in claude"),
];
const GITHUB = part("GitHub", "out", "Not signed in", "sign-in github");
const AZURE = part("Azure DevOps", "out", "az isn't installed");
const COMMITS = part("Commits", "wrong", "git doesn't know who makes them", "commits-as <name> <email>");
const setupOf = (parts: Part[] | null, more: Partial<Setup> = {}): Setup => ({
  ...{ parts, own: null, skipped: [], pick: 0, words: null, note: null },
  ...more,
});
const shown = (setup: Setup, columns = 100, rows = 24) =>
  setupScreen(setup, columns, rows).map((line) =>
    line
      .map(({ text }) => text)
      .join("")
      .trimEnd(),
  );

it("asks what is next, over what is done and what comes later", () => {
  expect(shown(setupOf([...RIGHT, GITHUB, AZURE, COMMITS])).slice(0, 18)).toEqual([
    "",
    "  Set up MoonVane on this server",
    "  You can stop at any step. The same command goes on where you left.",
    "",
    "  ✓ This server       systemd, git and 40 GB free",
    "  ✓ MoonVane          Runs, and starts with the server",
    "  ✓ Claude            Signed in as the max plan",
    "  › GitHub            Are your repositories on GitHub?",
    "",
    "                    › Sign in",
    "                      Skip   you can add it later",
    "",
    "  ○ Azure DevOps      For repositories there",
    "  ○ Commits           Who the sessions' commits are made by",
    "",
    "  ↑↓ choose   ↵ go on   esc stop here",
    "",
    "",
  ]);
});

it("goes in order: the user first, then the accounts that are that user's", () => {
  const server = RIGHT.slice(0, 1);
  const down = part("MoonVane", "wrong", "MoonVane doesn't run on this server.");
  expect(nextStep(setupOf([...server, down]))).toMatchObject({ name: "MoonVane", answers: [{ words: ["setup"] }] });
  const old = [part("This server", "wrong", "It has no git. Install it first."), down];
  expect(nextStep(setupOf(old))).toEqual({
    ...{ name: "This server", asks: "It has no git. Install it first." },
    answers: [{ label: "Look again", does: "look" }],
  });
  const claude = part("Claude", "wrong", "Not signed in", "sign-in claude");
  // The sessions can't do without it, so it can't be skipped.
  expect(nextStep(setupOf([...RIGHT.slice(0, 2), claude]))?.answers).toEqual([
    { label: "Sign in", does: "run", words: ["sign-in", "claude"] },
  ]);
  const left = [...RIGHT, GITHUB, AZURE, COMMITS];
  expect(nextStep(setupOf(left, { skipped: ["GitHub"] }))).toMatchObject({
    ...{ name: "Azure DevOps", asks: "az isn't installed" },
    answers: [{ does: "look" }, { does: "skip" }],
  });
  const skipped = ["GitHub", "Azure DevOps"];
  expect(nextStep(setupOf(left, { skipped }))?.answers).toMatchObject([{ does: "write" }]);
  const own = { name: "Sam Lee", email: "sam@example.com" };
  expect(nextStep(setupOf(left, { skipped, own }))?.answers[0]).toMatchObject({
    words: ["commits-as", "Sam Lee", "sam@example.com"],
  });
  expect(nextStep(setupOf([...left.slice(0, 5), { ...COMMITS, state: "right" }], { skipped }))).toBeNull();
});

it("fits a narrow and a low terminal", () => {
  for (const [columns, rows] of [
    [48, 20],
    [100, 9],
  ] as const) {
    const lines = shown(setupOf([...RIGHT, GITHUB, AZURE, COMMITS]), columns, rows);
    expect(lines).toHaveLength(rows);
    expect(lines.join("\n")).toContain("› Sign in");
    expect(lines.join("\n")).toContain("esc stop here");
  }
});

it("takes a name and an email as one writes them", () => {
  expect(commitsWords(" Sam Lee  <sam@example.com> ")).toEqual(["commits-as", "Sam Lee", "sam@example.com"]);
  for (const text of ["Sam", "<sam@example.com>", "Sam <sam>", "Sam sam@example.com"])
    expect(commitsWords(text)).toBeNull();
});

it("goes through what is left, and ends when all is done", async () => {
  const { command } = server();
  const at = terminal();
  const ran: string[][] = [];
  const done = setUpHere(
    command,
    async (words) => {
      ran.push(words);
      if (words[0] === "sign-in" && ran.length === 1) throw new Error("gh didn't work.");
      if (words[0] === "sign-in") Object.assign(accounts, { github: { state: "in", as: "sam" } });
      else Object.assign(accounts, { commits: { state: "in", as: words[2] } });
    },
    at.terminal,
  );
  ends.push(() => Object.assign(accounts, { github: { state: "out" }, commits: { state: "out" } }));
  await at.shows("Are your repositories on GitHub?");
  at.input.write("\r");
  await vi.waitFor(() => expect(at.all()).toContain("gh didn't work.\n\nPress any key to go back."));
  at.input.write("x");
  await at.shows("Are your repositories on GitHub?");
  at.input.write("\r");
  await at.shows(/✓ GitHub +Signed in as sam/);
  at.input.write("j\r");
  await at.shows("Who are the sessions' commits made by?");
  // The last answer is always to write one, whether or not the git of who runs this has a name.
  at.input.write("jj\r");
  await at.shows("Name <email>:");
  at.input.write("Sam\r");
  await at.shows("Write it as Sam Lee <sam@example.com>.");
  at.input.write(" Lee <sam@example.com>\r");
  expect(await done).toBe(true);
  expect(ran).toEqual([
    ["sign-in", "github"],
    ["sign-in", "github"],
    ["commits-as", "Sam Lee", "sam@example.com"],
  ]);
  expect(at.input.raw).toBe(false);
});

it("stops where you leave it", async () => {
  const { command } = server();
  const at = terminal();
  const done = setUpHere(command, async () => {}, at.terminal);
  await at.shows("Are your repositories on GitHub?");
  at.input.write("\x1b");
  expect(await done).toBe(false);
  expect(at.all().endsWith("\x1b[?1049l")).toBe(true);
});
