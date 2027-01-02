// The setup as a list of steps: what each asks, and going through it against the server's real host.
import { expect, it, vi } from "vitest";
import type { Part } from "../../src/server/look-after.js";
import { mayBeUnfinished, setUpHere } from "../../src/server/view/set-up.js";
import { canWork, commitsWords, nextStep, type Setup, setupScreen } from "../../src/server/view/steps.js";
import { READS_MS } from "../../src/server/view/terminal.js";
import { wordText } from "../../src/server/words.js";
import { accounts, ends, server } from "./host.js";
import { terminal } from "./terminal.js";

/** Controls `Date.now()` so a test advances past `READS_MS` without real sleeps. */
function readClock() {
  vi.useFakeTimers({ toFake: ["Date"] });
  ends.push(() => vi.useRealTimers());
  return () => vi.advanceTimersByTime(READS_MS);
}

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
  part("Antigravity", "right", "Signed in as sam@gmail.com", "sign-in antigravity"),
];
const AGY_MISSING = part("Antigravity", "out", "agy isn't installed");
const GITHUB = part("GitHub", "out", "Not signed in", "sign-in github");
const AZURE = part("Azure DevOps", "out", "az isn't installed");
const COMMITS = part("Commits", "wrong", "git doesn't know who makes them", "commits-as <name> <email>");
const LIMITS = part("Limits", "out", "Not chosen, so 3 at the same time", "limits at-once <how many>");
const PHONE = part("Your iPhone", "out", "None is paired", "pair");
const setupOf = (parts: Part[] | null, more: Partial<Setup> = {}): Setup => ({
  ...{ started: true, parts, own: null, memory: 8, skipped: [], pick: null, words: null, note: null },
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
  expect(shown(setupOf([...RIGHT, GITHUB, AZURE, COMMITS])).slice(0, 21)).toEqual([
    "",
    "  Set up MoonVane on this server",
    "  You can stop at any step. The same command goes on where you left.",
    "",
    "  ✓ This server       systemd, git and 40 GB free",
    "  ✓ MoonVane          Runs, and starts with the server",
    "  ✓ AI provider       Claude",
    "  ✓ Claude            Signed in as the max plan",
    "  ✓ Antigravity       Signed in as sam@gmail.com",
    "  › GitHub            Are your repositories on GitHub?",
    "",
    "                    › Sign in",
    "                      Skip   you can add it later",
    "",
    "  ○ Azure DevOps      For repositories there",
    "  ○ Commits           Who the sessions' commits are made by",
    "  ○ Limits            How many work at the same time",
    "  ○ Your iPhone       A code to scan, over Tailscale",
    "",
    "  ↑↓ choose   ↵ go on   esc stop here",
    "",
  ]);
});

it("asks which AI provider to start with before signing in, and lets an Antigravity-only server finish without Claude", () => {
  const base = RIGHT.slice(0, 2);
  const claudeOut = part("Claude", "wrong", "Not signed in", "sign-in claude");
  const agyOut = part("Antigravity", "out", "Not signed in", "sign-in antigravity");
  expect(nextStep(setupOf([...base, claudeOut, agyOut]))).toEqual({
    name: "AI provider",
    asks: "Which AI provider should sessions start with?",
    answers: [
      { label: "Claude", hint: "bundled with MoonVane", does: "run", words: ["provider", "claude"] },
      { label: "Antigravity", hint: "uses or installs the agy CLI", does: "run", words: ["provider", "antigravity"] },
    ],
    pick: 0,
  });
  // After choosing Antigravity when agy isn't installed, offers Look again or Use Claude instead.
  const agyMissingReq = part("Antigravity", "wrong", "agy isn't installed");
  const claudeOpt = part("Claude", "out", "Not signed in", "sign-in claude");
  expect(
    nextStep(setupOf([...base, claudeOpt, agyMissingReq], { defaultProvider: "antigravity", providerChosen: true })),
  ).toMatchObject({
    name: "Antigravity",
    asks: "agy isn't installed",
    answers: [{ does: "look" }, { label: "Use Claude instead", does: "run", words: ["provider", "claude"] }],
  });
  // Once Antigravity is signed in, Claude is optional and canWork is true without Claude.
  const agyIn = part("Antigravity", "right", "Signed in as sam@gmail.com", "sign-in antigravity");
  const ready = [...base, claudeOpt, agyIn, GITHUB, AZURE, { ...COMMITS, state: "right" as const }];
  expect(canWork(ready)).toBe(true);
  expect(nextStep(setupOf(ready, { defaultProvider: "antigravity", providerChosen: true }))).toMatchObject({
    name: "Claude",
    asks: "Also set up Claude on this server?",
    answers: [
      { label: "Sign in", does: "run", words: ["sign-in", "claude"] },
      { label: "Skip", hint: "you can add it later", does: "skip" },
    ],
  });
});

