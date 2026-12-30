// `npm run demo`: the README's demo loop. Opens the built main window with the visual check's stub bridge (as
// `npm run compare` does) and the example data in demo-data.ts, plays one session from home to Review by sending what
// its host would send over its port, then opens a pull request and the sprint. It takes a frame at each step and
// encodes the frames with ffmpeg into assets/readme/demo.webp (Mocha) and demo-latte.webp.

import { execFile } from "node:child_process";
import { mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { type Browser, chromium, type Page } from "playwright-core";
import { preview } from "vite";
import type { SessionInfo } from "../src/main/sessions/sessions.ts";
import { installBridge } from "../src/renderer/example/bridge.ts";
import {
  closeSwitch,
  FOLDER,
  hello,
  openSwitch,
  PULL,
  start,
  started,
  switchWaits,
  TASK,
  waiting,
} from "../src/renderer/example/demo-data.ts";
import type { Sending, Waiting } from "../src/shared/cards.ts";
import type { MoonVaneBridge } from "../src/shared/ipc.ts";
import type { Workspace } from "../src/shared/workspaces.ts";
import { windowReady } from "../tests/visual/window-ready.ts";

const root = resolve(import.meta.dirname, "..");
const frames = resolve(root, "dist", "demo");

/**
 * Runs in the page after the stub bridge, so it names nothing outside itself. Turns the stub's fixed lists into ones
 * the script changes as the session goes on (`demo.queue`, `demo.say`), and makes Start and the folder picker work.
 */
function liveBridge([first, started]: [SessionInfo[], SessionInfo]): void {
  const k = (globalThis as unknown as { moonvane: MoonVaneBridge }).moonvane;
  let list = first;
  let waiting: Waiting[] = [];
  const onList = new Set<(l: SessionInfo[]) => void>();
  const onQueue = new Set<(w: Waiting[], s: Sending[]) => void>();
  const onWorkspaces = new Set<(w: Workspace[]) => void>();
  // One sidebar row per session, as a launch with no saved workspaces gives.
  const rows = (): Workspace[] =>
    list.map((s) => ({
      id: `w${s.id}`,
      root: { kind: "pane", id: `p${s.id}`, tabs: [s.id], active: s.id },
      focus: s.id,
    }));
  let port: MessagePort | null = null;
  k.pickFolder = async () => started.cwd;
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
  k.start = async () => {
    list = [...first, { ...started, startedAt: Date.now() }];
    for (const fn of onList) fn(list);
    for (const fn of onWorkspaces) fn(rows());
    return started.id;
  };
  // The stub answers for the sessions that were there; the demo speaks for the one it starts.
  const connect = k.connect;
  k.connect = (id) => {
    if (id !== started.id) return connect(id);
    const { port1, port2 } = new MessageChannel();
    port = port1;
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
      connected: () => port !== null,
      say: (msg: unknown) => {
        if (!port) throw new Error("The session hasn't connected yet");
        port.postMessage(JSON.stringify(msg));
      },
    },
  });
}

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

/** An edit that adds and removes as many lines as said. */
const edit = (path: string, added: number, removed: number) => ({
  file_path: `${FOLDER}/${path}`,
  old_string: Array.from({ length: removed }, (_, i) => `old ${i}`).join("\n"),
  new_string: Array.from({ length: added }, (_, i) => `new ${i}`).join("\n"),
});

