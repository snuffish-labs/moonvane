import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { WriteMsg } from "@moonvane/core/protocol";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PhoneMessages } from "../../../src/main/phone/phone-messages.js";

let dir: string;
let sent: [string, WriteMsg][];
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "moonvane-messages-"));
  sent = [];
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const launch = async () => {
  const messages = new PhoneMessages(join(dir, "phone-messages.json"), {
    send: (session, msg) => sent.push([session, msg]),
    changed: () => undefined,
    onError: (err) => {
      throw err;
    },
  });
  await messages.load();
  return messages;
};
const both = new Set(["a", "b"]);
/** Until the file has it: what waits in a session, as the next launch reads it. */
const kept = (session: string, waiting: string[]) =>
  vi.waitFor(async () => expect((await launch()).waiting(session)).toEqual(waiting));
const texts = () => sent.splice(0).map(([session, { text }]) => [session, text]);

it("gives a session's next process what Claude didn't get, also after MoonVane quit, and nothing twice", async () => {
  const first = await launch();
  first.write("a", "Then this", both);
  first.write("a", "And that", both);
  const [, got] = sent[0] ?? [];
  expect(texts()).toEqual([
    ["a", "Then this"],
    ["a", "And that"],
  ]);
  first.heard("a", { type: "wrote", id: got?.id ?? "" });
  // One that ran on through a restart still has it.
  first.heard("a", { type: "ready" }, true);
  expect(texts()).toEqual([]);
  first.heard("a", { type: "ready" });
  first.heard("b", { type: "ready" });
  expect(texts()).toEqual([["a", "And that"]]);
  await kept("a", ["And that"]);
  const next = await launch();
  next.heard("a", { type: "ready" });
  next.heard("a", { type: "wrote", id: sent[0]?.[1].id ?? "" });
  expect(texts()).toEqual([["a", "And that"]]);
  expect(next.waiting("a")).toEqual([]);
  await kept("a", []);
});

it("forgets what waited in a session that is no longer listed", async () => {
  const messages = await launch();
  messages.write("a", "Then this", both);
  messages.write("b", "Hi", new Set(["b"]));
  expect([messages.waiting("a"), messages.waiting("b")]).toEqual([[], ["Hi"]]);
  await kept("b", ["Hi"]);
});

it("says which file it can't read", async () => {
  writeFileSync(join(dir, "phone-messages.json"), '{"a":[{"text":"Hi"}]}');
  await expect(launch()).rejects.toThrow("phone-messages.json is not a list of messages");
});
