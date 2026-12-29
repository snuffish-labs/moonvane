import { once } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { type AddressInfo, connect, createServer } from "node:net";
import { join, resolve } from "node:path";
import { type ElectronApplication, _electron as electron, type Page } from "playwright-core";
import { afterAll, beforeAll, expect, it } from "vitest";
import { isMac, smokeHome } from "./smoke-app.js";

/** Starts a project's server from the built app, opens its page beside the session, and has it try to get at MoonVane. */
const root = resolve(import.meta.dirname, "..", "..");
const { home, env, profileDir } = smokeHome();
let app: ElectronApplication;
let page: Page;
let session: string;
let port = 0;

/** A server that isn't on the computer by name, though it is: what reaches it by that name left the pane. */
const heard: string[] = [];
const outside = createHttpServer((req, res) => {
  heard.push(`${req.method} ${req.url}`);
  res.writeHead(200, { "Access-Control-Allow-Origin": "*" }).end("ok");
});

const SERVER = `
const http = require("node:http");
const page = '<meta name="viewport" content="width=device-width"><title>Shop</title><h1>Refund</h1><input id="name" autofocus>';
http.createServer((req, res) => {
  if (req.url === "/away") return res.writeHead(302, { Location: "https://way-out.test/redirected" }).end();
  res.writeHead(200, { "Content-Type": "text/html" }).end(page);
}).listen(process.env.PORT, "127.0.0.1", () => console.log("listening"));
`;

beforeAll(async () => {
  outside.listen(0, "127.0.0.1");
  await once(outside, "listening");
  const free = createServer().listen(0, "127.0.0.1");
  await once(free, "listening");
  port = (free.address() as AddressInfo).port;
  free.close();
  // A profile with settings has been used, so the guided start doesn't cover the window.
  mkdirSync(profileDir, { recursive: true });
  writeFileSync(join(profileDir, "settings.json"), "{}");
  const project = join(home, "project");
  mkdirSync(join(project, ".claude"), { recursive: true });
  writeFileSync(join(project, "server.js"), SERVER);
  const configurations = [{ name: "web", program: "server.js", port }];
  writeFileSync(join(project, ".claude", "launch.json"), JSON.stringify({ configurations }));
  app = await electron.launch({ args: [root, "--no-sandbox", "--dir", project], cwd: root, env, timeout: 60_000 });
  page = await app.firstWindow();
  session = await page.evaluate("new Promise((done) => moonvane.sessions(([first]) => first && done(first.id)))");
  await page.evaluate(`moonvane.app.page("${session}", (now) => { window.appPage = now; })`);
}, 90_000);

afterAll(async () => {
  await app?.close();
  outside.close();
});

const appPage = () => page.evaluate("appPage") as Promise<Record<string, unknown> | null>;
/** Runs a script in the app's page, by its own web contents. */
const inApp = (script: string): Promise<unknown> =>
  app.evaluate(
    ({ webContents }, [at, code]) =>
      webContents
        .getAllWebContents()
        .find((contents) => contents.getURL().includes(at))
        ?.executeJavaScript(code, true),
    [`:${port}`, script] as const,
  );
const isOpen = () =>
  new Promise((done) => {
    const socket = connect(port, "127.0.0.1", () => {
      socket.destroy();
      done(true);
    }).once("error", () => done(false));
  });

it("starts the project's server and shows its page, which gets nothing of MoonVane's", async () => {
  const servers = () => page.evaluate(`moonvane.app.servers("${session}").then(({ list }) => list)`);
  expect(await servers()).toMatchObject([{ name: "web", command: "node server.js", state: "off" }]);
  await page.evaluate(`moonvane.app.start("${session}", "web")`);
  // Its page opened by itself.
  expect(await servers()).toMatchObject([{ state: "running" }]);
  await expect.poll(appPage).toMatchObject({ url: `http://localhost:${port}/` });
  await page.evaluate(`moonvane.app.screen("${session}", "desktop")`);
  await page.evaluate(`moonvane.app.place("${session}", { x: 600, y: 100, width: 400, height: 500 })`);
  await expect.poll(appPage).toMatchObject({ url: `http://localhost:${port}/`, loading: false, failed: null });
  expect(await inApp("document.title")).toBe("Shop");
  await expect.poll(() => inApp("[innerWidth, innerHeight]")).toEqual([1440, 900]);

  expect(await inApp("[typeof moonvane, typeof require, typeof process]")).toEqual(Array(3).fill("undefined"));
  const refused = (what: string) => inApp(`(async () => (${what}))().then(() => "got it", () => "refused")`);
  expect(await refused(`fetch("app://kladler/", { mode: "no-cors" })`)).toBe("refused");
  expect(await refused(`navigator.mediaDevices.getUserMedia({ audio: true })`)).toBe("refused");
  expect(await inApp("Notification.requestPermission()")).toBe("denied");
  // Its keys stay in it: the window's message box has the keyboard still.
  expect(await page.evaluate("document.hasFocus()")).toBe(true);
});