it("goes in order: the user first, then the accounts that are that user's", () => {
  const server = RIGHT.slice(0, 1);
  const down = part("MoonVane", "wrong", "MoonVane doesn't run on this server.");
  expect(nextStep(setupOf([...server, down]))).toMatchObject({ name: "MoonVane", answers: [{ words: ["setup"] }] });
  const old = [part("This server", "wrong", "It has no git. Install it first."), down];
  expect(nextStep(setupOf(old))).toEqual({
    ...{ name: "This server", asks: "It has no git. Install it first." },
    answers: [{ label: "Look again", does: "look" }],
    pick: 0,
  });
  const claude = part("Claude", "wrong", "Not signed in", "sign-in claude");
  // Once Claude is chosen as default, it can't be skipped while no AI provider is signed in.
  expect(nextStep(setupOf([...RIGHT.slice(0, 2), claude, AGY_MISSING], { providerChosen: true }))?.answers).toEqual([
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
  const limits = [...RIGHT, GITHUB, AZURE, { ...COMMITS, state: "right" as const }, LIMITS];
  // Half of the smallest server is for one session with its tests.
  const suggested = (memory: number) => nextStep(setupOf(limits, { skipped, memory }))?.pick;
  expect([4, 8, 16].map(suggested)).toEqual([0, 1, 2]);
  expect(shown(setupOf(limits, { skipped }))).toContain(
    "                    › 3   suggested for this server's 8 GB of memory",
  );
  const last = [...limits.slice(0, -1), { ...LIMITS, state: "right" as const }, PHONE];
  expect(nextStep(setupOf(last, { skipped }))?.answers).toMatchObject([{ words: ["pair"] }, { does: "skip" }]);
  expect(nextStep(setupOf(last, { skipped: [...skipped, "Your iPhone"] }))).toBeNull();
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

it("shows the end of a line that is wider than the terminal, with its cursor", () => {
  const words = { before: "Samantha Lee <samantha@example.com>", after: "" };
  const lines = setupScreen(
    setupOf([...RIGHT, { ...GITHUB, state: "right" }, { ...AZURE, state: "right" }, COMMITS], { words }),
    48,
    24,
  );
  const typed = lines.find((line) => line.some(({ on }) => on === "cursor"));
  expect(typed?.map(({ text }) => text).join("")).toMatch(/Name <email>: ….*@example\.com> +$/);
});

it("is for a server that sessions can't work on yet", async () => {
  expect(canWork([...RIGHT, GITHUB, AZURE, COMMITS])).toBe(false);
  // Whether Claude is signed in can't be told, which is no reason to ask for it.
  const claude = part("Claude", "wrong", "Can't tell. It didn't answer within 20 s");
  const parts = [...RIGHT.slice(0, 2), claude, GITHUB, { ...COMMITS, state: "right" as const }];
  expect(canWork(parts)).toBe(true);
  expect(canWork([part("MoonVane", "wrong", "MoonVane doesn't run on this server.")])).toBe(false);

  const { command, starts } = server();
  expect(await mayBeUnfinished("/nowhere/command")).toBe(true);
  await vi.waitFor(async () => expect(await mayBeUnfinished(command)).toBe(true));
  await starts("1", "Fix the cart");
  expect(await mayBeUnfinished(command)).toBe(false);
});

it("asks nothing where all is there", async () => {
  Object.assign(accounts, { commits: { state: "in", as: "sam@example.com" } });
  ends.push(() => Object.assign(accounts, { commits: { state: "out" } }));
  const { command } = server();
  const at = terminal();
  expect(await setUpHere(command, async () => {}, at.terminal)).toBe(true);
  expect(at.all()).not.toContain("Set up MoonVane");
});

it("answers no question that wasn't read, and none with what is pasted", async () => {
  const isRead = readClock();
  Object.assign(accounts, { azure: { state: "out" } });
  ends.push(() => Object.assign(accounts, { azure: { state: "missing" } }));
  const { command } = server();
  const at = terminal();
  const ran: string[][] = [];
  const done = setUpHere(command, async (words) => void ran.push(words), at.terminal);
  await at.shows("agy isn't installed");
  isRead();
  at.input.write("j\r");
  await at.shows("Are your repositories on GitHub?");
  isRead();
  at.input.write("\x1b[200~q\n\x1b[201~");
  // The second ↵ is for the question that the first one took away.
  at.input.write("j\r\r");
  await at.shows("Are your repositories on Azure DevOps?");
  expect(ran).toEqual([]);
  at.input.write("\x1b");
  expect(await done).toBe(false);
});

it("goes through what is left, and ends when all is done", async () => {
  const isRead = readClock();
  const { command } = server();
  const at = terminal();
  const ran: string[][] = [];
  const done = setUpHere(
    command,
    async (words) => {
      ran.push(words);
      if (words[0] === "sign-in" && ran.length === 1) throw new Error("gh didn't work.");
      if (words[0] === "limits") await wordText(words, command);
      else if (words[0] === "sign-in") Object.assign(accounts, { github: { state: "in", as: "sam" } });
      else Object.assign(accounts, { commits: { state: "in", as: words[2] } });
    },
    at.terminal,
  );
  ends.push(() => Object.assign(accounts, { github: { state: "out" }, commits: { state: "out" } }));
  await at.shows("agy isn't installed");
  isRead();
  at.input.write("j\r");
  await at.shows("Are your repositories on GitHub?");
  isRead();
  at.input.write("\r");
  await vi.waitFor(() => expect(at.all()).toContain("gh didn't work.\n\nPress any key to go back."));
  at.input.write("x");
  await at.shows("Are your repositories on GitHub?");
  isRead();
  at.input.write("\r");
  await at.shows(/✓ GitHub +Signed in as sam/);
  isRead();
  at.input.write("j\r");
  await at.shows("Who are the sessions' commits made by?");
  // The last answer is always to write one, whether or not the git of who runs this has a name.
  isRead();
  at.input.write("jj\r");
  await at.shows("Name <email>:");
  at.input.write("Sam\r");
  await at.shows("Write it as Sam Lee <sam@example.com>.");
  at.input.write(" Lee <sam@example.com>\r");
  await at.shows("How many sessions may work at the same time?");
  isRead();
  at.input.write("kk\r");
  await at.shows("Reach the server from your iPhone?");
  isRead();
  const before = at.all().length;
  at.input.write("\r");
  // The code has to stay until it was scanned.
  await vi.waitFor(() => expect(at.all().slice(before)).toContain("Press any key to go back."));
  at.input.write("x");
  await at.shows("Reach the server from your iPhone?");
  isRead();
  at.input.write("j\r");
  expect(await done).toBe(true);
  expect(ran).toEqual([
    ["sign-in", "github"],
    ["sign-in", "github"],
    ["commits-as", "Sam Lee", "sam@example.com"],
    ["limits", "at-once", "1"],
    ["pair"],
  ]);
  expect(at.input.raw).toBe(false);
});

it("stops where you leave it", async () => {
  const { command } = server();
  const at = terminal();
  const done = setUpHere(command, async () => {}, at.terminal);
  await at.shows("agy isn't installed");
  at.input.write("\x1b");
  expect(await done).toBe(false);
  expect(at.all().endsWith("\x1b[?1049l")).toBe(true);
});
