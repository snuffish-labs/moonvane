// `npm run tasks`: how long MoonVane takes over the things you do most, and how many presses and clicks each one is.
// Starts the built app in a throwaway home with a stand-in for Claude Code that answers at once (no account, no
// network), does each task with the real keys, and times it in the window from the last press to what you wait for.

import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type ElectronApplication, _electron as electron, type Page } from "playwright-core";

const RUNS = 5;
const root = resolve(import.meta.dirname, "..");
const mod = process.platform === "darwin" ? "Meta" : "Control";

/** One thing a person does. `until` waits for something in the window, and `read` is the time a person reads. */
type Act =
  | { press: string }
  | { write: string }
  | { click: string }
  | { menu: string }
  | { row: string }
  | { until: string }
  | { read: number };
export type Timed = { task: string; actions: number; writes: boolean; ms: number };

/** A card this new takes no key yet (`UNREAD_MS` in `src/renderer/answer-key.ts`); a person reads it for longer. */
const READ = 700;

// What the window must show, as an expression for the page. A session's view stays in the page while another shows.
// By `textContent`, since `innerText` lays the page out again on every frame it is asked.
const sees = (selector: string, text = "") =>
  `[...document.querySelectorAll(${JSON.stringify(selector)})].some((el) => el.checkVisibility() && el.textContent.includes(${JSON.stringify(text)}))`;
const inSession = (text: string) => sees(".kd-session-view", text);
/** A message box that takes what you write. */
const WRITABLE = `[...document.querySelectorAll("textarea.kd-composer-box")].some((el) => el.checkVisibility() && !el.disabled && !el.closest("[inert]"))`;
/** Starts the clock at the next press or click in the window. */
const CLOCK = `(() => {
  const start = () => { if (window.taskArmed) { window.taskFrom = performance.now(); window.taskArmed = false; } };
  addEventListener("keydown", start, true);
  addEventListener("pointerdown", start, true);
})()`;
const SETTINGS_MENU = "Settings…";
/** How long anything may take before the run says what never came. */
const GIVE_UP = 60_000;
// A window that another one covers gets no frames, and the clock here counts frames.
const SEEN = ["--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows"];

const isInput = (act: Act) => "press" in act || "click" in act || "menu" in act || "row" in act;

/** How many files a change of ordinary size has, and how long each is. */
const MANY = { files: 40, lines: 1000 };
type Home = { home: string; project: string; env: Record<string, string> };

/**
 * A throwaway home with a repository of five files, and of `many` more for the stand-in to change: what the tasks
 * start from.
 */
function homeFolder(many = 0): Home {
  const home = mkdtempSync(join(tmpdir(), "moonvane-tasks-"));
  const project = join(home, "shop-web");
  const profile =
    process.platform === "darwin"
      ? join(home, "Library", "Application Support", "MoonVane")
      : join(home, ".config", "moonvane");
  const folders = [join(home, ".claude"), join(project, "src", "many"), profile];
  for (const folder of folders) mkdirSync(folder, { recursive: true });
  const token = { env: { CLAUDE_CODE_OAUTH_TOKEN: "stand-in-placeholder-token" } };
  writeFileSync(join(home, ".claude", "settings.api-key.json"), JSON.stringify(token), { mode: 0o600 });
  writeFileSync(join(profile, "settings.json"), "{}");
  const lines = (count: number) =>
    `${Array.from({ length: count }, (_, at) => `export const line${at} = ${at};`).join("\n")}\n`;
  for (let n = 0; n < 5; n++) writeFileSync(join(project, "src", `file${n}.ts`), lines(200));
  for (let n = 0; n < many; n++) writeFileSync(join(project, "src", "many", `file${n}.ts`), lines(MANY.lines));
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", project, "-c", "user.name=Tasks", "-c", "user.email=tasks@example.com", ...args]);
  git("init", "-q", "-b", "main");
  git("add", ".");
  git("commit", "-q", "-m", "First");
  const claude = join(home, "claude.mjs");
  const standIn = readFileSync(join(import.meta.dirname, "task-run-claude.mjs"), "utf8");
  writeFileSync(claude, `#!${process.execPath}\n${standIn}`, { mode: 0o755 });
  // Nothing of the user's own: no login, no GitHub token, no keyring.
  const env = {
    ...{ PATH: process.env.PATH ?? "", DISPLAY: process.env.DISPLAY ?? "", XAUTHORITY: process.env.XAUTHORITY ?? "" },
    ...{ HOME: home, XDG_CONFIG_HOME: join(home, ".config"), MOONVANE_CLAUDE: claude },
    // macOS finds the home folder without HOME, so Electron would open the user's real profile.
    CFFIXED_USER_HOME: home,
  };
  return { home, project, env };
}

