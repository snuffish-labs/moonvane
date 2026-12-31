import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..", "..");
const read = (file: string) => readFileSync(resolve(root, file), "utf8");
const channels = (text: string, pattern: RegExp) => new Set([...text.matchAll(pattern)].map(([, name]) => name));
const page = channels(read("docs/reference/ipc.md"), /^\| `([a-z-]+:[a-z-]+)` \|/gm);
const preload = read("src/preload/preload.cts");
const subscribed = [...preload.matchAll(/(?<![.\w])subscribe\(\s*"([a-z-]+:[a-z-]+)"\s*,\s*"([a-z-]+:[a-z-]+)"/g)].map(
  ([, push = "", get = ""]) => ({ push, get }),
);

// docs/reference/ipc.md is the list a reader trusts, so it must name exactly the channels the preload uses.
it("lists every IPC channel the preload uses, and no other", () => {
  const used = new Set([
    ...channels(preload, /\.(?:invoke|send|on)\(\s*"([a-z-]+:[a-z-]+)"/g),
    ...subscribed.flatMap(({ push, get }) => [push, get]),
  ]);
  expect([...page].sort()).toEqual([...used].sort());
});

// The answer panel's narrow preload must only use channels documented in docs/reference/ipc.md.
it("covers every channel used by the Answer Panel preload", () => {
  const src = read("src/preload/preload-panel.cts");
  const sub = [...src.matchAll(/(?<![.\w])subscribe\(\s*"([a-z-]+:[a-z-]+)"\s*,\s*"([a-z-]+:[a-z-]+)"/g)].flatMap(
    ([, push = "", get = ""]) => [push, get],
  );
  const used = new Set([...channels(src, /\.(?:invoke|send|on)\(\s*"([a-z-]+:[a-z-]+)"/g), ...sub]);
  expect(used.size).toBeGreaterThan(0);
  for (const ch of used) expect(page.has(ch), `the panel uses undocumented channel ${ch}`).toBe(true);
});

// Without a display the smoke test can't run, so this is the check that a handler main adds has its row.
it("lists every channel main answers, and main answers every channel the page has the preload invoke or send", () => {
  const main = `${read("src/main/main.ts")}\n${read("src/main/sessions/main-sessions.ts")}\n${read("src/main/pulls/main-pulls.ts")}\n${read("src/main/phone/serve-phone.ts")}\n${read("src/main/server/serve-own-server.ts")}\n${read("src/main/github/serve-github.ts")}\n${read("src/main/app-pane/serve-app.ts")}\n${read("src/main/terminal/serve-terminal.ts")}\n${read("src/main/settings/serve-servers.ts")}\n${read("src/main/performance/serve-performance.ts")}\n${read("src/main/templates/serve-templates.ts")}\n${read("src/main/templates/serve-template-drafts.ts")}`;
  const named = new Map([...main.matchAll(/const ([A-Z_]+)\s*=\s*"([a-z-]+:[a-z-]+)"/g)].map(([, n, c]) => [n, c]));
  const answered = [
    ...`${main}\n${read("src/main/pulls/pipelines.ts")}`.matchAll(
      /(?:ipcMain\.(?:handle|on|once)|(?<![.\w])handle)\(\s*(?:"([a-z-]+:[a-z-]+)"|([A-Z_]+))/g,
    ),
  ].map(([, literal, name = ""]) => literal ?? named.get(name) ?? `${name} (no channel name found)`);
  const asked = new Set([
    ...channels(preload, /\.(?:invoke|send)\(\s*"([a-z-]+:[a-z-]+)"/g),
    ...subscribed.map(({ get }) => get),
  ]);
  const schedules = channels(read("src/main/schedule/serve-schedules.ts"), /(?<!\w)handle\(\s*"([a-z-]+:[a-z-]+)"/g);
  expect([...new Set([...answered, ...schedules])].sort()).toEqual([...page].filter((c) => asked.has(c)).sort());
});
