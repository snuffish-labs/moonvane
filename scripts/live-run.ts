// `npm run live`: what the same small tasks cost plain and through the built app, with the real Claude Code. Each run
// has a throwaway project, and both ways run Claude Code with the same settings (`live-run-claude.mjs`). It spends real
// usage of the plan Claude Code is signed in to, so nothing runs it by itself.

import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { claudePath } from "@moonvane/core/env";
import { _electron as electron } from "playwright-core";

type Tokens = {
  inputTokens: number;
  cacheCreationInputTokens: number;
  cacheReadInputTokens: number;
  outputTokens: number;
};
/** What `live-run-claude.mjs` writes down of one Claude Code. */
export type Note = { at: number } & (
  | { kind: "start" | "said" | "text" }
  | { kind: "asked"; what: string }
  | { kind: "init"; tools: string[] }
  | { kind: "request"; usage: Record<string, unknown> }
  | { kind: "tool"; id: string; name: string; input: unknown }
  | { kind: "failed"; id: string }
  | { kind: "result"; error: boolean; words: string; turns: number; usd: number; modelUsage: Record<string, Tokens> }
);
/** What came of one message. */
export type Turn = Tokens & {
  turns: number;
  usd: number;
  /** From the message to Claude's first words; null when it said none. */
  firstTextMs: number | null;
  words: string;
  /** The tools it called that worked. */
  tools: { name: string; input: unknown }[];
};
type Way = "plain" | "app";
type Task = {
  name: string;
  prompts: { row: string; words: string; right: (turn: Turn, project: string, way: Way) => boolean }[];
};

const root = resolve(import.meta.dirname, "..");
const GIVE_UP = 300_000;
const NAMES = ["inputTokens", "cacheCreationInputTokens", "cacheReadInputTokens", "outputTokens"] as const;

const FILES = {
  "package.json": `${JSON.stringify({ name: "shop", type: "module", scripts: { test: "node --test" } }, null, 2)}\n`,
  "src/cart.js": `export function total(items) {
  return items.reduce((sum, item) => sum + item.price, 0);
}
`,
  "src/delivery.js": `export const DELIVERY = {
  letter: { price: 4, days: 5, maxKilos: 1 },
  parcel: { price: 9, days: 3, maxKilos: 20 },
  courier: { price: 25, days: 1, maxKilos: 50 },
};

export function deliveryPrice(way, sum) {
  return sum >= 100 ? 0 : DELIVERY[way].price;
}
`,
  "test/cart.test.js": `import assert from "node:assert";
import { test } from "node:test";
import { total } from "../src/cart.js";

test("counts how many of each there are", () => {
  assert.strictEqual(total([{ price: 5, count: 3 }, { price: 2, count: 1 }]), 17);
});
`,
};

const git = (project: string, ...args: string[]) =>
  execFileSync("git", ["-C", project, "-c", "user.name=Live", "-c", "user.email=live@example.com", ...args], {
    encoding: "utf8",
  });
