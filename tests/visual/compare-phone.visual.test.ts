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
import { ago, board, HOST, opened, phone, works } from "../../src/renderer/example/phone-data.js";
import type { PhoneState } from "../../src/shared/phone.js";
import { settingsStubWith, showSettings } from "./settings-bridge.js";
import { sideBySide } from "./side-by-side.js";

/** The phone's part of `npm run compare`: Settings › Phone and the page a phone gets, beside the PH boards. */
const root = resolve(import.meta.dirname, "..", "..");
const boards = resolve(root, "docs", "design", "boards");
const out = resolve(root, "dist", "screenshots", "compare");
const webDist = resolve(root, "dist", "renderer");
const SERVER_HOST = "north.example.ts.net";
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
    args: [`--host-resolver-rules=MAP ${HOST} 127.0.0.1,MAP ${SERVER_HOST} 127.0.0.1`, "--no-proxy-server"],
  });
  mkdirSync(resolve(out, "build"), { recursive: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  if (server) await new Promise((done) => server.httpServer.close(done));
  rmSync(dir, { recursive: true, force: true });
});

const code = { code: "7QK4-M2XD", until: 0 };
const states: Record<string, PhoneState> = {
  off: { tailscale: "off", address: { state: "waiting" }, code: null, phones: [] },
  setup: { tailscale: "missing", address: { state: "waiting" }, code: null, phones: [] },
  pair: { tailscale: "running", address: works, code, phones: [phone] },
  paired: { tailscale: "running", address: works, code: null, phones: [phone] },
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
async function tailscaleServe(port: number, host = HOST): Promise<{ proxy: Server; url: string }> {
  const [key, cert] = [join(dir, `${host}-key.pem`), join(dir, `${host}-cert.pem`)];
  const subject = ["-subj", `/CN=${host}`, "-days", "1"];
  const args = ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, ...subject];
  execFileSync("openssl", args, { stdio: "ignore" });
  const proxy = createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (req, res) => {
    // The browser's port is the test's; on Tailscale it is 443, which no header names.
    const headers = { ...req.headers, host, ...(req.headers.origin ? { origin: `https://${host}` } : {}) };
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
  return { proxy, url: `https://${host}:${(proxy.address() as AddressInfo).port}` };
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
      { changed: () => door.tell(), earlierChanged: () => undefined, unsent: () => undefined },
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
        return null;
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

  it("shows a server's own alert on top of Needs you and puts it away, matching SV-phone-list and SV-phone-card", async () => {
    const phones = new Phones(join(dir, `phones-sv-${mode}.json`), () => undefined);
    const errors: unknown[] = [];
    const fixedNow = new Date(2027, 0, 1, 8, 54, 5).getTime();
    const alertAt = new Date(2027, 0, 1, 8, 52, 0).getTime();
    let active = true;
    const notice = {
      id: "server:disk",
      name: "north",
      title: "The disk is nearly full",
      meta: "2 GB free of 80",
      lines: [
        "Sessions stop when there is no room left to write. 41 GB is in the worktrees of sessions that have ended.",
        "Delete what you don't need in MoonVane, under Settings › Your server. This goes away by itself once there is room.",
      ],
      at: alertAt,
    };
    const sessions: SessionInfo[] = [
      { id: "1", cwd: "/work/shop-web", state: "running", startedAt: fixedNow, link: "1" },
      { id: "2", cwd: "/work/shop-web", state: "running", startedAt: fixedNow, link: "2" },
    ];
    const approvalCard = { id: "c1", kind: "approval", tool: "Bash", detail: "npm test -- cart" } as unknown as Card;
    const queue = new NeedsYou(
      { changed: () => door.tell(), earlierChanged: () => undefined, unsent: () => undefined },
      () => true,
      () => ({ outboxMs: 0, screens: true, order: "least-sure" }),
      {
        file: join(dir, `history-sv-${mode}.json`),
        sessionMeta: () => ({ sessionName: "Fix the cart total", cwd: "/work/shop-web", claudeSession: null }),
        onError: (e) => errors.push(e),
      },
    );
    const door = new PhoneDoor(phones, {
      host: () => SERVER_HOST,
      from: "server",
      webDist,
      shown: (at) =>
        phoneShownOf(at, {
          cards: queue.listed,
          answered: queue.answered,
          entries: queue.waiting,
          notices: active ? [notice] : [],
          sessions,
          nameOf: (id) => (id === "1" ? "Fix the cart total" : "Add order export"),
          working: (id) => id === "2",
          doing: new Map(),
          latest: () => null,
          unread: () => [],
        }),
      sends: phoneSends({
        needsYou: queue,
        sessionOf: (link) => link,
        write: () => null,
        dismiss: (id) => {
          if (id !== notice.id || !active) return "This is no longer waiting.";
          active = false;
          door.tell();
          return null;
        },
      }),
      pushKey: async () => "",
      onOpen: () => undefined,
      onError: (e) => errors.push(e),
    });
    queue.onHostMessage("1", { type: "card", card: approvalCard });
    const port = await door.open(0);
    const { proxy, url } = await tailscaleServe(port, SERVER_HOST);
    const context = await browser.newContext({
      ...look,
      ignoreHTTPSErrors: true,
      locale: "en-GB",
      viewport: { width: 393, height: 852 },
      deviceScaleFactor: 2,
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)",
    });
    const page = await context.newPage();
    await page.clock.setFixedTime(fixedNow);
    await page.addInitScript("delete window.PushManager");
    await page.goto(`${url}/#${phones.offer().code}`);
    await page.getByText(/On the server, run moonvane --remote-control pair/).waitFor();
    await page.getByRole("button", { name: "Pair" }).click();
    await page.getByText("The disk is nearly full").waitFor();
    await page.evaluate("document.fonts.ready");
    await page.screenshot({ path: resolve(out, "build", `SV-phone-list-${mode}.png`) });
    await check(page);
    await page.getByRole("button", { name: /The disk is nearly full/ }).click();
    await page.getByRole("button", { name: "Put it away" }).waitFor();
    await page.screenshot({ path: resolve(out, "build", `SV-phone-card-${mode}.png`) });
    await check(page);
    await page.getByRole("button", { name: "Put it away" }).click();
    await page.getByText("Fix the cart total").waitFor();
    await expect.poll(() => page.getByRole("button", { name: /The disk is nearly full/ }).count()).toBe(0);
    expect(errors).toEqual([]);
    await context.close();
    const sheet = await browser.newPage();
    for (const name of ["SV-phone-list", "SV-phone-card"]) await beside(sheet, name, mode, 393, 852);
    await sheet.close();
    await new Promise((done) => proxy.close(done));
    await door.close();
  });
});