it("gives the window its own keys back, and a picture to stand in for the page", async () => {
  expect(await page.evaluate(`moonvane.app.picture("${session}")`)).toMatch(/^data:image\/png;base64,.{1000}/);
  const press = (key: string) =>
    app.evaluate(
      ({ webContents }, [at, keyCode, main]) => {
        const contents = webContents.getAllWebContents().find((each) => each.getURL().includes(at));
        contents?.focus();
        contents?.sendInputEvent({ type: "keyDown", keyCode, modifiers: [main] });
      },
      [`:${port}`, key, isMac ? "meta" : "control"] as const,
    );
  const palette = page.getByRole("combobox");
  await press("a");
  expect(await palette.count()).toBe(0);
  await press("k");
  await palette.waitFor({ timeout: 5_000 });
  await page.keyboard.press("Escape");
});

it("says when nothing answers at an address", async () => {
  await page.evaluate(`moonvane.app.go("${session}", "localhost:${port + 1}")`);
  await expect.poll(appPage).toMatchObject({ failed: "Nothing answers there.", loading: false });
  await page.evaluate(`moonvane.app.go("${session}", "localhost:${port}")`);
  await expect.poll(appPage).toMatchObject({ url: `http://localhost:${port}/`, loading: false, failed: null });
});

it("goes to no address outside this computer, however the page asks", async () => {
  for (const way of [
    `location.href = "https://way-out.test/set"`,
    `window.open("https://way-out.test/opened")`,
    `document.body.appendChild(Object.assign(document.createElement("a"), { href: "https://way-out.test/link" })).click()`,
    `location.href = "/away"`,
  ]) {
    await inApp(`${way}; null`);
    await expect.poll(appPage, { timeout: 5_000 }).toMatchObject({
      url: `http://localhost:${port}/`,
      refused: expect.stringContaining("https://way-out.test/"),
    });
    await page.evaluate(`moonvane.app.go("${session}", "localhost:${port}")`);
    await expect.poll(appPage).toMatchObject({ url: `http://localhost:${port}/`, loading: false, refused: null });
  }
  await expect(page.evaluate(`moonvane.app.go("${session}", "https://example.com")`)).rejects.toThrow("only addresses");
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBeLessThanOrEqual(2);
});

it("leaves the window without a network", async () => {
  const at = (outside.address() as AddressInfo).port;
  const ask = (host: string) =>
    page.evaluate(`fetch("http://${host}:${at}/", { mode: "no-cors" }).then(() => "got it", () => "refused")`);
  expect(await ask("127.0.0.1")).toBe("refused");
  const names = await app.evaluate(
    ({ session: { defaultSession } }, url) =>
      defaultSession.fetch(url).then(
        () => "got it",
        () => "refused",
      ),
    `http://127.0.0.1:${at}/`,
  );
  expect(names).toBe("refused");
  expect(heard).toEqual([]);
});

it("shows the page beside the chat, and a picture of it under a menu", async () => {
  /** Where the page's view is, null while it is out of sight. */
  const view = () =>
    app.evaluate(({ BrowserWindow, WebContentsView }, at) => {
      const views = BrowserWindow.getAllWindows().flatMap((window) => window.contentView.children);
      const its = views.find((each) => each instanceof WebContentsView && each.webContents.getURL().includes(at));
      return its?.getVisible() ? its.getBounds() : null;
    }, `:${port}`);
  await page.evaluate(`moonvane.app.place("${session}", null)`);
  await page.evaluate(`moonvane.app.screen("${session}", "fit")`);
  await expect.poll(view).toBeNull();
  await page.keyboard.press(isMac ? "Meta+Shift+L" : "Control+Shift+L");
  const pane = page.getByRole("region", { name: "App", exact: true });
  const shown = pane.getByRole("group", { name: /^The app's page/ });
  await shown.waitFor({ timeout: 5_000 });
  // Nothing of a session can be used until it has started, which takes Claude Code half a minute without a network.
  await page.locator(".kd-session-starting").waitFor({ state: "detached", timeout: 60_000 });
  const box = await shown.boundingBox();
  await expect.poll(view).toEqual({
    ...{ x: Math.round(box?.x ?? 0), y: Math.round(box?.y ?? 0) },
    ...{ width: Math.round(box?.width ?? 0), height: Math.round(box?.height ?? 0) },
  });
  await pane.getByRole("button", { name: /^Screen size/ }).click();
  await expect.poll(view).toBeNull();
  expect(await shown.locator("img").getAttribute("src")).toMatch(/^data:image\/png;base64,.{1000}/);
  await page.getByRole("menuitemradio", { name: "Phone" }).click();
  await expect.poll(() => inApp("[innerWidth, innerHeight]")).toEqual([390, 844]);
  await expect.poll(view).not.toBeNull();
  await shown.press("Enter");
  await expect.poll(() => inApp("document.hasFocus()")).toBe(true);
}, 90_000);

it("stops the server and closes the page when the session is archived", async () => {
  await page.evaluate(`moonvane.archive("${session}")`);
  await expect.poll(appPage).toBeNull();
  await expect.poll(isOpen, { timeout: 10_000 }).toBe(false);
});
