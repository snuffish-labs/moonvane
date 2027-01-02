// The full-screen view against the server's real host. Only the terminal is a stand-in.
import { expect, it, vi } from "vitest";
import { view } from "../../src/server/view/view.js";
import { ends, server } from "./host.js";
import { terminal } from "./terminal.js";

vi.mock("../../src/server/update.js", async (real) => ({
  ...(await real<object>()),
  // The package that a test runs from is Node's own folder, and has no version.
  versionHere: () => "1.0.0",
  newestPackage: async () => ({ version: "1.0.0" }),
}));

function opened(command: string, inTerminal = async (_: string[]) => {}, on: string[] = []) {
  const at = terminal();
  const left = view(command, inTerminal, at.terminal, on);
  ends.push(() => at.input.write("\x03"));
  return { ...at, left };
}

const APPROVAL = { id: "a", kind: "approval" as const, tool: "Bash", detail: "npm test", change: null, rule: null };

it("follows the sessions, and answers one", async () => {
  const { command, starts } = server();
  const run = await starts("1", "Fix the cart");
  run.say({ type: "turn" });
  const { input, shows, text, output } = opened(command);
  await shows("◆ Fix the cart");
  run.say({ type: "card", card: APPROVAL as never });
  await shows("May it use Bash?");
  // What stood there before was another thing to press a key for.
  input.write("1");
  await new Promise((resolve) => setTimeout(resolve, 600));
  expect(run.told).not.toContainEqual(expect.objectContaining({ type: "answer" }));
  input.write("1");
  await vi.waitFor(() => expect(run.told).toContainEqual({ type: "answer", id: "a", answer: { decision: "allow" } }));
  await shows("Answered.");
  // The session hasn't put its card away yet, and you aren't asked it again.
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(text()).not.toContain("May it use");
  run.say({ type: "card-closed", id: "a" });

  Object.assign(output, { columns: 48, rows: 20 });
  output.emit("resize");
  await shows("jk choose");
});

it("takes one key for one question", async () => {
  const { command, starts } = server();
  const run = await starts("1", "Fix the cart");
  // Each question of a card is a new one to read, so a key pressed twice answers one.
  const options = [{ label: "Yes", description: "" }];
  const questions = ["One?", "Two?"].map((question) => ({ question, header: "", multiSelect: false, options }));
  run.say({ type: "card", card: { id: "q", kind: "question", questions } });
  const { input, shows } = opened(command);
  await shows("Asks: One?");
  await new Promise((resolve) => setTimeout(resolve, 600));
  input.write("11");
  await shows("Asks: Two?");
  expect(run.told).not.toContainEqual(expect.objectContaining({ id: "q" }));
});

it("does a word, and says what came of it", async () => {
  const { command, starts } = server();
  await starts("1", "Fix the cart");
  const { input, shows } = opened(command);
  await shows("Fix the cart");
  input.write("p");
  await shows("‖ paused");
  input.write(":start acme/none Look at it\r");
  await shows(/paused, so nothing new starts/);
  input.write(":dance\r");
  await shows("Fix the cart");
});

it("shows at once that the server is signed out, and switches the default provider in-view", async () => {
  const { command } = server();
  const { input, shows } = opened(command);
  await shows(/Accounts +Claude/);
  input.write(":provider antigravity\r");
  await shows("New sessions start with Antigravity.");
  await shows(/Accounts +agy out/);
  input.write(":provider claude\r");
  await shows("New sessions start with Claude.");
  input.write(":sign-out claude\r");
  await shows("The server is signed out of claude.");
  await shows(/Accounts +signed out/);
});

it("gives the terminal to a word that needs it, and takes it back", async () => {
  const { command } = server();
  const given: string[][] = [];
  const { input, shows, all, left, output } = opened(command, async (words) => {
    given.push(words);
    output.write(input.raw ? "raw" : "The words of `check`.");
    throw new Error("Something is wrong.");
  });
  await shows("No sessions.");
  input.write(":check\r");
  await vi.waitFor(() => expect(all()).toContain("Press any key to go back."));
  expect(given).toEqual([["check"]]);
  // Neither takes away what the word printed.
  const before = all();
  output.emit("resize");
  process.emit("SIGINT");
  expect(all()).toBe(before);
  expect(all().split("\x1b[?1049l").at(-1)).toMatch(/^The words of `check`\.Something is wrong\.\n/);
  input.write("x");
  await vi.waitFor(() => expect(all().split("\x1b[?1049h")).toHaveLength(3));
  expect(all()).toContain("Press any key to go back.\n\x1b[?1049h");
  input.write("q");
  await left;
  expect(input.raw).toBe(false);
  expect(all().endsWith("\x1b[?1049l")).toBe(true);
});

it("opens on a word: where it is written, or with it done", async () => {
  const { command } = server();
  await opened(command, undefined, ["clone"]).shows(":clone ");
  await opened(command, undefined, ["logs"]).shows("› Logs");
  const given: string[][] = [];
  const does = async (words: string[]) => void given.push(words);
  const signsIn = opened(command, does, ["sign-in", "github"]);
  await vi.waitFor(() => expect(signsIn.all()).toContain("Press any key"));
  expect(given[0]).toEqual(["sign-in", "github"]);
});

it("stays after an update that failed, so that you can read why", async () => {
  const { command } = server();
  const fails = async () => {
    throw new Error("GitHub can't be reached.");
  };
  const why = "GitHub can't be reached.\n\nPress any key to go back.";
  const view = opened(command, fails);
  await view.shows("No sessions.");
  view.input.write(":update\r");
  await vi.waitFor(() => expect(view.all()).toContain(why));
  view.input.write("x");
  await vi.waitFor(() => expect(view.all().split("\x1b[?1049h")).toHaveLength(3));
  view.input.write("q");
  await view.left;

  // One that was opened for the update is over once you have read it.
  const updates = opened(command, fails, ["update"]);
  await vi.waitFor(() => expect(updates.all()).toContain(why));
  updates.input.write("x");
  await updates.left;
  await opened(command, undefined, ["update"]).left;
  const now = opened(command);
  await now.shows("No sessions.");
  now.input.write(":update --now\r");
  await now.left;
});

it("takes a paste as text, and only where text goes", async () => {
  const { command, starts } = server();
  const run = await starts("1", "Fix the cart");
  const { input, shows, left } = opened(command);
  await shows("Fix the cart");
  input.write("\x1b[200~q\x1b[201~");
  input.write(":\x1b[200~start acme/api\nMake it\x1b[201~");
  await shows(":start acme/api Make it");
  expect(run.told).not.toContainEqual(expect.objectContaining({ type: "write" }));
  input.write("\x03");
  await left;
});

it("says that the server doesn't answer", async () => {
  const { shows } = opened("/nowhere/command");
  await shows("MoonVane doesn't run on this server.");
});