/** The built app with its window, and the ways the tasks use it. */
class Run {
  readonly timed: Timed[] = [];

  private app: ElectronApplication;
  private page: Page;
  private home: string;

  constructor(app: ElectronApplication, page: Page, home: string) {
    this.app = app;
    this.page = page;
    this.home = home;
  }

  /** Runs a promise in the page, and fails with `what` when it never settles. */
  private async inPage(promise: string, what: string): Promise<unknown> {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_, fail) => {
      timer = setTimeout(() => fail(new Error(`${what}: the window never showed it`)), GIVE_UP);
    });
    try {
      return await Promise.race([this.page.evaluate(promise), late]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Waits in the page, frame by frame, so nothing here slows what it waits for. */
  wait(shows: string): Promise<unknown> {
    return this.inPage(
      `new Promise((done) => { const look = () => (${shows}) ? done(true) : requestAnimationFrame(look); look(); })`,
      shows,
    );
  }

  private async act(act: Act): Promise<void> {
    const { page } = this;
    if ("press" in act) await page.keyboard.press(act.press.replace("Mod", mod));
    else if ("write" in act) await page.keyboard.insertText(act.write);
    else if ("click" in act)
      await page
        .getByRole("button", { name: new RegExp(`^${act.click}`) })
        .first()
        .click();
    else if ("row" in act) await this.row(act.row).click();
    else if ("until" in act) await this.wait(act.until);
    else if ("read" in act) await page.waitForTimeout(act.read);
    else {
      // The application menu has the key, which the page never sees.
      await page.evaluate("window.taskFrom = performance.now(); window.taskArmed = false");
      const found = await this.app.evaluate(({ Menu }, label) => {
        const items = Menu.getApplicationMenu()?.items.flatMap((item) => item.submenu?.items ?? []) ?? [];
        const item = items.find((one) => one.label === label);
        item?.click();
        return item !== undefined;
      }, act.menu);
      if (!found) throw new Error(`The application menu has no ${act.menu}`);
    }
  }

  /** Does them all. The clock starts at the last press or click, so it times the app and not this script. */
  private async all(acts: Act[]): Promise<Pick<Timed, "actions" | "writes">> {
    const last = acts.findLastIndex(isInput);
    for (const [at, act] of acts.entries()) {
      if (at === last) await this.page.evaluate("window.taskArmed = true");
      await this.act(act);
    }
    return { actions: acts.filter(isInput).length, writes: acts.some((act) => "write" in act) };
  }

  /** A task that ends with something in the window: the time is to the frame after it shows. */
  async task(task: string, acts: Act[], shows: string): Promise<void> {
    const counted = await this.all(acts);
    const ms = await this.inPage(
      `new Promise((done) => { const look = () => (${shows}) ? requestAnimationFrame(() => done(performance.now() - window.taskFrom)) : requestAnimationFrame(look); look(); })`,
      task,
    );
    this.timed.push({ task, ...counted, ms: Math.round(Number(ms)) });
  }

  private heard(type: string): number[] {
    const file = join(this.home, "heard");
    const lines = existsSync(file) ? readFileSync(file, "utf8").trim().split("\n") : [];
    const all = lines.map((line) => JSON.parse(line) as { at: number; type: string });
    return all.filter((one) => one.type === type).map((one) => one.at);
  }

  /** A task that ends when Claude Code has heard something of `type`, which the stand-in writes down. */
  async heardTask(task: string, acts: Act[], type: string): Promise<void> {
    const before = this.heard(type).length;
    const counted = await this.all(acts);
    const from = Number(await this.page.evaluate("performance.timeOrigin + window.taskFrom"));
    let at = this.heard(type)[before];
    for (const until = Date.now() + GIVE_UP; at === undefined; at = this.heard(type)[before]) {
      if (Date.now() > until) throw new Error(`${task}: Claude Code never heard it`);
      await this.page.waitForTimeout(20);
    }
    this.timed.push({ task, ...counted, ms: Math.round(at - from) });
  }

  private row(name: string) {
    return this.page
      .locator(".kd-sidebar .kd-session")
      .filter({ hasText: new RegExp(name) })
      .first();
  }

  /** Shows a session by its row, outside any task. */
  async show(name: string, has: string): Promise<void> {
    await this.row(name).click();
    await this.wait(inSession(has));
  }

  /** Presses a key outside any task. */
  async press(key: string, shows: string): Promise<void> {
    await this.act({ press: key });
    await this.wait(shows);
  }

  /** The key on a session's row, which changes as the rows move. */
  async keyOf(name: string): Promise<string> {
    return `Mod+${(await this.row(name).locator("kbd").first().innerText()).replace(/\D/g, "")}`;
  }

  /** Writes to the session that shows, outside any task. */
  async say(words: string, shows: string): Promise<void> {
    await this.page.keyboard.press(`${mod}+l`);
    await this.page.keyboard.insertText(words);
    await this.page.keyboard.press("Enter");
    await this.wait(sees("body", shows));
  }

  /** Starts a session with `words`, outside any task. */
  async start(words: string, shows: string): Promise<void> {
    await this.page.keyboard.press(`${mod}+n`);
    await this.page.keyboard.insertText(words);
    await this.page.keyboard.press("Enter");
    await this.wait(inSession(shows));
  }

  /** Settings has the whole window, so the sidebar's rows are out of reach until it goes. */
  async leaveSettings(): Promise<void> {
    await this.page.getByRole("button", { name: "Back to your sessions" }).click();
  }

  async rest(ms: number): Promise<void> {
    await this.page.waitForTimeout(ms);
  }
}

async function sessions(run: Run): Promise<void> {
  const start = (words: string): Act[] => [{ press: "Mod+n" }, { write: words }, { press: "Enter" }];
  // Claude Code for the launch folder starts as the window takes text. A session sent in that same moment waits for
  // it, and nobody writes that fast: the first one comes once the launch folder's has answered.
  await run.say("Ready yet?", "Answered: Ready yet?");
  await run.task("Start a session, until your message shows", start("First task"), inSession("First task"));
  await run.wait(inSession("Answered: First task"));
  await run.task("Start a session, until Claude's first words", start("Second task"), inSession("Answered: Second"));
  const again: Act[] = [{ write: "Third thing" }, { press: "Enter" }];
  await run.task("Write again in that session, until the answer", again, inSession("Answered: Third thing"));
  await run.task("Show another session", [{ press: await run.keyOf("First task") }], inSession("Answered: First"));
  await run.task("Show the session before", [{ press: await run.keyOf("Second task") }], inSession("Answered: Third"));
}

async function cards(run: Run): Promise<void> {
  /** A card from a session you aren't looking at. */
  const ask = async (words: string, shows: string) => {
    await run.show("First task", "Answered: First task");
    await run.say(words, shows);
    await run.show("Second task", "Answered: Third thing");
  };
  await ask("Needs an approval", "Approve Bash?");
  await run.task(
    "Go to a waiting approval, until you can read it",
    [{ press: "Mod+j" }],
    sees(".kd-needs", "npm test"),
  );
  const allow: Act[] = [{ read: READ }, { press: "Mod+Enter" }];
  await run.heardTask("Allow it from Needs you, until Claude has the answer", allow, "control_response");
  await ask("Another approval", "Approve Bash?");
  await run.press("Mod+j", sees(".kd-needs", "npm test"));
  const allowAndGoOn: Act[] = [...allow, { press: "Mod+y" }];
  await run.heardTask("Allow it and go on to something else, until Claude has it", allowAndGoOn, "control_response");
  await ask("Now a question", "Which store?");
  await run.task(
    "Go to a waiting question, until you can read it",
    [{ press: "Mod+j" }],
    sees(".kd-needs", "Postgres"),
  );
  const pick: Act[] = [{ read: READ }, { press: "2" }, { press: "Mod+Enter" }];
  await run.heardTask("Pick an option and send it, until Claude has the answer", pick, "control_response");
  await run.show("First task", "Answered: First task");
  await run.say("One more approval", "Approve Bash?");
  const here: Act[] = [{ read: READ }, { press: "Mod+Enter" }];
  await run.heardTask("Allow a command in the session you look at, until Claude has it", here, "control_response");
  await run.wait(inSession("Answered: One more approval"));
}

async function review(run: Run): Promise<void> {
  await run.say("Please change the files", "Answered: Please change the files");
  await run.task("Open Review, until the first file's lines show", [{ press: "Mod+Shift+r" }], sees(".kd-review-row"));
  await run.heardTask("Approve the review, until Claude has it", [{ read: READ }, { press: "Mod+Enter" }], "user");
  await run.wait(inSession("Answered: I reviewed your changes"));
  const find: Act[] = [
    { press: "Mod+k" },
    { write: "Second" },
    { until: sees("[role=option]", "Second task") },
    { press: "Enter" },
  ];
  await run.task("Find a session by name and show it", find, inSession("Answered: Third thing"));
}

async function views(run: Run): Promise<void> {
  const all: [string, Act, string][] = [
    ["Needs you", { press: "Mod+0" }, sees(".kd-needs")],
    ["History", { press: "Mod+y" }, sees(".kd-history")],
    ["Pull requests", { press: "Mod+Shift+p" }, sees(".kd-pulls")],
    ["Work", { press: "Mod+Shift+d" }, sees(".kd-work")],
    ["Settings", { menu: SETTINGS_MENU }, sees("nav[aria-label='Settings sections']")],
  ];
  for (const round of ["the first time", "again"]) {
    for (const [name, how, shows] of all) {
      await run.task(`Show ${name}, ${round}`, [how], shows);
      // React holds the next view back when one just came.
      await run.rest(400);
      if (name === "Settings") await run.leaveSettings();
    }
    await run.show("Second task", "Answered: Third thing");
  }
}

async function longOne(run: Run): Promise<void> {
  const worktree: Act[] = [{ press: "Mod+n" }, { press: "Mod+t" }, { write: "Worktree task" }, { press: "Enter" }];
  await run.task(
    "Start a session in a new worktree, until Claude's first words",
    worktree,
    inSession("Answered: Work"),
  );
  await run.task(
    "Start a session with 150 turns, until the last shows",
    [{ press: "Mod+n" }, { write: "A long one" }, { press: "Enter" }],
    inSession("Turn 150 of the long one"),
  );
  await run.rest(1500);
  await run.show("Second task", "Answered: Third thing");
  // The stand-in's turns can come before the session has its name, and the row then keeps the folder's.
  await run.task(
    "Show the session with 150 turns",
    [{ row: "A long one|\\(2\\)" }],
    inSession("Turn 150 of the long one"),
  );
  const write: Act[] = [{ press: "Mod+l" }, { write: "Still there?" }, { press: "Enter" }];
  await run.task("Write in it, until your message shows", write, inSession("Still there?"));
}

/** The built app in `home`, once you can write in it: how long that took, and how to end it. */
async function open(
  { home, env }: Home,
  folder: string[],
  startMs = 0,
): Promise<{ run: Run; ms: number; end: (how: "exit" | "quit") => Promise<void> }> {
  const args = [root, ...SEEN, ...(process.platform === "linux" ? ["--no-sandbox"] : []), ...folder];
  const from = Date.now();
  const app = await electron.launch({
    ...{ args, cwd: root, timeout: 60_000 },
    env: { ...env, TASKS_START_MS: String(startMs) },
  });
  // Asked for now: an app that has already gone says so only once.
  const ended = new Promise((done) => app.process().once("exit", done));
  // `exit` and not `quit` while a session has a card, since quitting would ask first. `quit` keeps the sessions.
  const end = async (how: "exit" | "quit") => {
    await app.evaluate(({ app }, how) => (how === "quit" ? app.quit() : app.exit(0)), how).catch(() => undefined);
    await ended;
  };
  try {
    const page = await app.firstWindow();
    const run = new Run(app, page, home);
    // The clock would go with the empty page the window starts on.
    await page.waitForLoadState("domcontentloaded");
    await page.evaluate(CLOCK);
    await run.wait(WRITABLE);
    return { run, ms: Date.now() - from, end };
  } catch (err) {
    await end("exit");
    throw err;
  }
}

/** Launches the built app with a Claude Code that takes `startMs` to start, times that as `task`, and does the rest. */
async function launch(task: string, startMs: number, rest: (run: Run) => Promise<void>): Promise<Timed[]> {
  const home = homeFolder();
  const { run, ms, end } = await open(home, ["--dir", home.project], startMs);
  try {
    run.timed.push({ task, actions: 0, writes: false, ms });
    await rest(run);
    return run.timed;
  } finally {
    await end("exit");
    rmSync(home.home, { recursive: true, force: true });
  }
}

/** How many conversations History has after months of use. */
const OLD = 300;

/** Conversations of `project` from before, an hour apart, as Claude Code keeps them. */
function oldConversations({ home, project }: Home): void {
  const folder = join(home, ".claude", "projects", project.replace(/[^a-zA-Z0-9]/g, "-"));
  mkdirSync(folder, { recursive: true });
  for (let n = 1; n <= OLD; n++) {
    const sessionId = randomUUID();
    const at = new Date(Date.now() - n * 3_600_000);
    let parentUuid: string | null = null;
    const lines = Array.from({ length: 40 }, (_, i) => {
      const uuid = randomUUID();
      const text = i === 0 ? `Old task number ${n}` : `Part ${i}. ${"The refund goes back to the card. ".repeat(10)}`;
      const type = i % 2 ? "assistant" : "user";
      const message = { role: type, content: i % 2 ? [{ type: "text", text }] : text };
      const line = { type, uuid, parentUuid, isSidechain: false, cwd: project, sessionId, message, timestamp: at };
      parentUuid = uuid;
      return JSON.stringify(line);
    });
    const file = join(folder, `${sessionId}.jsonl`);
    writeFileSync(file, `${lines.join("\n")}\n`);
    utimesSync(file, at, at);
  }
}

/** Ten sessions, one of them long, that come back at the next launch: what the day after starts from. */
async function comeBack(): Promise<Timed[]> {
  const home = homeFolder(MANY.files);
  try {
    const before = await open(home, ["--dir", home.project]);
    try {
      // With the launch folder's own session, ten.
      for (let n = 1; n <= 8; n++) await before.run.start(`Task number ${n}`, `Answered: Task number ${n}`);
      await before.run.start("A long one", "Turn 150 of the long one");
      // Its row has its name and its turn has ended: the next launch finds it by the name, and quitting asks first
      // while a session works.
      await before.run.wait(
        `[...document.querySelectorAll(".kd-sidebar .kd-session")].some((el) => /A long one.*Idle/.test(el.textContent))`,
      );
    } catch (err) {
      await before.end("exit");
      throw err;
    }
    await before.end("quit");
    oldConversations(home);
    const { run, ms, end } = await open(home, []);
    try {
      run.timed.push({
        task: "Launch with ten sessions coming back, until you can write",
        actions: 0,
        writes: false,
        ms,
      });
      const long = inSession("Turn 150 of the long one");
      // Whichever session the launch shows, the long one is then not it.
      await run.show("Task number 1", "Answered: Task number 1");
      // Read first: the sessions are still coming back, and this is the time to show one, not the rest of the launch.
      const show: Act[] = [{ read: 3000 }, { row: "A long one" }];
      await run.task("Show a session with 150 turns that came back", show, long);
      for (const round of ["the first time", "again"]) {
        const rows = sees(".kd-history-list .kd-list-title", "Old task number");
        await run.task(`Show History with ${OLD} old conversations, ${round}`, [{ press: "Mod+y" }], rows);
        await run.show("Task number 1", "Answered: Task number 1");
        await run.rest(1000);
      }
      await run.start("Edit many files", "Answered: Edit many files");
      await run.task(
        `Open Review on ${MANY.files} changed files, until the first file's lines show`,
        [{ press: "Mod+Shift+r" }],
        sees(".kd-review-row"),
      );
      return run.timed;
    } finally {
      await end("exit");
    }
  } finally {
    rmSync(home.home, { recursive: true, force: true });
  }
}

/** Every task, once. */
async function once(): Promise<Timed[]> {
  const slow = await launch("Launch with a Claude Code that takes 5 s, until you can write", 5000, async (run) => {
    const write: Act[] = [{ press: "Mod+l" }, { write: "Written early" }, { press: "Enter" }];
    await run.task("Write before it is ready, until the answer", write, inSession("Answered: Written early"));
    const slowly: Act[] = [{ press: "Mod+n" }, { write: "Written slowly" }, { read: 5000 }, { press: "Enter" }];
    await run.task(
      "Write for 5 s and start a session, until the answer",
      slowly,
      inSession("Answered: Written slowly"),
    );
  });
  const all = await launch("Launch, until you can write", 0, async (run) => {
    for (const some of [sessions, cards, review, views, longOne]) await some(run);
  });
  return [...slow, ...all, ...(await comeBack())];
}

/** A line for each task: its presses and clicks, and the middle, fastest and slowest of its times. */
export function table(runs: readonly (readonly Timed[])[]): string {
  const [first = []] = runs;
  const cells = first.map(({ task, actions, writes }, at) => {
    const times = runs.flatMap((run) => (run[at] ? [run[at].ms] : [])).sort((a, b) => a - b);
    const middle = times[Math.floor(times.length / 2)] ?? 0;
    const ms = [middle, times[0] ?? 0, times.at(-1) ?? 0].map((time) => `${time} ms`);
    return [task, `${actions}${writes ? " and what you write" : ""}`, ...ms];
  });
  const rows = [["", "Presses and clicks", "Middle", "Fastest", "Slowest"], ...cells];
  const wide = Math.max(...rows.map(([task = ""]) => task.length)) + 2;
  return rows
    .map(([task = "", ...rest]) => task.padEnd(wide) + rest.map((cell, at) => cell.padStart(at ? 11 : 24)).join(""))
    .join("\n");
}

if (import.meta.main) {
  const runs: Timed[][] = [];
  for (let n = 1; n <= RUNS; n++) {
    process.stdout.write(`Run ${n} of ${RUNS}\n`);
    runs.push(await once());
  }
  process.stdout.write(`\n${table(runs)}\n`);
}
