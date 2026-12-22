// `npm run demo`: the README's demo loop. Opens the built main window with the visual check's stub bridge (as
// `npm run compare` does), plays one session from Start to Review by sending what vc would send over its port, takes
// a frame at each step and encodes the frames with ffmpeg into assets/readme/demo.webp (Mocha) and demo-latte.webp.

import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { FileDiff } from "@moonvane/core";
import { type Browser, chromium, type Page } from "playwright-core";
import { preview } from "vite";
import type { SessionInfo } from "../src/main/sessions/sessions.ts";
import type { Waiting } from "../src/shared/cards.ts";
import type { MoonVaneBridge } from "../src/shared/ipc.ts";
import type { Workspace } from "../src/shared/workspaces.ts";
import { type BridgeData, installBridge } from "../tests/visual/bridge.ts";

const root = resolve(import.meta.dirname, "..");
const frames = resolve(root, "dist", "demo");
const FOLDER = "/Users/me/Projects/shop-web";
const TASK = "Add a dark mode switch to Settings";

/**
 * Runs in the page after the stub bridge, so it names nothing outside itself. Turns the stub's fixed lists into ones
 * the script changes as the session goes on (`demo.queue`, `demo.say`), and makes Start and the folder picker work.
 */
function liveBridge(folder: string): void {
  const k = (globalThis as unknown as { moonvane: MoonVaneBridge }).moonvane;
  let list: SessionInfo[] = [];
  let waiting: Waiting[] = [];
  const onList = new Set<(l: SessionInfo[]) => void>();
  const onQueue = new Set<(w: Waiting[], s: Waiting[]) => void>();
  const onWorkspaces = new Set<(w: Workspace[]) => void>();
  // One sidebar row per session, as a launch with no saved workspaces gives.
  const rows = (): Workspace[] =>
    list.map((s) => ({
      id: `w${s.id}`,
      root: { kind: "pane", id: `p${s.id}`, tabs: [s.id], active: s.id },
      focus: s.id,
    }));
  const ports = new Map<string, MessagePort>();
  k.pickFolder = async () => folder;
  k.sessions = (fn) => {
    onList.add(fn);
    fn(list);
    return () => onList.delete(fn);
  };
  k.workspaces.on = (fn) => {
    onWorkspaces.add(fn);
    fn(rows());
    return () => onWorkspaces.delete(fn);
  };
  k.start = async (cwd) => {
    list = [{ id: "1", cwd, task: "Dark mode switch in Settings", state: "running", startedAt: Date.now() }];
    for (const fn of onList) fn(list);
    for (const fn of onWorkspaces) fn(rows());
    return "1";
  };
  k.connect = (id) => {
    const { port1, port2 } = new MessageChannel();
    ports.set(id ?? "1", port1);
    window.postMessage({ type: "moonvane:session-port", port: port2 }, location.origin, [port2]);
  };
  const queue = (w: Waiting[]) => {
    waiting = w;
    for (const fn of onQueue) fn(waiting, []);
  };
  k.needsYou.onQueue = (fn) => {
    onQueue.add(fn);
    fn(waiting, []);
    return () => onQueue.delete(fn);
  };
  // The answer leaves at once, as with Settings' Undo window off.
  k.needsYou.hold = async (_id, msg) => {
    queue(waiting.filter((w) => w.card.id !== msg.id));
    return 0;
  };
  Object.assign(globalThis, {
    demo: {
      queue,
      connected: (id: string) => ports.has(id),
      say: (id: string, msg: unknown) => {
        const port = ports.get(id);
        if (!port) throw new Error(`Session ${id} hasn't connected yet`);
        port.postMessage(JSON.stringify(msg));
      },
    },
  });
}

