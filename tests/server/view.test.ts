// The full-screen view against the server's real host. Only the terminal is a stand-in.
import { PassThrough } from "node:stream";
import { expect, it, vi } from "vitest";
import { view } from "../../src/server/view/view.js";
import { ends, server } from "./host.js";

vi.mock("../../src/server/update.js", async (real) => ({
  ...(await real<object>()),
  // The package that a test runs from is Node's own folder, and has no version.
  versionHere: () => "1.0.0",
  newestPackage: async () => ({ version: "1.0.0" }),
}));

function terminal() {
  const input = Object.assign(new PassThrough(), {
    raw: false,
    setRawMode: (on: boolean) => Object.assign(input, { raw: on }),
  });
  const output = Object.assign(new PassThrough(), { columns: 100, rows: 24, getColorDepth: () => 24 });
  let all = "";
  output.on("data", (data: Buffer) => {
    all += data.toString();
  });
  const text = () => {
    const last = all.slice(all.lastIndexOf("\x1b[H"));
    // biome-ignore lint/suspicious/noControlCharactersInRegex: the colours that the view writes.
    return last.replace(/\x1b\[[\d;?]*[a-zA-Z]/g, "");
  };
  const shows = (what: string | RegExp) => vi.waitFor(() => expect(text()).toMatch(what), { timeout: 4000 });
  return { input, output, all: () => all, text, shows };
}

function opened(command: string, inTerminal = async (_: string[]) => {}) {
  const at = terminal();
  const left = view(command, inTerminal, at as unknown as Parameters<typeof view>[2]);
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
  input.write("q");
  await left;
  expect(input.raw).toBe(false);
  expect(all().endsWith("\x1b[?1049l")).toBe(true);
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
