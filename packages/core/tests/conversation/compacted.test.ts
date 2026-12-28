import { mkdirSync, rmSync } from "node:fs";
import type { UIMessage } from "@tanstack/ai";
import { afterAll, expect, it, vi } from "vitest";
import { historyMessages, historyPreview, rewindPoint, storedMessages } from "../../src/conversation/history.js";
import { COMPACT_FLAG, TURN_FLAG } from "../../src/protocol.js";
import { TranscriptFile } from "../fixtures/transcript.js";

// Before the imports above run: core and the Agent SDK read the home folder as they load.
const before = vi.hoisted(() => {
  const { HOME } = process.env;
  process.env.HOME = `${process.env.TMPDIR ?? "/tmp"}/moonvane-compacted-${process.pid}`;
  return HOME;
});
const home = process.env.HOME ?? "";
mkdirSync(home, { recursive: true });
afterAll(() => {
  if (before === undefined) delete process.env.HOME;
  else process.env.HOME = before;
  rmSync(home, { recursive: true, force: true });
});

const file = () => new TranscriptFile("/work/shop");
/** Each message as who it is from and its words. */
const said = (messages: UIMessage[]) =>
  messages.map((m) => `${m.role}: ${m.parts.map((p) => (p.type === "text" ? p.content : "")).join(" ")}`);
const FIRST = ["user: Why is it off?", "assistant: It rounds twice."];
const SUMMARY = "system: 1. What you asked\n\nWhy it is off.";

function compactedOnce() {
  const t = file();
  t.you("Why is it off?");
  t.claude("It rounds twice.");
  t.compact("1. What you asked\n\nWhy it is off.");
  t.you("Fix it");
  t.claude("Fixed.");
  return t;
}

it("shows what came before a compact, and its summary as the session's own word", async () => {
  const messages = await historyMessages(compactedOnce().save(home));
  expect(said(messages)).toEqual([...FIRST, SUMMARY, "user: Fix it", "assistant: Fixed."]);
  const at = Date.UTC(2026, 11, 28, 10, 3);
  expect(messages[2]?.metadata).toEqual({ [COMPACT_FLAG]: { at, before: 142_000, after: 18_000 } });
  // How the turns from before went is known too.
  expect(messages[0]?.metadata?.[TURN_FLAG]).toMatchObject({ end: "done" });
});

it("reads the rest of a transcript with a line that a quit cut off", async () => {
  const id = compactedOnce().save(home, { rest: '{"parentUuid":"x","type":"us' });
  expect(said(await historyMessages(id)).slice(0, 3)).toEqual([...FIRST, SUMMARY]);
});

it("shows each of several compacts where it was", async () => {
  const t = compactedOnce();
  t.compact("Second");
  t.you("And the email?");
  t.claude("That too.");
  expect(said(await historyMessages(t.save(home)))).toEqual([
    ...[...FIRST, SUMMARY, "user: Fix it", "assistant: Fixed."],
    ...["system: Second", "user: And the email?", "assistant: That too."],
  ]);
});

it("shows the messages a compact kept word for word once, before it", async () => {
  const t = file();
  t.you("Why is it off?");
  t.claude("It rounds twice.");
  const kept = [t.you("Fix it"), t.claude("Fixed.")];
  t.compact("Short", kept);
  t.goBackTo(kept[1] ?? "");
  t.you("Thanks");
  t.claude("Sure.");
  expect(said(await historyMessages(t.save(home)))).toEqual([
    ...[...FIRST, "user: Fix it", "assistant: Fixed.", "system: Short"],
    ...["user: Thanks", "assistant: Sure."],
  ]);
});

it("leaves out what a rewind left behind before the compact", async () => {
  const t = file();
  t.you("Why is it off?");
  const answer = t.claude("It rounds twice.");
  t.you("Rewrite it all");
  t.claude("Rewritten.");
  t.goBackTo(answer);
  t.you("Fix it");
  t.claude("Fixed.");
  t.compact("Short");
  t.you("Thanks");
  expect(said(await historyMessages(t.save(home)))).toEqual([
    ...[...FIRST, "user: Fix it", "assistant: Fixed.", "system: Short", "user: Thanks"],
  ]);
});

it("keeps a turn whole that was compacted midway, with the compact before it", async () => {
  const t = file();
  t.you("Why is it off?");
  t.claude("It rounds twice.");
  t.you("Fix it");
  t.claude("Looking.");
  t.compact("Short");
  t.claude("Fixed.");
  const messages = await historyMessages(t.save(home));
  expect(said(messages)).toEqual([...FIRST, "system: Short", "user: Fix it", "assistant: Looking. Fixed."]);
  expect(messages[3]?.metadata?.[TURN_FLAG]).toMatchObject({ endedAt: Date.UTC(2026, 11, 28, 10, 6) });
});

it("shows a summary as it is when it isn't written as Claude Code writes them", async () => {
  const t = file();
  t.you("Hello");
  t.compact("Please continue the conversation from where it was, you said.\n\nThen we went on.");
  expect(said(await historyMessages(t.save(home))).at(-1)).toBe(
    "system: Please continue the conversation from where it was, you said.\n\nThen we went on.",
  );
});

it("previews a compacted session with the message it started with, and without the summary", async () => {
  const preview = await historyPreview(compactedOnce().save(home));
  expect(preview.first).toBe("Why is it off?");
  expect(preview.recent.map((l) => l.text)).toEqual(["It rounds twice.", "Fix it", "Fixed."]);
});

it("finds where to rewind to before a compact, also by the message's place from the end", async () => {
  const t = file();
  t.you("Why is it off?");
  const cut = t.claude("It rounds twice.");
  t.you("Fix it");
  t.claude("Fixed.");
  t.compact("Short");
  t.you("Thanks");
  const stored = await storedMessages(t.save(home));
  expect(rewindPoint(stored, { messageId: "not-stored", fromEnd: 1, text: "Fix it" })).toBe(cut);
});