const now = Date.now();
const usage = {
  model: "claude-opus-5-5",
  context: { tokens: 38_000, max: 1_000_000, percent: 3.8, autoCompact: 800_000 },
  costUsd: 0,
  tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  turns: 1,
  lastTurnMs: null,
  rateLimits: [],
};
const hello = (messages: unknown[]) => ({
  type: "hello",
  context: { cwd: FOLDER, forkOf: null, sessionId: null },
  auth: "subscription",
  threadId: "demo",
  messages,
  cards: [],
  openScreens: [],
  busy: true,
  handover: null,
  stopped: false,
  settings: {
    model: null,
    effort: "high",
    mode: "default",
    models: [{ value: "default", displayName: "Opus 5.5", description: "", resolvedModel: null, efforts: ["high"] }],
  },
  usage,
});
const question = {
  id: "q",
  kind: "question" as const,
  questions: [
    {
      question: "Where should the switch go?",
      header: "Placement",
      multiSelect: false,
      options: [
        { label: "Top of Settings", description: "Above every section, seen first." },
        { label: "Appearance section (Recommended)", description: "Beside the theme and font size." },
        { label: "Title bar", description: "A toggle on every page, not only Settings." },
      ],
    },
  ],
};

const add = (text: string, n: number) => ({ kind: "add" as const, text, new: n });
const ctx = (text: string, o: number, n: number) => ({ kind: "context" as const, text, old: o, new: n });
const del = (text: string, o: number) => ({ kind: "del" as const, text, old: o });
type Line = FileDiff["hunks"][number]["lines"][number];
/** A file with one hunk from line `at`, counted from its lines. */
const file = (path: string, status: FileDiff["status"], at: number, lines: Line[]): FileDiff => {
  const added = lines.filter((l) => l.kind === "add").length;
  const removed = lines.filter((l) => l.kind === "del").length;
  const context = lines.length - added - removed;
  return {
    path,
    status,
    binary: false,
    added,
    removed,
    blob: `blob-${path}`,
    hunks: [{ oldStart: at, oldLines: context + removed, newStart: at, newLines: context + added, section: "", lines }],
  };
};
const diffs: FileDiff[] = [
  file("src/settings/Appearance.tsx", "modified", 12, [
    ctx("export function Appearance() {", 12, 12),
    del("  const { theme } = useSettings();", 13),
    add("  const { theme, setTheme } = useSettings();", 13),
    ctx("  return (", 14, 14),
    ctx('    <Section title="Appearance">', 15, 15),
    add("      <Switch", 16),
    add('        label="Dark mode"', 17),
    add('        checked={theme === "dark"}', 18),
    add('        onChange={(on) => setTheme(on ? "dark" : "light")}', 19),
    add("      />", 20),
    ctx("      <ThemePicker />", 16, 21),
    ctx("    </Section>", 17, 22),
  ]),
  file("src/settings/useSettings.ts", "modified", 8, [
    ctx('  const [theme, setTheme] = useStored<Theme>("theme", "light");', 8, 8),
    add("  useEffect(() => {", 9),
    add("    document.documentElement.dataset.theme = theme;", 10),
    add("  }, [theme]);", 11),
    ctx("  return { theme, setTheme };", 9, 12),
  ]),
  file("src/theme.css", "modified", 1, [
    ctx(":root {", 1, 1),
    ctx("  --surface: #ffffff;", 2, 2),
    ctx("}", 3, 3),
    add(':root[data-theme="dark"] {', 4),
    add("  --surface: #1e1e2e;", 5),
    add("  --text: #cdd6f4;", 6),
    add("}", 7),
  ]),
  file("tests/Appearance.test.tsx", "added", 1, [
    add('it("turns dark mode on from Appearance", async () => {', 1),
    add("  render(<Appearance />);", 2),
    add('  await user.click(screen.getByRole("switch", { name: "Dark mode" }));', 3),
    add('  expect(document.documentElement.dataset.theme).toBe("dark");', 4),
    add("});", 5),
  ]),
];

/** The window before Start: no sessions, and the folder in Claude Code's history that the picker gives back. */
const start: BridgeData = {
  past: [
    {
      sessionId: "s",
      title: "shop-web",
      cwd: FOLDER,
      lastModified: now - 3_600_000,
      gitBranch: "main",
      screens: 0,
      decisions: 0,
      repository: FOLDER,
    },
  ],
  sessions: [],
  waiting: [],
  inbox: { state: "signed-out" },
  diffs,
};

