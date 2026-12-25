import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { request } from "node:http";
import { createServer, type Server } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Card } from "@moonvane/core/protocol";
import axe from "axe-core";
import { type Browser, chromium, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NeedsYou } from "../../src/main/needs-you/needs-you.js";
import { PhoneDoor } from "../../src/main/phone/phone-door.js";
import { phoneShownOf } from "../../src/main/phone/phone-list.js";
import { phoneSends } from "../../src/main/phone/phone-sends.js";
import { Phones } from "../../src/main/phone/phones.js";
import type { SessionInfo } from "../../src/main/sessions/sessions.js";
import type { PhoneCard, PhoneList, PhoneSession, PhoneState } from "../../src/shared/phone.js";
import { settingsStubWith, showSettings } from "./settings-bridge.js";
import { sideBySide } from "./side-by-side.js";

/** The phone's part of `npm run compare`: Settings › Phone and the page a phone gets, beside the PH boards. */
const root = resolve(import.meta.dirname, "..", "..");
const boards = resolve(root, "docs", "design", "boards");
const out = resolve(root, "dist", "screenshots", "compare");
const webDist = resolve(root, "dist", "renderer");
const HOST = "studio-mac.example.ts.net";
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let base: string;
let dir: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "moonvane-phone-"));
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4424, strictPort: false },
  });
  const local = server.resolvedUrls?.local[0];
  if (!local) throw new Error("vite preview printed no local URL");
  base = local;
  browser = await chromium.launch({
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
    // The name is this computer here, whatever proxy the one the tests run on has.
    args: [`--host-resolver-rules=MAP ${HOST} 127.0.0.1`, "--no-proxy-server"],
  });
  mkdirSync(resolve(out, "build"), { recursive: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  if (server) await new Promise((done) => server.httpServer.close(done));
  rmSync(dir, { recursive: true, force: true });
});

const at = (year: number, month: number, day: number) => new Date(year, month, day, 12).getTime();
const phone = { id: "p1", name: "Sam's iPhone", pairedAt: at(2026, 11, 24), seenAt: Date.now() + 60_000 };
const works = { state: "works", host: HOST } as const;
const code = { code: "7QK4-M2XD", until: 0 };
const states: Record<string, PhoneState> = {
  off: { tailscale: "off", address: { state: "waiting" }, code: null, phones: [] },
  setup: { tailscale: "missing", address: { state: "waiting" }, code: null, phones: [] },
  pair: { tailscale: "running", address: works, code, phones: [phone] },
  paired: { tailscale: "running", address: works, code: null, phones: [phone] },
};

const today = (hours: number, minutes: number) => new Date().setHours(hours, minutes, 0, 0);
const ago = (minutes: number) => Date.now() - minutes * 60_000 - 5_000;
/** The boards' own example. */
const board = (): Omit<PhoneList, "computer"> => ({
  waiting: [
    {
      id: "a",
      session: "a",
      name: "Refund table",
      line: "Approve Bash: git push origin refund-table",
      ring: "waiting",
      at: ago(4),
    },
    {
      id: "b",
      session: "b",
      name: "Search filters",
      line: "Which filters stay when you go back?",
      ring: "waiting",
      at: ago(9),
    },
    { id: "c", session: "c", name: "Invoice export", line: "Which layout for the PDF?", ring: "waiting", at: ago(12) },
  ],
  sessions: [
    { id: "1", session: "1", name: "Cart rounding", line: "Running npm test", ring: "working", at: ago(6) },
    { id: "2", session: "2", name: "Email receipts", line: "Done, tests ran", ring: "done", at: today(21, 58) },
    { id: "3", session: "3", name: "Checkout copy", line: "Idle", ring: "idle", at: today(20, 12) },
  ],
});

const wrote = (text: string) => ({ from: "you" as const, text });
const said = (text: string) => ({ from: "claude" as const, text });
const card: PhoneCard = {
  ...{ id: "a", name: "Refund table", folder: "shop-web", title: "Approve Bash?", at: ago(4) },
  ask: { kind: "approval", detail: "git push origin refund-table" },
};
const asking: PhoneSession = {
  ...{ id: "a", name: "Refund table", line: "Approve Bash", ring: "waiting", at: ago(4), running: true },
  latest: { words: [said("Tests pass. I want to push the branch so the pull request updates.")] },
  unread: [],
};
const options = [
  { label: "All of them", description: "The list looks as you left it" },
  { label: "Only the search words", description: "Less to clear by hand" },
  { label: "None", description: "As today" },
];
const question: PhoneCard = {
  ...{ ...card, id: "b", name: "Search filters", title: "Which filters stay when you go back?", at: ago(9) },
  ask: {
    kind: "question",
    questions: [{ question: "Which filters stay when you go back?", header: "Filters", multiSelect: false, options }],
  },
};
const rounding: PhoneSession = {
  ...{ id: "1", name: "Cart rounding", line: "Running npm test", ring: "working", at: ago(6), running: true },
  latest: {
    words: [
      wrote("Round once, on the order, not on every line."),
      said("The total is rounded once now. I am running the tests to see that the receipt lines still add up."),
    ],
  },
  unread: [],
};
const OPEN = {
  a: { card, session: asking },
  b: { card: question, session: asking },
  "1": { card: null, session: rounding },
};
const MINUTES = { a: 4, b: 9, "1": 6 };
/** What a phone gets for a session, its minutes from now: the consts' own are from when this file loaded, which gets late. */
const opened = (id: keyof typeof OPEN) => {
  const { card, session } = OPEN[id];
  const at = ago(MINUTES[id]);
  return { card: card && { ...card, at }, session: { ...session, at } };
};