async function play(page: Page): Promise<Frame[]> {
  const out: Frame[] = [];
  // A beat for React to draw what the page was just sent before the frame is taken.
  const shot = async (ms: number) => {
    await page.waitForTimeout(150);
    out.push({ png: await page.screenshot(), ms });
  };
  const say = (msg: unknown) => page.evaluate(`demo.say(${JSON.stringify(msg)})`);
  const queue = (cards: Waiting[]) => page.evaluate(`demo.queue(${JSON.stringify(cards)})`);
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

  // Home: a task for a new session, beside the three at work.
  await page.keyboard.press("Meta+n");
  await page.getByRole("heading", { name: /^What’s next in shop-web/ }).waitFor();
  const box = page.getByRole("textbox", { name: "Message Claude" });
  await shot(1000);
  await box.focus();
  for (let i = 2; i < TASK.length + 2; i += 2) {
    await box.fill(TASK.slice(0, i));
    await shot(i < TASK.length ? 80 : 800);
  }
  await page.keyboard.press("Enter");
  await page.waitForFunction("demo.connected()");
  await say(hello(FOLDER, TASK, 38_000));
  await agui([{ type: "RUN_STARTED", runId: "demo", threadId: TASK }]);
  await shot(600);
  await run([
    tool("t1", "Read", { file_path: `${FOLDER}/src/settings/Settings.tsx` }),
    tool("t2", "Grep", { pattern: "theme", path: `${FOLDER}/src` }),
    tool("t3", "Read", { file_path: `${FOLDER}/src/settings/Appearance.tsx` }),
  ]);
  await reply("m1", "There are two good places for the switch. I've drawn both:", 3);

  // Claude asks on the stage, with both choices drawn.
  await agui([openSwitch]);
  await queue(switchWaits);
  const stage = page.getByRole("region", { name: "Surface stage" });
  await stage.getByText("In the title bar").first().waitFor();
  await shot(3200);
  await stage.getByRole("radio", { name: /In Appearance/ }).click();
  await shot(1000);
  await page.keyboard.press("Meta+Enter");
  await agui([closeSwitch]);
  await queue([]);
  await run([
    tool("t4", "Edit", edit("src/settings/Appearance.tsx", 6, 1)),
    tool("t5", "Edit", edit("src/settings/useSettings.ts", 3, 0)),
    tool("t6", "Edit", edit("src/theme.css", 4, 0)),
    tool("t7", "Write", { file_path: `${FOLDER}/tests/Appearance.test.tsx`, content: "1\n2\n3\n4\n5" }),
  ]);

  // Two other sessions ask something: both are answered from Needs you.
  await queue(waiting);
  await shot(1000);
  await page.keyboard.press("Meta+0");
  await page.getByRole("heading", { name: "Needs you" }).waitFor();
  await shot(2000);
  await page.keyboard.press("2");
  await shot(800);
  await page.keyboard.press("Meta+Enter");
  await page.getByText("Your answer went to").first().waitFor();
  await shot(1400);
  // A card this new counts as unread, and ⌘↵ leaves it alone.
  await page.waitForTimeout(500);
  await page.keyboard.press("Meta+Enter");
  await page.getByText("Your answer went to Refund emails").waitFor();
  await shot(1000);

  // Back in the session: the tests, the result and the review.
  await page.keyboard.press("Meta+4");
  await run([tool("t8", "Bash", { command: "npm test -- Appearance" })]);
  await reply(
    "m2",
    "Dark mode is a switch in Appearance, beside the theme.\n\n`theme.css` has the dark colours, and the new test passes.",
    5,
  );
  await agui([{ type: "RUN_FINISHED", runId: "demo", threadId: TASK, finishReason: "stop" }]);
  await say({ type: "busy", busy: false });
  await shot(2200);
  await page.keyboard.press("Meta+Shift+r");
  await page.getByRole("article", { name: "src/settings/Appearance.tsx" }).waitFor();
  await shot(2800);

  // A teammate's pull request, which Claude has read first.
  await page.keyboard.press("Meta+Shift+p");
  await page.locator(".kd-pulls-main").getByRole("button", { name: PULL }).click();
  await shot(2600);
  await page.keyboard.press("Enter");
  await page.getByRole("tab", { name: "Overview" }).click();
  for (let step = 1; step < 3; step++) await page.keyboard.press("j");
  await page.locator(".kd-tour-code .kd-code").first().waitFor();
  await shot(3200);

  // The team's sprint, as a board.
  await page.keyboard.press("Meta+Shift+d");
  await page.getByRole("tab", { name: "Sprint" }).click();
  await page.keyboard.press("b");
  await page.getByRole("region", { name: "In review" }).waitFor();
  await shot(1000);
  // A clicked card opens the panel beside the board, which reads the task a moment later.
  await page.getByText("Say when a card has expired").click();
  await page.getByRole("list", { name: "What it has to make true" }).waitFor();
  await shot(3000);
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
async function encode(list: Frame[], dir: string, to: string): Promise<void> {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const concat = list.flatMap(({ png, ms }, i) => {
    const name = `${String(i).padStart(3, "0")}.png`;
    writeFileSync(join(dir, name), png);
    return [`file '${name}'`, `duration ${ms / 1000}`];
  });
  // Durations are whole 40 ms steps: the concat demuxer reads its images at 25 fps and rounds to them.
  writeFileSync(join(dir, "frames.txt"), `${concat.join("\n")}\n`);
  await promisify(execFile)("ffmpeg", [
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
  // Both at once: most of a take is waiting for the page.
  await Promise.all(
    (
      [
        ["mocha", "dark", "demo.webp"],
        ["latte", "light", "demo-latte.webp"],
      ] as const
    ).map(async ([mode, colorScheme, name]) => {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        colorScheme,
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.addInitScript(installBridge, start);
      await page.addInitScript(liveBridge, [start.sessions, started] as [SessionInfo[], SessionInfo]);
      await page.goto(new URL("index.html", local).href);
      await windowReady(page);
      const shots = await play(page);
      if (errors.length > 0) throw new Error(`The page failed: ${errors.join("; ")}`);
      const first = shots[0];
      const last = shots.at(-1);
      if (!(first && last)) throw new Error("No frames");
      const loop = [...shots, ...(await fade(page, last.png, first.png))];
      const to = resolve(root, "assets", "readme", name);
      await encode(loop, join(frames, mode), to);
      const seconds = Math.round(loop.reduce((ms, f) => ms + f.ms, 0) / 1000);
      process.stdout.write(
        `Wrote assets/readme/${name}: ${loop.length} frames, ${seconds} s, ${(statSync(to).size / 1e6).toFixed(1)} MB\n`,
      );
    }),
  );
} finally {
  await browser.close();
  await new Promise<void>((done) => server.httpServer.close(() => done()));
}