/** One frame of the loop and how long it shows. */
type Frame = { png: Buffer; ms: number };

/** A tool call as it starts, and its result once it has run. */
const tool = (id: string, name: string, input: Record<string, unknown>) => ({
  start: [
    { type: "TOOL_CALL_START", toolCallId: id, toolCallName: name, parentMessageId: "m1" },
    { type: "TOOL_CALL_END", toolCallId: id, toolCallName: name, input },
  ],
  result: [{ type: "TOOL_CALL_RESULT", toolCallId: id, messageId: `r-${id}`, content: "" }],
});

async function play(page: Page): Promise<Frame[]> {
  const out: Frame[] = [];
  // A beat for React to draw what the page was just sent before the frame is taken.
  const shot = async (ms: number) => {
    await page.waitForTimeout(150);
    out.push({ png: await page.screenshot(), ms });
  };
  const say = (msg: unknown) => page.evaluate(`demo.say("1", ${JSON.stringify(msg)})`);
  const agui = async (chunks: unknown[]) => {
    for (const chunk of chunks) await say({ type: "agui", chunk: { ...(chunk as object), timestamp: Date.now() } });
  };
  const run = async (steps: ReturnType<typeof tool>[]) => {
    for (const step of steps) {
      await agui(step.start);
      await shot(600);
      await agui(step.result);
    }
  };
  const reply = async (id: string, words: string, frames: number) => {
    await agui([{ type: "TEXT_MESSAGE_START", messageId: id, role: "assistant" }]);
    const parts = words.split(" ");
    const per = Math.ceil(parts.length / frames);
    for (let i = 0; i < parts.length; i += per) {
      await agui([
        { type: "TEXT_MESSAGE_CONTENT", messageId: id, delta: `${i ? " " : ""}${parts.slice(i, i + per).join(" ")}` },
      ]);
      await shot(80);
    }
    await agui([{ type: "TEXT_MESSAGE_END", messageId: id }]);
  };

  const box = page.getByRole("textbox", { name: "Message Claude" });
  await box.waitFor();
  await shot(800);
  await page.keyboard.press("Meta+o");
  await page
    .getByRole("menuitem", { name: /shop-web/ })
    .first()
    .waitFor();
  await shot(400);
  await page.keyboard.press("1");
  await box.focus();
  for (let i = 2; i < TASK.length + 2; i += 2) {
    await box.fill(TASK.slice(0, i));
    await shot(i < TASK.length ? 80 : 800);
  }
  await page.keyboard.press("Enter");
  await page.waitForFunction(`demo.connected("1")`);
  await say(hello([{ id: "u1", role: "user", parts: [{ type: "text", content: TASK }] }]));
  await agui([{ type: "RUN_STARTED", runId: "demo", threadId: "demo" }]);
  await shot(600);
  await run([
    tool("t1", "Read", { file_path: `${FOLDER}/src/settings/Settings.tsx` }),
    tool("t2", "Grep", { pattern: "theme", path: `${FOLDER}/src` }),
    tool("t3", "Read", { file_path: `${FOLDER}/src/settings/Appearance.tsx` }),
  ]);
  await reply("m1", "Settings has an **Appearance** section with the theme picker. One choice before I write it:", 4);
  await page.evaluate(`demo.queue(${JSON.stringify([{ sessionId: "1", since: Date.now(), card: question }])})`);
  await say({ type: "card", card: question });
  await shot(1600);
  await page.keyboard.press("Meta+0");
  await page.getByRole("heading", { name: "Needs you" }).waitFor();
  await shot(1520);
  await page.keyboard.press("2");
  await shot(800);
  await page.keyboard.press("Meta+Enter");
  await page.getByText("Your answer went to").waitFor();
  await say({ type: "card-closed", id: "q" });
  await shot(1000);
  await page.keyboard.press("Meta+1");
  await run([
    tool("t4", "Edit", { file_path: `${FOLDER}/src/settings/Appearance.tsx` }),
    tool("t5", "Edit", { file_path: `${FOLDER}/src/theme.css` }),
    tool("t6", "Bash", { command: "npm test -- Appearance" }),
  ]);
  await reply(
    "m2",
    "Done. **Dark mode** is a switch in Appearance, beside the theme picker, and `theme.css` has the dark tokens. The new tests pass.",
    6,
  );
  await agui([{ type: "RUN_FINISHED", runId: "demo", threadId: "demo", finishReason: "stop" }]);
  await say({ type: "busy", busy: false });
  await shot(2000);
  await page.keyboard.press("Meta+Shift+r");
  await page.getByRole("article", { name: "src/settings/Appearance.tsx" }).waitFor();
  await shot(3600);
  return out;
}