async function check(page: Page): Promise<void> {
  await page.evaluate(axe.source);
  const found = await page.evaluate<string[]>("axe.run().then((r) => r.violations.map((v) => v.id + ': ' + v.help))");
  expect(found).toEqual([]);
}

/** The board beside the shot of the build. */
const beside = (page: Page, board: string, mode: string, width: number, height: number) => {
  const file = `${board}-${mode}.png`;
  const [drawn, build] = [resolve(boards, file), resolve(out, "build", file)].map((path) => readFileSync(path));
  if (!drawn || !build) throw new Error(`No ${file}`);
  return sideBySide(page, `${board} · ${mode}`, drawn, build, resolve(out, file), width, height);
};

/** What `tailscale serve` does: HTTPS on this computer's name, carried to MoonVane's port as it came. */
async function tailscaleServe(port: number): Promise<{ proxy: Server; url: string }> {
  const [key, cert] = [join(dir, "key.pem"), join(dir, "cert.pem")];
  const subject = ["-subj", `/CN=${HOST}`, "-days", "1"];
  const args = ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, ...subject];
  execFileSync("openssl", args, { stdio: "ignore" });
  const proxy = createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (req, res) => {
    // The browser's port is the test's; on Tailscale it is 443, which no header names.
    const headers = { ...req.headers, host: HOST, ...(req.headers.origin ? { origin: `https://${HOST}` } : {}) };
    const on = request({ port, host: "127.0.0.1", path: req.url, method: req.method, headers }, (reply) => {
      res.writeHead(reply.statusCode ?? 500, reply.headers);
      reply.on("error", () => res.destroy());
      reply.pipe(res);
    });
    // As Tailscale says it when nothing has the port, and as it ends what the port cut off.
    on.on("error", () => (res.headersSent ? res.destroy() : res.writeHead(502).end()));
    req.pipe(on);
  });
  await new Promise<void>((done) => proxy.listen(0, "127.0.0.1", done));
  return { proxy, url: `https://${HOST}:${(proxy.address() as AddressInfo).port}` };
}

