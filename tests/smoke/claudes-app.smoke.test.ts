import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join, resolve } from "node:path";
import { type ElectronApplication, _electron as electron, type Page } from "playwright-core";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { smokeHome } from "./smoke-app.js";

/** Claude's tools for the app, from a stand-in for Claude Code through the built app to a page that is out of sight. */
const root = resolve(import.meta.dirname, "..", "..");
const { home, env, profileDir } = smokeHome();
const project = join(home, "project");
const portFile = join(home, "claude-port");
let app: ElectronApplication;
let page: Page;
let session: string;
let port = 0;

/** A Claude Code that calls MoonVane's tools as it is told over HTTP, and answers with what they gave. */
const CLAUDE = `#!${process.execPath}
const { createServer } = require("node:http");
const say = (m) => console.log(JSON.stringify(m));
if (!process.argv.includes("stream-json")) { console.log("2.1.0 (Claude Code)"); process.exit(); }
// MoonVane also starts one only to ask what it can do.
if (!process.argv.some((arg) => arg.startsWith("--permission-prompt-tool"))) process.exit();
const waits = new Map();
let calls = 0;
require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line);
  if (m.type === "control_request") {
    const response = { commands: [], models: [], account: { tokenSource: "CLAUDE_CODE_OAUTH_TOKEN" } };
    say({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response } });
  } else if (m.type === "control_response") waits.get(m.response.request_id)?.(m.response.response?.mcp_response.result ?? { content: [], isError: true, said: m });
});
createServer(async (req, res) => {
  let params = "";
  for await (const part of req) params += part;
  const request_id = "call-" + ++calls;
  waits.set(request_id, (result) => res.end(JSON.stringify(result)));
  const message = { jsonrpc: "2.0", id: calls, method: "tools/call", params: JSON.parse(params) };
  say({ type: "control_request", request_id, request: { subtype: "mcp_message", server_name: "moonvane-app", message } });
}).listen(0, "127.0.0.1", function () { require("node:fs").writeFileSync(${JSON.stringify(portFile)}, String(this.address().port)); });
`;

const SHOP = `<!doctype html><title>Shop</title><h1>Refund</h1>
<form><label>Why <input id="why"></label>
<label>How <select><option value="c">Card</option><option value="b">Bank</option></select></label>
<label>When <input type="date"></label>
<button>Refund 228.97</button></form><a href="/done">Receipt</a><p id="said"></p><input aria-label="Behind">
<script>
const said = document.querySelector("#said");
document.querySelector("form").addEventListener("submit", (e) => {
  e.preventDefault();
  said.textContent = [...document.querySelectorAll("form input, form select")].map((el) => el.value).join(", ");
  console.error("No till is open");
});
// As a dialog that keeps the keyboard does.
document.querySelector("[aria-label=Behind]").addEventListener("focus", () => document.querySelector("#why").focus());
console.error("Loaded without a till");
</script>`;
const SERVER = `require("node:http").createServer((req, res) => {
  res.writeHead(200, { "Content-Type": "text/html" }).end(req.url === "/done" ? "<title>Receipt</title><h1>Receipt</h1>" : ${JSON.stringify(SHOP)});
}).listen(process.env.PORT, "127.0.0.1");`;

beforeAll(async () => {
  const free = createServer().listen(0, "127.0.0.1");
  await new Promise((done) => free.once("listening", done));
  port = (free.address() as AddressInfo).port;
  free.close();
  mkdirSync(profileDir, { recursive: true });
  writeFileSync(join(profileDir, "settings.json"), "{}");
  mkdirSync(join(project, ".claude"), { recursive: true });
  writeFileSync(join(project, "server.js"), SERVER);
  const configurations = [{ name: "web", program: "server.js", port }];
  writeFileSync(join(project, ".claude", "launch.json"), JSON.stringify({ configurations }));
  const claude = join(home, "claude.cjs");
  writeFileSync(claude, CLAUDE, { mode: 0o755 });
  app = await electron.launch({
    ...{ args: [root, "--no-sandbox", "--dir", project], cwd: root, timeout: 60_000 },
    env: { ...env, MOONVANE_CLAUDE: claude },
  });
  page = await app.firstWindow();
  session = await page.evaluate("new Promise((done) => moonvane.sessions(([first]) => first && done(first.id)))");
  await vi.waitFor(() => expect(claudesPort()).toBeGreaterThan(0), { timeout: 30_000 });
}, 90_000);

afterAll(() => app?.close());

function claudesPort(): number {
  try {
    return Number(readFileSync(portFile, "utf8"));
  } catch {
    return 0;
  }
}

type Result = { content: { type: string; text?: string; data?: string }[]; isError?: boolean };
async function claude(name: string, args: object): Promise<Result & { text: string }> {
  const answer = await fetch(`http://127.0.0.1:${claudesPort()}`, {
    ...{ method: "POST", body: JSON.stringify({ name, arguments: args }) },
  });
  const result = (await answer.json()) as Result;
  return { ...result, text: result.content.map(({ text }) => text ?? "").join("\n") };
}
/** The number Claude reads for the thing with this name. */
const numberOf = (text: string, name: string) =>
  Number(new RegExp(`^ *(?!text )\\w+ "${name.replaceAll(".", "\\.")}" \\[(\\d+)\\]`, "m").exec(text)?.[1]);

