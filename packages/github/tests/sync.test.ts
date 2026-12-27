import { EventEmitter } from "node:events";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const sent: unknown[] = [];
const port = Object.assign(new EventEmitter(), { postMessage: (msg: unknown) => sent.push(msg) });
const ask = (data: unknown) => port.emit("message", { data });
const answered = () => vi.waitFor(() => expect(sent).toHaveLength(2)).then(() => sent[1]);

beforeEach(async () => {
  sent.length = 0;
  port.removeAllListeners();
  vi.resetModules();
  Object.assign(process, { parentPort: port });
  await import("../src/sync.js");
  expect(sent).toEqual([{ type: "ready" }]);
});
afterEach(() => {
  Reflect.deleteProperty(process, "parentPort");
  vi.unstubAllGlobals();
});

it("answers with who the sign-in is and what it read", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ id: 7, login: "sam-l" }));
  ask({ token: "made-up", tracked: {} });
  const account = { id: 7, login: "sam-l", name: "sam-l" };
  expect(await answered()).toEqual({
    type: "read",
    account,
    tracked: [],
    pulls: [],
    issues: [],
    missing: [],
    missingIssues: [],
    discussions: { discussions: [], missing: [] },
    builds: { builds: [], missing: [], unread: [] },
  });
});

it("answers with why it couldn't read, and when GitHub may be asked again", async () => {
  vi.stubGlobal("fetch", async () => Response.json({}, { status: 429, headers: { "retry-after": "60" } }));
  ask({ token: "made-up", tracked: {} });
  expect(await answered()).toEqual({
    type: "failed",
    error: expect.stringContaining("asks MoonVane to wait"),
    until: expect.any(Number),
  });
});

it("throws for a request that isn't one, which is main's bug", () => {
  expect(() => ask({ tracked: {} })).toThrow("got no sync request");
});