describe.each(["mocha", "latte"] as const)("the phone boards in %s", (mode) => {
  const look = { colorScheme: mode === "mocha" ? "dark" : "light", reducedMotion: "reduce" } as const;

  it.each(Object.keys(states))("Settings › Phone, %s", async (name) => {
    const page = await browser.newPage({
      ...look,
      viewport: { width: 1120, height: 800 },
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    const state = states[name];
    if (!state) throw new Error(`No state ${name}`);
    await showSettings(page, base, "Phone", [settingsStubWith(state, name !== "off")]);
    const build = resolve(out, "build", `PH-${name}-${mode}.png`);
    await page.screenshot({ path: build });
    await check(page);
    await beside(page, `PH-${name}`, mode, 1120, 800);
    await page.close();
  });

  it("pairs a phone over HTTPS with the code from the address, and lists what MoonVane has as it changes", async () => {
    const phones = new Phones(join(dir, `phones-${mode}.json`), () => undefined);
    const errors: unknown[] = [];
    let list = board();
    const deps: ConstructorParameters<typeof PhoneDoor>[1] = {
      host: () => HOST,
      webDist,
      shown: ({ session }) => ({
        ...list,
        ...(session === "a" || session === "b" || session === "1" ? opened(session) : { session: null, card: null }),
      }),
      sends: {},
      pushKey: async () => "",
      onOpen: () => undefined,
      onError: (e: unknown) => errors.push(e),
    };
    const door = new PhoneDoor(phones, deps);
    const port = await door.open(0);
    const { proxy, url } = await tailscaleServe(port);
    const context = await browser.newContext({
      ...look,
      ignoreHTTPSErrors: true,
      locale: "en-GB",
      viewport: { width: 393, height: 852 },
      deviceScaleFactor: 2,
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)",
    });
    const page = await context.newPage();
    // The other boards are of a phone that was asked already.
    await page.addInitScript("delete window.PushManager");
    await page.goto(`${url}/#${phones.offer().code}`);
    await page.getByLabel("Code").waitFor();
    await page.evaluate("document.fonts.ready");
    const build = resolve(out, "build", `PH-code-${mode}.png`);
    await page.screenshot({ path: build });
    await check(page);
    await page.getByRole("button", { name: "Pair" }).click();
    const shot = async (name: string) => {
      await page.screenshot({ path: resolve(out, "build", `${name}-${mode}.png`) });
      await check(page);
    };
    await page.getByText("studio-mac · heard from just now").waitFor();
    await shot("PH-list");
    const other = await context.newPage();
    await other.addInitScript("Object.defineProperty(Notification, 'permission', { get: () => 'default' })");
    await other.goto(url);
    await other.getByText("Hear when something needs you").waitFor();
    await other.evaluate("document.fonts.ready");
    await other.screenshot({ path: resolve(out, "build", `PH-notify-${mode}.png`) });
    await check(other);
    await other.close();
    await page.getByRole("button", { name: /Refund table/ }).click();
    await page.getByRole("button", { name: "Allow" }).waitFor();
    await shot("PH-card");
    await page.getByRole("button", { name: "Deny…" }).click();
    await shot("PH-deny");
    await page.getByRole("button", { name: "‹ Needs you" }).click();
    await page.getByRole("button", { name: /Search filters/ }).click();
    await page.getByRole("button", { name: /All of them/ }).click();
    await shot("PH-question");
    await page.getByRole("button", { name: "‹ Needs you" }).click();
    await page.getByRole("button", { name: /Cart rounding/ }).click();
    await page.getByText("Running npm test · 6 min").waitFor();
    await shot("PH-session");
    await page.getByRole("button", { name: "‹ Needs you" }).click();
    const [first, ...others] = board().waiting;
    if (!first) throw new Error("The board has no row");
    const answered = { ...first, ring: "done" as const, line: "Allowed", until: Date.now() + 5900 };
    list = { ...board(), waiting: [answered, ...others] };
    door.tell();
    await page.getByText("Allowed, goes in 6 s").waitFor();
    await shot("PH-answered");
    list = { ...board(), waiting: [] };
    door.tell();
    await page.getByText("Nothing needs you.").waitFor();
    await shot("PH-empty");
    list = board();
    door.tell();
    await page.getByText("Refund table").waitFor();
    await door.close();
    await page.getByText(/^Can't reach studio-mac since/).waitFor();
    await shot("PH-lost");
    // The same port again, as after the computer slept: the page comes back by itself, with what the real queue has.
    const sent: unknown[] = [];
    let outboxMs = 60_000;
    const queue: NeedsYou = new NeedsYou(
      { changed: () => door.tell(), earlierChanged: () => undefined },
      (session, msg) => {
        sent.push(msg);
        queue.onHostMessage(session, { type: "card-closed", id: msg.id });
        return true;
      },
      () => ({ outboxMs, screens: true, order: "least-sure" }),
      {
        file: join(dir, `history-${mode}.json`),
        sessionMeta: () => ({ sessionName: "Refund table", cwd: "/work/shop-web", claudeSession: null }),
        onError: (e) => errors.push(e),
      },
    );
    const running: SessionInfo = { id: "1", cwd: "/work/shop-web", state: "running", startedAt: ago(9), link: "1" };
    deps.shown = (at) =>
      phoneShownOf(at, {
        ...{ cards: queue.listed, answered: queue.answered, entries: queue.waiting, sessions: [running] },
        nameOf: () => "Refund table",
        working: () => false,
        doing: new Map(),
        latest: () => null,
        unread: () => [],
      });
    deps.sends = phoneSends({
      needsYou: queue,
      sessionOf: (link) => link,
      write: (session, text) => {
        sent.push([session, text]);
        return true;
      },
    });
    await door.open(port);
    await page.getByText("Nothing needs you.").waitFor();
    const asked = { id: "c1", kind: "approval", tool: "Bash", detail: "git push" } as unknown as Card;
    queue.onHostMessage("1", { type: "card", card: asked });
    const allow = async () => {
      await page.getByRole("button", { name: /Approve Bash: git push/ }).click();
      await page.getByRole("button", { name: "Allow" }).click();
    };
    await allow();
    await page.getByText(/^Allowed, goes in \d+ s$/).waitFor();
    await page.getByRole("button", { name: "Undo Refund table" }).click();
    await page.getByText("Approve Bash: git push").waitFor();
    expect(sent).toEqual([]);
    outboxMs = 0;
    await allow();
    await page.getByText("Nothing needs you.").waitFor();
    await page.getByRole("button", { name: /Refund table/ }).click();
    await page.getByLabel("Message Claude").fill("Thanks");
    await page.getByRole("button", { name: "Send" }).click();
    await expect.poll(() => page.getByLabel("Message Claude").inputValue()).toBe("");
    expect(sent).toEqual([{ type: "answer", id: "c1", answer: { decision: "allow" } }, ["1", "Thanks"]]);
    expect(phones.list().map((p) => p.name)).toEqual(["iPhone"]);
    // Nothing the page's scripts can read gives the secret away.
    expect(await page.evaluate("document.cookie")).toBe("");
    await phones.remove(phones.list()[0]?.id ?? "");
    door.tell();
    await page.getByRole("heading", { name: "Pair this phone" }).waitFor();
    expect(errors).toEqual([]);
    await context.close();
    const sheet = await browser.newPage();
    const names = ["code", "list", "empty", "lost", "card", "question", "session", "answered", "notify"];
    for (const name of names.map((n) => `PH-${n}`)) await beside(sheet, name, mode, 393, 852);
    await sheet.close();
    await new Promise((done) => proxy.close(done));
    await door.close();
  });
});
