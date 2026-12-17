import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { needsYouHistory, type PastAsk, resolutionOf } from "../src/needs-you-history.js";

const file = () => join(mkdtempSync(join(tmpdir(), "kladler-earlier-")), "needs-you-history.json");
const NOW = Date.UTC(2026, 11, 17, 9);
const DAY = 86_400_000;

const ask = (id: string, at: number, claudeSession: string | null = "c1"): PastAsk => ({
  id,
  kind: "question",
  asked: "Which layout?",
  outcome: "answered",
  said: "Rail right",
  sessionName: "kladler",
  cwd: "/w/kladler",
  claudeSession,
  since: at - 1000,
  at,
});

describe("resolutionOf", () => {
  it("names how each kind of ask left, with the answer in words", () => {
    expect(resolutionOf("question", { answer: { answers: { "A?": "Yes", "B?": "No" } } })).toEqual({
      outcome: "answered",
      said: "Yes · No",
    });
    expect(resolutionOf("question", { answer: { decision: "allow" } })).toEqual({ outcome: "approved", said: null });
    expect(resolutionOf("question", { answer: { decision: "always" } })).toEqual({
      outcome: "approved",
      said: "Always",
    });
    expect(resolutionOf("question", { answer: { decision: "deny", note: "use a temp dir" } })).toEqual({
      outcome: "denied",
      said: "use a temp dir",
    });
    expect(resolutionOf("question", { answer: { trusted: false } })).toEqual({ outcome: "denied", said: null });
    expect(resolutionOf("question", { answer: { compact: false } })).toEqual({ outcome: "answered", said: "Hand off" });
    expect(resolutionOf("question", { cancelled: "The request was interrupted." })).toEqual({
      outcome: "dismissed",
      said: "The request was interrupted.",
    });
    expect(resolutionOf("question", { status: "sent", choices: ["Rail left"] })).toEqual({
      outcome: "answered",
      said: "Rail left",
    });
    expect(resolutionOf("question", { status: "superseded", choices: [] }).outcome).toBe("expired");
    expect(resolutionOf("question", "ended")).toEqual({ outcome: "expired", said: "Its session ended" });
    // A card list that no longer has it: the session didn't say how.
    expect(resolutionOf("question", undefined)).toEqual({ outcome: "dismissed", said: "Closed in its session" });
    // A held compact that is cancelled goes on to compact.
    expect(resolutionOf("compact", { cancelled: "The request was interrupted." })).toEqual({
      outcome: "answered",
      said: "Compact",
    });
  });

  it("cuts a long answer short", () => {
    const said = resolutionOf("question", { answer: { answers: { "Q?": "x".repeat(500) } } }).said ?? "";
    expect(said).toHaveLength(200);
    expect(said.endsWith("…")).toBe(true);
  });
});

describe("needsYouHistory", () => {
  it("keeps each ask newest first, and reads them back on the next launch", async () => {
    const f = file();
    const h = needsYouHistory(f);
    await h.load(NOW);
    await h.add(ask("a", NOW - 2000), "1", NOW);
    await h.add(ask("b", NOW - 1000), "1", NOW);
    expect(h.list.map((a) => a.id)).toEqual(["b", "a"]);
    const next = needsYouHistory(f);
    expect((await next.load(NOW)).map((a) => a.id)).toEqual(["b", "a"]);
  });

  it("forgets asks older than 30 days and keeps at most 300, in the file too", async () => {
    const f = file();
    const old = [ask("old", NOW - 31 * DAY), ...Array.from({ length: 305 }, (_, i) => ask(`n${i}`, NOW - i))];
    writeFileSync(f, JSON.stringify(old));
    const h = needsYouHistory(f);
    const read = await h.load(NOW);
    expect(read).toHaveLength(300);
    expect(read.some((a) => a.id === "old")).toBe(false);
    await h.add(ask("new", NOW), "1", NOW);
    const saved = JSON.parse(readFileSync(f, "utf8")) as PastAsk[];
    expect(saved).toHaveLength(300);
    expect(saved[0]?.id).toBe("new");
  });

  it("fills in the Claude Code session of an ask that left before its session had one", async () => {
    const f = file();
    const h = needsYouHistory(f);
    await h.load(NOW);
    await h.add(ask("trust", NOW, null), "3", NOW);
    await h.add(ask("other", NOW, null), "4", NOW);
    expect(await h.learned("3", "c3")).toBe(true);
    expect(await h.learned("3", "c3")).toBe(false);
    expect(h.list.map((a) => [a.id, a.claudeSession])).toEqual([
      ["other", null],
      ["trust", "c3"],
    ]);
    const saved = JSON.parse(readFileSync(f, "utf8")) as PastAsk[];
    expect(saved.find((a) => a.id === "trust")?.claudeSession).toBe("c3");
  });

  it("refuses a file that isn't a list of asks, naming it", async () => {
    const f = file();
    writeFileSync(f, JSON.stringify([{ id: "x" }]));
    await expect(needsYouHistory(f).load(NOW)).rejects.toThrow(f);
  });
});