/**
 * Frames from the last frame back to the first, drawn by the browser, so the loop has no hard cut. The encoder holds
 * the last frame longer than asked, so the last one is the first frame itself.
 */
async function fade(page: Page, from: Buffer, to: Buffer): Promise<Frame[]> {
  const img = (png: Buffer) => `data:image/png;base64,${png.toString("base64")}`;
  await page.setContent(`<body style="margin:0"><img src="${img(from)}" style="position:absolute">
    <img id="to" src="${img(to)}" style="position:absolute;opacity:0"></body>`);
  const out: Frame[] = [];
  for (const t of [0.25, 0.5, 0.75, 1]) {
    await page.evaluate(`document.getElementById("to").style.opacity = "${t}"`);
    out.push({ png: await page.screenshot(), ms: 80 });
  }
  return out;
}

/** Writes the frames and encodes them at 1200 wide into an animated WebP that loops. */
function encode(list: Frame[], dir: string, to: string): void {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const concat = list.flatMap(({ png, ms }, i) => {
    const name = `${String(i).padStart(3, "0")}.png`;
    writeFileSync(join(dir, name), png);
    return [`file '${name}'`, `duration ${ms / 1000}`];
  });
  // Durations are whole 40 ms steps: the concat demuxer reads its images at 25 fps and rounds to them.
  writeFileSync(join(dir, "frames.txt"), `${concat.join("\n")}\n`);
  execFileSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-f",
    "concat",
    "-i",
    join(dir, "frames.txt"),
    "-vf",
    "scale=1200:-1:flags=lanczos",
    "-c:v",
    "libwebp_anim",
    "-lossless",
    "1",
    "-compression_level",
    "6",
    "-loop",
    "0",
    to,
  ]);
}

const server = await preview({
  configFile: resolve(root, "vite.renderer.config.ts"),
  preview: { port: 4177, strictPort: false },
});
const local = server.resolvedUrls?.local[0];
if (!local) throw new Error("vite preview printed no local URL");
const browser: Browser = await chromium.launch(
  process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
);
try {
  for (const [mode, colorScheme, name] of [
    ["mocha", "dark", "demo.webp"],
    ["latte", "light", "demo-latte.webp"],
  ] as const) {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      colorScheme,
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(installBridge, start);
    await page.addInitScript(liveBridge, FOLDER);
    await page.goto(new URL("index.html", local).href);
    await page.evaluate("document.fonts.ready");
    const shots = await play(page);
    if (errors.length > 0) throw new Error(`The page failed: ${errors.join("; ")}`);
    const first = shots[0];
    const last = shots.at(-1);
    if (!(first && last)) throw new Error("No frames");
    const loop = [...shots, ...(await fade(page, last.png, first.png))];
    const to = resolve(root, "assets", "readme", name);
    encode(loop, join(frames, mode), to);
    process.stdout.write(
      `Wrote assets/readme/${name}: ${loop.length} frames, ${(statSync(to).size / 1e6).toFixed(1)} MB\n`,
    );
    await page.close();
  }
} finally {
  await browser.close();
  await new Promise<void>((done) => server.httpServer.close(() => done()));
}