const testsPass = (project: string) => {
  try {
    execFileSync("npm", ["test"], { cwd: project, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
};
const opened = (turn: Turn) => turn.tools.filter(({ name }) => name.endsWith("__surface_open"));

const TASKS: Task[] = [
  {
    name: "word",
    prompts: [
      { row: "One word", words: "Reply with the single word ok.", right: ({ words }) => /^ok\.?$/i.test(words.trim()) },
      {
        row: "A second message",
        words: "Now reply with the single word done.",
        right: ({ words }) => /^done\.?$/i.test(words.trim()),
      },
    ],
  },
  {
    name: "fix",
    prompts: [
      {
        row: "A small fix",
        words: "npm test fails. Fix the bug. Don't change the tests.",
        right: (_, project) => git(project, "status", "--porcelain").trim() === "M src/cart.js" && testsPass(project),
      },
    ],
  },
  {
    name: "question",
    prompts: [
      {
        row: "A question",
        words:
          "Which function makes delivery free for big orders? Answer with its file, line and name in one sentence.",
        right: ({ words }) => /delivery\.js/.test(words) && /\b[78]\b/.test(words) && words.includes("deliveryPrice"),
      },
    ],
  },
  {
    name: "show",
    prompts: [
      {
        row: "Show something",
        words: "Show me how our three ways of delivery compare on price, days and weight.",
        right: (turn, _, way) => {
          const shown = way === "app" ? JSON.stringify(opened(turn)) : turn.words;
          return ["letter", "parcel", "courier"].every((one) => shown.toLowerCase().includes(one));
        },
      },
    ],
  },
];

/** What came of each message of a session. Claude Code counts from its start, so each is what came on top. */
export function turnsOf(notes: readonly Note[]): Turn[] {
  const turns: Turn[] = [];
  let since: Note[] = [];
  let before: Tokens & { usd: number } = { ...zero(), usd: 0 };
  for (const note of notes) {
    since.push(note);
    if (note.kind !== "result") continue;
    if (note.error) throw new Error(`Claude Code stopped: ${note.words}`);
    const now = { ...sum(Object.values(note.modelUsage)), usd: note.usd };
    const said = since.find((n) => n.kind === "said");
    const text = since.find((n) => n.kind === "text");
    const failed = new Set(since.flatMap((n) => (n.kind === "failed" ? [n.id] : [])));
    const tokens = zero();
    for (const name of NAMES) tokens[name] = now[name] - before[name];
    turns.push({
      ...tokens,
      turns: note.turns,
      usd: now.usd - before.usd,
      firstTextMs: said && text ? text.at - said.at : null,
      words: note.words,
      tools: since.flatMap((n) => (n.kind === "tool" && !failed.has(n.id) ? [{ name: n.name, input: n.input }] : [])),
    });
    before = now;
    since = [];
  }
  return turns;
}

const zero = (): Tokens => ({ inputTokens: 0, cacheCreationInputTokens: 0, cacheReadInputTokens: 0, outputTokens: 0 });
function sum(all: readonly Tokens[]): Tokens {
  const total = zero();
  for (const one of all) for (const name of NAMES) total[name] += one[name];
  return total;
}

/** One run's folder: the project, a home for the app, and what each Claude Code it started wrote down. */
class Place {
  readonly project: string;
  readonly home: string;
  readonly claude: string;
  readonly env: Record<string, string>;
  private readonly log: string;

  constructor(top: string, model: string) {
    this.project = join(top, "shop");
    this.home = join(top, "home");
    this.claude = join(top, "claude.mjs");
    this.log = join(top, "log");
    for (const [name, text] of Object.entries(FILES)) {
      mkdirSync(dirname(join(this.project, name)), { recursive: true });
      writeFileSync(join(this.project, name), text);
    }
    git(this.project, "init", "-q", "-b", "main");
    git(this.project, "add", ".");
    git(this.project, "commit", "-q", "-m", "First");
    mkdirSync(this.log);
    const wrapper = readFileSync(join(import.meta.dirname, "live-run-claude.mjs"), "utf8");
    writeFileSync(this.claude, `#!${process.execPath}\n${wrapper}`, { mode: 0o755 });
    const named = ["PATH", "DISPLAY", "XAUTHORITY", "USER", "LOGNAME", "SHELL", "LANG"];
    this.env = {
      ...Object.fromEntries(named.flatMap((name) => (process.env[name] ? [[name, process.env[name]]] : []))),
      MOONVANE_LIVE_RUN: JSON.stringify({ claude: claudePath(), home: homedir(), log: this.log, model }),
    };
  }

  /** The notes of each Claude Code that was started, the oldest first. */
  notes(): Note[][] {
    return readdirSync(this.log)
      .sort()
      .map((name) =>
        readFileSync(join(this.log, name), "utf8")
          .split("\n")
          .slice(0, -1)
          .map((line) => JSON.parse(line) as Note),
      );
  }

  /** Waits for the end of what message `n` set off. */
  async answered(n: number): Promise<void> {
    for (const until = Date.now() + GIVE_UP; ; await new Promise((done) => setTimeout(done, 100))) {
      if (this.notes().some((notes) => notes.filter((note) => note.kind === "result").length >= n)) return;
      if (Date.now() > until) throw new Error(`Claude Code didn't end its answer in ${GIVE_UP / 60_000} minutes`);
    }
  }
}

async function plain(place: Place, prompts: readonly string[]): Promise<void> {
  const args = [
    "--output-format",
    "stream-json",
    "--input-format",
    "stream-json",
    "--verbose",
    "--include-partial-messages",
  ];
  const child = spawn(place.claude, args, {
    cwd: place.project,
    env: { ...place.env, HOME: homedir() },
    stdio: ["pipe", "pipe", "inherit"],
  });
  const ended = new Promise<never>((_, fail) => {
    child.once("error", fail);
    child.once("exit", (code) => fail(new Error(`Claude Code ended (code ${code}) before it answered`)));
  });
  // Also when it ends after the last answer, where nothing waits for it any more.
  ended.catch(() => undefined);
  try {
    // The app has Claude Code ready before you write, so the clock starts from there here too.
    const ready = new Promise<void>((done) => {
      child.stdout.on("data", (data: Buffer) => data.includes('"control_response"') && done());
    });
    const send = (msg: unknown) => child.stdin.write(`${JSON.stringify(msg)}\n`);
    send({ type: "control_request", request_id: "ready", request: { subtype: "initialize" } });
    await Promise.race([ready, ended]);
    for (const [at, words] of prompts.entries()) {
      send({ type: "user", message: { role: "user", content: words }, parent_tool_use_id: null });
      await Promise.race([place.answered(at + 1), ended]);
    }
  } finally {
    child.stdin.end();
    child.kill();
  }
}

async function throughApp(place: Place, prompts: readonly string[]): Promise<void> {
  const profile =
    process.platform === "darwin"
      ? join(place.home, "Library", "Application Support", "MoonVane")
      : join(place.home, ".config", "moonvane");
  mkdirSync(profile, { recursive: true });
  writeFileSync(join(profile, "settings.json"), JSON.stringify({ claudeLogin: true }));
  const env = {
    ...{ ...place.env, HOME: place.home, XDG_CONFIG_HOME: join(place.home, ".config"), MOONVANE_CLAUDE: place.claude },
    // macOS finds the home folder without HOME, so Electron would open the user's real profile.
    CFFIXED_USER_HOME: place.home,
  };
  const args = [root, ...(process.platform === "linux" ? ["--no-sandbox"] : []), "--dir", place.project];
  const app = await electron.launch({ args, cwd: root, env, timeout: 60_000 });
  const ended = new Promise((done) => app.process().once("exit", done));
  try {
    const page = await app.firstWindow();
    const box = page.locator(".kd-session-view textarea.kd-composer-box");
    for (const [at, words] of prompts.entries()) {
      await box.click({ timeout: 60_000 });
      await page.keyboard.insertText(words);
      await page.keyboard.press("Enter");
      await place.answered(at + 1);
    }
  } finally {
    // Quitting would ask first if a session still has a card.
    await app.evaluate(({ app }) => app.exit(0)).catch(() => undefined);
    await ended;
  }
}

export type Row = { row: string; way: Way; run: number; turn: Turn; right: boolean };

/** A line for each message: its tokens, turns, cost, time to Claude's first words, and whether it was right. */
export function table(rows: readonly Row[]): string {
  const head = ["", "", "Input", "Written", "Read", "Output", "Turns", "Cost", "First words", "Right"];
  // The runs of each message together, plain first.
  const order = [...new Set(rows.map(({ row }) => row))];
  const place = ({ row, way, run }: Row) => order.indexOf(row) * 1000 + (way === "app" ? 100 : 0) + run;
  const sorted = [...rows].sort((a, b) => place(a) - place(b));
  const cells = sorted.map(({ row, way, run, turn, right }) => [
    `${row}, ${run}`,
    way === "app" ? "MoonVane" : "Plain",
    ...NAMES.map((name) => turn[name].toLocaleString("en-US")),
    `${turn.turns}`,
    `$${turn.usd.toFixed(4)}`,
    turn.firstTextMs === null ? "None" : `${(turn.firstTextMs / 1000).toFixed(1)} s`,
    right ? "Yes" : "No",
  ]);
  const all = [head, ...cells];
  const wide = head.map((_, at) => Math.max(...all.map((line) => line[at]?.length ?? 0)));
  return all
    .map((line) =>
      line.map((cell, at) => (at < 2 ? cell.padEnd(wide[at] ?? 0) : cell.padStart(wide[at] ?? 0))).join("  "),
    )
    .join("\n");
}

/** One session of a task, plain or through the app: a row for each message, and how many Claude Codes it started. */
async function session(
  { name, prompts }: Task,
  { way, run, model, folder }: { way: Way; run: number; model: string; folder: string },
): Promise<{ rows: Row[]; started: number }> {
  const place = new Place(join(folder, `${name}-${way}-${run}`), model);
  const words = prompts.map((prompt) => prompt.words);
  await (way === "app" ? throughApp(place, words) : plain(place, words));
  const all = place.notes();
  const turns = turnsOf(all.find((notes) => notes.some(({ kind }) => kind === "said")) ?? []);
  const rows = prompts.flatMap(({ row, right }, at) => {
    const turn = turns[at];
    return turn ? [{ row, way, run, turn, right: right(turn, place.project, way) }] : [];
  });
  return { rows, started: all.length };
}

async function live(tasks: readonly Task[], runs: number, model: string): Promise<void> {
  const ways = ["plain", "app"] as const;
  const numbers = Array.from({ length: runs }, (_, at) => at + 1);
  const all = tasks.flatMap((task) => numbers.flatMap((run) => ways.map((way) => ({ task, way, run }))));
  // Kept, so that what a session did can be read afterwards.
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "moonvane-live-")));
  process.stdout.write(
    `Starts ${all.length} real sessions on ${model}, which use the plan Claude Code is signed in to.\n`,
  );
  const rows: Row[] = [];
  const started: number[] = [];
  for (const { task, way, run } of all) {
    const which = `${task.name}, ${way}, run ${run}`;
    try {
      const done = await session(task, { way, run, model, folder });
      rows.push(...done.rows);
      if (way === "app") started.push(done.started);
      const tools = done.rows.flatMap(({ turn }) => turn.tools.map((tool) => tool.name));
      process.stdout.write(`${which}: ${tools.join(", ") || "no tools"}\n`);
    } catch (err) {
      process.exitCode = 1;
      process.stdout.write(`${which} didn't finish: ${err instanceof Error ? err.message : err}\n`);
    }
  }
  const usd = rows.reduce((sum, { turn }) => sum + turn.usd, 0);
  process.stdout.write(`\n${table(rows)}\n\nThe sessions that finished cost $${usd.toFixed(2)}.\n`);
  process.stdout.write(`Claude Codes each launch started: ${started.join(", ")}.\n`);
  process.stdout.write(`What each one did is in ${folder}\n`);
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      model: { type: "string", default: "sonnet" },
      runs: { type: "string", default: "3" },
      task: { type: "string" },
    },
  });
  const tasks = TASKS.filter(({ name }) => values.task === undefined || name === values.task);
  if (tasks.length === 0) throw new Error(`--task is one of ${TASKS.map(({ name }) => name).join(", ")}`);
  const runs = Number(values.runs);
  if (!Number.isInteger(runs) || runs < 1) throw new Error("--runs is a whole number from 1");
  await live(tasks, runs, values.model);
}