it("starts the server the user allowed, and no other command", async () => {
  expect((await claude("look_at_app", { show: ["page"] })).text).toMatch(
    /web: off\s+command: node server\.js[\s\S]*No page/,
  );
  const other = await claude("start_app", { server: "web", command: "node other.js" });
  expect(other).toMatchObject({ isError: true, text: expect.stringContaining("node server.js") });
  const started = await claude("start_app", { server: "web", command: "node server.js" });
  expect(started.text).toContain(`web runs at http://localhost:${port}.`);
}, 90_000);

it("reads, fills in and clicks a page no one looks at, and leaves the keyboard with the user", async () => {
  // As if you looked at something else: the page has no place in the window.
  await page.evaluate(`moonvane.app.place("${session}", null)`);
  const box = page.getByRole("textbox", { name: "Message Claude" });
  await box.fill("I am typing");
  const seen = await claude("look_at_app", { show: ["page", "picture"], size: "desktop" });
  const shown = seen.content.find(({ type }) => type === "image")?.data ?? "";
  expect(Buffer.from(shown, "base64").readUInt32BE(16)).toBe(1280);
  const on = (name: string) => ({ on: numberOf(seen.text, name), name });
  const used = await claude("use_app", {
    steps: [
      { do: "fill", ...on("Why"), text: "Broken" },
      { do: "fill", ...on("How"), text: "Bank" },
      { do: "fill", ...on("When"), text: "2026-12-29" },
      { do: "click", ...on("Refund 228.97") },
    ],
  });
  expect(used.text).toContain("Broken, b, 2026-12-29");
  expect(used.text).toMatch(/New errors in the console:\nNo till is open/);
  await page.keyboard.type(" still");
  expect(await box.inputValue()).toBe("I am typing still");
  // Keys reach the page as well.
  const again = await claude("use_app", {
    steps: [
      { do: "fill", ...on("Why"), text: "Late" },
      { do: "press", key: "Enter" },
    ],
  });
  expect(again.text).toContain("Late, b, 2026-12-29");
}, 60_000);

it("follows a link, and stops at the first step it can't do", async () => {
  const seen = await claude("look_at_app", { show: ["page"] });
  const receipt = { on: numberOf(seen.text, "Receipt"), name: "Receipt" };
  const renamed = await claude("use_app", { steps: [{ do: "click", ...receipt, name: "Refund" }, { do: "reload" }] });
  expect(renamed).toMatchObject({
    isError: true,
    text: expect.stringContaining(`wasn't done: [${receipt.on}] is "Receipt" now.`),
  });
  const gone = await claude("use_app", {
    steps: [
      { do: "click", ...receipt },
      { do: "click", ...receipt },
    ],
  });
  expect(gone.text).toContain(`[${receipt.on}] is no longer on the page. What came before it was done.`);
  expect(gone.text).toContain(`The page is http://localhost:${port}/done`);
  const away = await claude("use_app", { steps: [{ do: "open", address: "https://example.com" }] });
  expect(away).toMatchObject({ isError: true, text: expect.stringContaining("only addresses") });
});

it("types into nothing but the field the user allowed, and tells the errors of a page it loaded again", async () => {
  await claude("use_app", { steps: [{ do: "open", address: `localhost:${port}` }] });
  const old = await claude("look_at_app", { show: ["page"] });
  const why = { do: "fill", on: numberOf(old.text, "Why"), name: "Why", text: "Again" };
  // As after a change to the page's code: Claude has the numbers from before.
  expect((await claude("use_app", { steps: [{ do: "reload" }, why] })).text).toContain("Done.");
  const seen = await claude("look_at_app", { show: ["page"] });
  expect(seen.text).toContain("1 error in its console");
  const behind = { do: "fill", on: numberOf(seen.text, "Behind"), name: "Behind", text: "Broken" };
  const typed = await claude("use_app", { steps: [behind] });
  expect(typed).toMatchObject({ isError: true, text: expect.stringContaining("keeps the keyboard somewhere else") });
  expect(typed.text).not.toContain("Broken");
  const again = await claude("use_app", { steps: [{ do: "reload" }] });
  expect(again.text).toMatch(/New errors in the console:\nLoaded without a till/);
});

it("loads the page again once its server has started again, and says when there is nothing to stop", async () => {
  await claude("stop_app", { server: "web" });
  await claude("use_app", { steps: [{ do: "reload" }] });
  expect((await claude("look_at_app", { show: [] })).text).toContain("Nothing answers there.");
  const started = await claude("start_app", { server: "web", command: "node server.js" });
  expect(started.text).not.toContain("Nothing answers there.");
  expect(await claude("stop_app", { server: "wbe" })).toMatchObject({ isError: true });
}, 60_000);

it("stops the server", async () => {
  expect((await claude("stop_app", { server: "web" })).text).toBe("web is stopped.");
  expect((await claude("look_at_app", { show: ["output"] })).text).toContain("web: off");
});
