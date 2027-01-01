// MoonVane's line to a server: what the `line` word joins to the real host, and what the host says there of itself.
import { once } from "node:events";
import { rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { type HostLine, type HostWord, hostLines, type ServerNews } from "../../packages/core/src/runtime/host-line.js";
import { bridge } from "../../src/server/line.js";
import { server } from "./host.js";

const lines: PassThrough[] = [];
afterEach(() => {
  for (const line of lines.splice(0)) line.destroy();
});

/** A MoonVane at the other end of SSH, which hears from now on. */
function comes(command: string) {
  const [input, output] = [new PassThrough(), new PassThrough()];
  lines.push(input, output);
  const heard: HostLine[] = [];
  hostLines(output, (said) => heard.push(said));
  const word = (one: HostWord) => input.write(`${JSON.stringify({ to: "host", word: one })}\n`);
  const joined = bridge(command.replace(/command$/, "line"), input, output);
  // A line that is cut fails, as each test's own does at its end.
  joined.catch(() => undefined);
  word({ type: "here" });
  const news = () => heard.flatMap((one) => (one.to === "host" && one.word.type === "server" ? [one.word] : []));
  return { input, news, joined, word, heard };
}

const CARD = { id: "a", kind: "approval" as const, tool: "Bash", detail: "npm test", rule: null };
const soon = (check: () => void) => vi.waitFor(check, { timeout: 4_000 });
const only = (news: ServerNews | undefined) => news?.sessions[0];

it("says how the server and its sessions are once MoonVane comes, and at each change", async () => {
  const at = server();
  const run = await at.starts("1", "Fix the cart");
  const { news } = comes(at.command);
  await soon(() => expect(news()).toHaveLength(1));
  expect(news()[0]).toMatchObject({ paused: false });
  expect(only(news()[0])).toMatchObject({ id: "1", name: "Fix the cart", folder: at.repo, state: "idle" });
  expect(only(news()[0])?.place.name).toBe("repo");
  run.say({ type: "card", card: CARD });
  await soon(() => expect(only(news().at(-1))?.state).toBe("needs-you"));
  await at.says("pause");
  await soon(() => expect(news().at(-1)?.paused).toBe(true));
});

it("says it again to the next one, and nothing while nothing changed", async () => {
  const at = server();
  const run = await at.starts("1", "Fix the cart");
  const first = comes(at.command);
  await soon(() => expect(first.news()).toHaveLength(1));
  // It says something, but nothing of how it is.
  run.say({ type: "ready" });
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(first.news()).toHaveLength(1);
  first.word({ type: "leave" });
  await soon(() => expect(first.heard).toContainEqual({ to: "host", word: { type: "left" } }));
  const next = comes(at.command);
  await soon(() => expect(only(next.news()[0])?.name).toBe("Fix the cart"));
});

it("says later what git and Claude Code said meanwhile, when a session does nothing more", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], shouldAdvanceTime: true });
  onTestFinished(() => void vi.useRealTimers());
  const at = server();
  const run = await at.starts("1", "Fix the cart");
  const { news } = comes(at.command);
  await soon(() => expect(only(news()[0])?.onlyHere).toMatchObject({ files: 0 }));
  writeFileSync(join(at.repo, "cart.ts"), "");
  run.say({ type: "card", card: CARD });
  await soon(() => expect(only(news().at(-1))).toMatchObject({ state: "needs-you", onlyHere: { files: 0 } }));
  await vi.advanceTimersByTimeAsync(11_000);
  await soon(() => expect(only(news().at(-1))?.onlyHere).toMatchObject({ files: 1 }));
});

it("tells of the other sessions when one's folder can't be read", async () => {
  const at = server();
  await at.starts("1", "Fix the cart");
  rmSync(join(at.repo, ".git"), { recursive: true });
  // A socket is there and can't be read, also by root, which CI may be.
  const unreadable = createServer().listen(join(at.repo, ".git"));
  onTestFinished(() => void unreadable.close());
  await once(unreadable, "listening");
  const { news } = comes(at.command);
  await soon(() => expect(only(news()[0])?.name).toBe("Fix the cart"));
});

it("ends once either side goes, and says why when MoonVane doesn't run there", async () => {
  const at = server();
  const { input, news, joined } = comes(at.command);
  await soon(() => expect(news()).toHaveLength(1));
  input.end();
  await joined;
  await expect(bridge("/none/line", new PassThrough(), new PassThrough())).rejects.toThrow(
    "MoonVane doesn't run on this server.",
  );
});
